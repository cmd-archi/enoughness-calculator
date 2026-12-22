import test from "node:test";
import assert from "node:assert/strict";
import { chipsNeeded, compare, demandCurve, footprint, greenAlgorithms, idleFix, levers, paybackYears, powerAt, robustness } from "../engine.js";

const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const B = "test/s";
const big = { model: "Big", benchmark: B, perf: 100, max_w: 500, idle_w: 100, memory_gb: 80, embodied_kg: 100 };
const small = { model: "Small", benchmark: B, perf: 25, max_w: 100, idle_w: 20, memory_gb: 20, embodied_kg: 10 };
const job = { model: "Big", benchmark: B, count: 2, average: 0.25, peak: 0.25, hours: 1000, memoryGb: 0, intensity: 200, pue: 1.5, price: 0.1, scc: 100 };

test("footprint matches a hand calculation", () => {
  // 2 × (100 + 400 × 0.25) = 400 W; × 1000 h × 1.5 = 600 kWh; × 200 g = 120 kg; $60; $12
  const f = footprint(big, 2, 0.25, { ...job });
  assert.deepEqual([f.watts, f.kwh, f.kg, f.electricity, f.social], [400, 600, 120, 60, 12]);
});

test("a smaller setup is found, scored and priced", () => {
  // The job is 2 × 100 × 0.25 = 50/s, so 2 Small at full load = 200 W, or 1 Big at half load = 300 W.
  const r = compare(job, [big, small]);
  assert.equal(r.best.model, "Small"); assert.equal(r.best.n, 2); near(r.best.watts, 200); near(r.best.kg, 60);
  near(r.current.score, 0.5); assert.equal(r.best.score, 1);
  assert.equal(r.fewer.n, 1); near(r.fewer.watts, 300);
  // 20 kg to make, 60 kg saved in 1000 of 8760 hours
  near(paybackYears(r, r.best), (20 / 60) * (1000 / 8760));
  assert.equal(paybackYears(r, r.fewer), null, "keeping your own chips costs nothing to make");
});

test("busiest load decides how many chips, average load decides the energy", () => {
  const r = compare({ ...job, peak: 1 }, [big, small]);
  const s = r.options.find((o) => o.model === "Small");
  assert.equal(s.n, 8); near(s.load, 0.25); near(s.watts, 8 * (20 + 80 * 0.25));
});

test("every option does the same work", () => {
  const r = compare({ ...job, peak: 0.6, scaling: 0.8 }, [big, small]);
  for (const o of r.options) near(o.n * (o.model === "Big" ? 100 : 25) * (o.n > 1 ? 0.8 : 1) * o.load, r.work);
});

test("memory can force more chips, and unknown memory rules a chip out", () => {
  assert.equal(chipsNeeded(small, 10, 70, 1, 8), 4);
  assert.equal(chipsNeeded({ ...small, memory_gb: null }, 10, 70, 1, 8), null);
  assert.equal(chipsNeeded({ ...small, memory_gb: null }, 10, 0, 1, 8), 1);
  assert.throws(() => compare({ ...job, memoryGb: 500 }, [big]), /needs 500 GB/);
});

test("a setup that can't be beaten scores 1", () => {
  const r = compare({ ...job, model: "Small", average: 1, peak: 1 }, [big, small]);
  assert.ok(r.enough); assert.equal(r.current.score, 1); assert.equal(r.fewer, null);
});

test("chips are only compared within one benchmark", () => {
  const other = { ...small, model: "Other", benchmark: "something else" };
  assert.deepEqual(compare(job, [big, other]).options.map((o) => o.model), ["Big"]);
});

test("PUE, grid and price never change the ranking, so they aren't robustness cases", () => {
  const order = (change) => compare({ ...job, ...change }, [big, small]).options.map((o) => o.model).join();
  for (const change of [{ pue: 1 }, { pue: 3 }, { intensity: 5 }, { intensity: 0 }, { price: 9 }]) assert.equal(order(change), order({}));
  assert.ok(!robustness(job, [big, small]).rows.some((r) => /PUE|grid|price/i.test(r.label)));
});

test("robustness reports a flip", () => {
  const guess = { ...small, idle_w: null, max_w: 145 };     // wins only if its unmeasured idle power is low
  const r = robustness({ ...job, average: 0.1, peak: 0.5 }, [{ ...big }, guess]);
  assert.ok(r.holds < r.rows.length);
  assert.ok(r.low <= r.high);
});

test("hardware and location savings add up sensibly", () => {
  const l = levers(compare(job, [big, small]), 100);
  near(l.hardware, 60); near(l.location, 60); near(l.both, 90);
});

test("the Green Algorithms figure is ours without the idle floor", () => {
  const free = { ...big, idle_w: 0 };
  near(greenAlgorithms(job, big).kwh, footprint(free, 2, 0.25, { ...job }).kwh);
});

test("impossible inputs are refused in plain words", () => {
  for (const [change, message] of [[{ count: 0 }, /whole number/], [{ count: 1.5 }, /whole number/], [{ average: 0 }, /above 0%/], [{ average: NaN }, /above 0%/],
    [{ peak: 0.1 }, /lower than average/], [{ pue: 0.5 }, /PUE/], [{ hours: 0 }, /Hours/], [{ model: "Nope" }, /Nope/]]) {
    assert.throws(() => compare({ ...job, ...change }, [big, small]), message);
  }
});

test("the idle fix only saves power spent waiting", () => {
  const chip = { ...big, low_idle_w: 40 };
  const r = compare(job, [chip, small]);
  near(r.current.waitingKwh, (1000 * 2 * 100 * 0.75 * 1.5) / 1000);
  near(idleFix(r, chip).kwh, (1000 * 2 * 60 * 0.75 * 1.5) / 1000);
  assert.equal(idleFix(r, big), null, "no measurement, no claim");
  const busy = compare({ ...job, average: 1, peak: 1 }, [chip]);
  assert.equal(idleFix(busy, chip).kwh, 0);
});

test("power against demand adds chips only when they're needed", () => {
  assert.deepEqual(powerAt(big, 100, 0.2), { n: 1, load: 1, watts: 500 });
  assert.equal(powerAt(big, 101, 0.2).n, 2);
  near(powerAt(big, 50, 0.2).watts, 300);
  const curve = demandCurve([big, small], 100, 0.2, 4);     // 25, 50, 75 and 100 per second
  assert.deepEqual(curve.map((c) => c.least), [1, 1, 1, 1]);
  assert.equal(demandCurve([{ ...big, max_w: 300 }, small], 100, 0.2, 4)[3].least, 0);
});
