import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compare } from "../engine.js";
import { inWords, units } from "../compare.js";
import { pads } from "../tree.js";
import { CONTRACTS, identify, merge, parseCsv, readFile, template, toGreenAlgorithms, validate } from "../data.js";

const text = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const table = (name) => validate(name, parseCsv(text(`../data/${name}.csv`)));
const { records: chips, errors } = table("chips");
const near = (a, b, t = 1e-3) => assert.ok(Math.abs(a - b) < t, `${a} is not ${b}`);
const SPEC = "Peak BF16 TFLOPS (spec sheet)";

test("the built-in data passes the same checks as uploads, and every row has a source", () => {
  assert.deepEqual(errors, []);
  const grids = table("grids");
  assert.deepEqual(grids.errors, []);
  for (const r of [...chips, ...grids.records]) assert.match(r.source, /https:\/\/|^AMD|^NVIDIA/, r.model ?? r.region);
  assert.equal(grids.records.filter((g) => g.basis === "direct").length, 52);
  assert.ok(grids.records.every((g) => ["direct", "lifecycle"].includes(g.basis) && g.year >= 2023));
});

test("a chip has the same power and memory on every benchmark", () => {
  for (const c of chips) {
    const spec = chips.find((s) => s.model === c.model && s.benchmark === SPEC);
    for (const k of ["max_w", "idle_w", "low_idle_w", "memory_gb", "embodied_kg"]) assert.equal(c[k], spec[k], `${c.model} ${k}`);
  }
});

test("the figures quoted in the README and the blog still hold", () => {
  const service = compare({ model: "H100 SXM5", benchmark: "Llama 2 70B tokens/s (MLPerf Server)", count: 8, average: 0.3, peak: 0.6, hours: 8760, memoryGb: 160, intensity: 217 }, chips);
  assert.deepEqual([service.best.n, service.best.model, service.fewer.n], [2, "B200", 5]);
  near(1 - service.best.kg / service.current.kg, 0.57, 0.01);
  near(1 - service.fewer.kg / service.current.kg, 0.15, 0.01);
  const post = compare({ model: "H100 SXM5", benchmark: SPEC, count: 1, average: 300 / 989, peak: 300 / 989, hours: 8760, memoryGb: 0, intensity: 217 }, chips);
  assert.equal(post.best.model, "H100 PCIe");
  near(post.current.kg, 881, 1);
  near(post.best.kg, 537, 1);
  const day = compare({ ...post.job, average: 0.85, peak: 0.85, hours: 24 }, chips).current;
  near(day.kwh, 22.96, 0.01);
  near(day.kg, 4.98, 0.01);
  near(post.current.score, 0.61, 0.005);
  near(post.options.find((o) => o.model === "L4").score, 0.97, 0.005);
});

test("templates pass their own contract", () => {
  for (const name of Object.keys(CONTRACTS)) assert.deepEqual(validate(name, parseCsv(template(name))).errors, []);
});

test("bad rows are reported by row and column, and nothing is half-loaded", () => {
  const bad = "model,benchmark,perf,max_w,idle_w\nA,b,fast,300,\n,b,1,300,\nC,b,1,-5,\nD,b,1,100,200\nE,b,1,100,\nE,b,2,100,";
  assert.throws(() => readFile(bad, chips, 0.2), (e) => ["Row 2: perf should be a number", "Row 3: model is empty", "Row 4: max_w must be above 0", "Row 5: idle_w must be lower", "Row 7: repeats"].every((m) => e.message.includes(m)));
  assert.throws(() => readFile("model,perf\nA,1", chips, 0.2), /Missing column: benchmark/);
  assert.throws(() => readFile("a,b\n1,2", chips, 0.2), /Not a file this tool knows/);
  assert.throws(() => readFile("", chips, 0.2), /empty/);
  assert.throws(() => readFile("region,g_co2e_per_kwh", chips, 0.2), /no rows/);
});

test("CSV quirks: BOM, semicolons, quotes, CRLF, blank lines", () => {
  assert.deepEqual(parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [["a", "b"], ["x;1", 'say "hi"']]);
  assert.deepEqual(parseCsv('a,b\n"two\nlines",2'), [["a", "b"], ["two\nlines", "2"]]);
});

