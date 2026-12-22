// Rebuilds the parts of chips.csv and grids.csv that come from published datasets.
//
//   node data/build.mjs        (needs internet, Node 20+)
//
// Hand-kept rows are left alone: chip specs in chips.csv (benchmark "Peak BF16 TFLOPS", each with a
// link to the maker's page) and US states in grids.csv (EPA eGRID, published as a spreadsheet).
import { readFileSync, writeFileSync } from "node:fs";
import { parseCsv, CONTRACTS } from "../data.js";

const here = (f) => new URL(f, import.meta.url);
const load = (f) => { const [h, ...rows] = parseCsv(readFileSync(here(f), "utf8")); return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); };
const quote = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
const save = (f, name, rows) => {
  const cols = CONTRACTS[name].columns.map((c) => c.name);
  writeFileSync(here(f), [cols, ...rows.map((r) => cols.map((c) => quote(r[c] ?? "")))].map((r) => r.join(",")).join("\n") + "\n");
  console.log(`${f}: ${rows.length} rows`);
};
const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
};

// ---------- grids: Ember, via Our World in Data (CC BY 4.0) ----------
const OWID = "https://ourworldindata.org/grapher/carbon-intensity-electricity";
async function grids() {
  const [head, ...rows] = parseCsv(await (await get(`${OWID}.csv?v=1&csvType=full&useColumnShortNames=true`)).text());
  const at = (n) => head.indexOf(n);
  const latest = new Map();
  for (const r of rows) {
    const [name, code, year, value] = [r[at("entity")], r[at("code")], +r[at("year")], +r[at("co2_intensity__gco2_kwh")]];
    const wanted = (code && !code.startsWith("OWID")) || name === "World" || name === "European Union (27)";
    if (wanted && year >= 2023 && year > (latest.get(name)?.year ?? 0)) latest.set(name, { year, value });
  }
  const countries = [...latest].map(([region, { year, value }]) => ({
    region, g_co2e_per_kwh: Math.round(value), year, basis: "lifecycle", source: `Ember via Our World in Data ${OWID}`,
  })).sort((a, b) => a.region.localeCompare(b.region));
  if (countries.length < 100) throw new Error(`Only ${countries.length} countries: has the source changed format?`);
  save("grids.csv", "grids", [...countries, ...load("grids.csv").filter((r) => r.basis === "direct")]);
}

// ---------- MLPerf Inference, datacenter, closed division, Server scenario ----------
// Server means the tokens/s a system sustains within a response-time limit, which is what a live service needs.
// Newest round first: each chip uses the latest round it was submitted to.
const ROUNDS = [["6.1", "summary.json"], ["6.0", "summary_results.json"], ["5.1", "summary_results.json"], ["5.0", "summary_results.json"]];
const BENCHMARKS = { "llama2-70b-99.9": "Llama 2 70B tokens/s (MLPerf Server)", "llama3.1-8b": "Llama 3.1 8B tokens/s (MLPerf Server)" };
const ACCELERATORS = {      // exact names, so power-capped, virtualised and mixed systems are left out
  "NVIDIA H100-SXM-80GB": "H100 SXM5", "NVIDIA H100-PCIe-80GB": "H100 PCIe", "NVIDIA H200-SXM-141GB": "H200 SXM",
  "NVIDIA B200-SXM-180GB": "B200", "NVIDIA L40S": "L40S", "AMD Instinct MI300X 192GB HBM3": "MI300X",
  "AMD Instinct MI325X 256GB HBM3E": "MI325X", "AMD Instinct MI355X 288GB HBM3E": "MI355X",
};
// v6.1 renamed most fields, so read either spelling.
const entry = (e) => ({
  accelerator: String(e.accelerator_model_name ?? e.Accelerator).toLowerCase(), task: e.MlperfModel ?? e.Model,
  n: e.total_accelerators ?? (e["a#"] || 0) * (e.Nodes || 1), result: +(e.Result ?? e.Performance_Result),
  unit: e.Units ?? e.Performance_Units, where: e.Location, by: e.Organization ?? e.Submitter, id: e.ID,
  valid: (e.Division ?? e.Category) === "closed" && (e.SystemType ?? e.Suite) === "datacenter" &&
    e.Availability === "available" && e.Scenario === "Server" && !e.errors,
});
async function chips() {
  const names = Object.fromEntries(Object.entries(ACCELERATORS).map(([k, v]) => [k.toLowerCase(), v]));
  const best = new Map();
  const rounds = await Promise.all(ROUNDS.map(async ([v, file]) =>
    [v, await (await get(`https://raw.githubusercontent.com/mlcommons/inference_results_v${v}/main/${file}`)).json()]));
  for (const [version, entries] of rounds) {
    const round = new Map();
    for (const e of Object.values(entries).map(entry)) {
      const model = names[e.accelerator], benchmark = BENCHMARKS[e.task];
      if (!model || !benchmark || !e.valid || !e.n || !e.result) continue;
      if (!/^tokens\/s$/i.test(e.unit)) throw new Error(`Unexpected unit ${e.unit}`);
      const key = `${model}|${benchmark}`, perf = e.result / e.n;
      if (perf > (round.get(key)?.perf ?? 0)) round.set(key, { ...e, model, benchmark, perf, version });
    }
    for (const [k, r] of round) if (!best.has(k)) best.set(k, r);
  }
  const specs = load("chips.csv").filter((r) => !r.source.startsWith("MLPerf"));
  const spec = Object.fromEntries(specs.map((r) => [r.model, r]));
  const scored = [...best.values()].sort((a, b) => a.benchmark.localeCompare(b.benchmark) || b.perf - a.perf).map((r) => ({
    ...spec[r.model], model: r.model, benchmark: r.benchmark, perf: Math.round(r.perf),
    source: `MLPerf Inference v${r.version} ${r.id ? `result ${r.id}, ` : ""}${r.by}, ÷ ${r.n} accelerators https://github.com/mlcommons/inference_results_v${r.version}`,
  }));
  if (scored.length < 8) throw new Error(`Only ${scored.length} MLPerf rows: has the source changed format?`);
  save("chips.csv", "chips", [...scored, ...specs]);
}

await Promise.all([grids(), chips()]);