test("uploads replace rows with the same key and add the rest", () => {
  const mine = { ...chips[0], perf: 1 };
  const out = merge("chips", chips, [mine]);
  assert.equal(out.length, chips.length);
  assert.equal(out.find((c) => c.model === mine.model && c.benchmark === mine.benchmark).perf, 1);
});

test("device names from real tools are recognised, and look-alikes aren't", () => {
  const names = {
    "NVIDIA H100 80GB HBM3": "H100 SXM5", "NVIDIA H100 PCIe": "H100 PCIe", "NVIDIA H100 NVL": null, "NVIDIA H200": "H200 SXM", "NVIDIA H200 NVL": null,
    "NVIDIA A100-SXM4-80GB": "A100 SXM4", "NVIDIA A100 80GB PCIe": "A100 PCIe", "NVIDIA A100 PCIe 80 GB": "A100 PCIe", "NVIDIA A100-SXM4-40GB": null,
    "NVIDIA L40S": "L40S", "NVIDIA L40": "L40", "NVIDIA L4": "L4", "NVIDIA GeForce RTX 4090": null, "AMD Instinct MI300X": "MI300X", "h100 sxm5": "H100 SXM5",
  };
  for (const [name, model] of Object.entries(names)) assert.equal(identify(name, chips), model, name);
});

test("nvidia-smi log: load comes from power, not utilization.gpu", () => {
  const { kind, from, job } = readFile(text("fixtures/nvidia-smi.csv"), chips, 0.2);
  assert.deepEqual([kind, from, job.model, job.count, job.memoryGb], ["job", "nvidia-smi", "H100 SXM5", 2, 140]);
  near(job.average, 0.375);   // loads of 0, 0.5, 0 and 1. The log's own utilisation column averages 50%.
  assert.equal(job.peak, 1);
});

test("CodeCarbon run", () => {
  const csv = "timestamp,run_id,duration,energy_consumed,gpu_energy,gpu_count,gpu_model,country_name\nt,1,7200,3,1.6434,2,2 x NVIDIA H100 80GB HBM3,France";
  const { from, job } = readFile(csv, chips, 0.2);
  assert.equal(from, "CodeCarbon"); assert.equal(job.hours, 2); assert.equal(job.region, "France");
  near(job.average, 0.5);     // 1.6434 kWh ÷ 2 h ÷ 2 GPUs = 410.85 W, halfway from 121.7 W to 700 W
});

test("Green Algorithms round trip", () => {
  const chip = chips.find((c) => c.model === "H100 SXM5");
  const out = toGreenAlgorithms({ count: 8, average: 0.3, hours: 100.5, intensity: 217, pue: 1.56 }, chip);
  const theirs = out.replace("other", "NVIDIA H100 SXM5 80GB");
  const { from, job } = readFile(theirs, chips, 0.2);
  assert.equal(from, "Green Algorithms");
  assert.deepEqual(job, { model: "H100 SXM5", count: 8, average: 0.3, hours: 100.5, intensity: 217, pue: 1.56 });
});

test("the picture matches the numbers: pads add up to the energy, on one scale", () => {
  const r = compare({ model: "H100 SXM5", benchmark: "Llama 2 70B tokens/s (MLPerf Server)", count: 8, average: 0.3, peak: 0.6, hours: 8760, memoryGb: 160, intensity: 217 }, chips);
  for (const setups of [[r.current, r.best], [r.current], [r.best, r.options.at(-1)]]) {
    const { unit, counts } = pads(setups);
    setups.forEach((o, i) => {
      near(counts[i].total * unit, o.kwh, unit / 2 + 1e-6);
      near(counts[i].waiting * unit, o.waitingKwh, unit / 2 + 1e-6);
      assert.ok(counts[i].total <= 60);
    });
  }
  assert.equal(pads([{ kwh: 1e-6, waitingKwh: 0 }, { kwh: 1, waitingKwh: 0 }]).counts[0].total, 1, "never drawn as nothing");
});

test("the comparison uses units that fit the benchmark", () => {
  near(units("Llama tokens/s (MLPerf Server)").energy(700, 3821), 50.89, 0.01);   // Wh per million tokens
  near(units(SPEC).energy(700, 989), 0.708, 0.001);                                // pJ per operation
  assert.equal(units("my own score").rate, "units/s");
  assert.equal(inWords([{ demand: 1, least: 0 }, { demand: 2, least: 1 }], [{ model: "A" }, { model: "B" }], "x/s"), "Least power: A up to 1 x/s, then B from 1.");
});
