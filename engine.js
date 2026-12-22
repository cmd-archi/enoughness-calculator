// The whole model. Pure functions, no DOM, no network: the page and the tests both import this file.
//
//   power  = idle + (max − idle) × load             watts per chip
//   energy = hours × chips × power × PUE / 1000     kWh   (Green Algorithms, plus the idle floor)
//   carbon = energy × grid intensity / 1000         kg CO2e
//   score  = lowest carbon that does the job ÷ carbon of your setup     1 = enough

// Every default the model falls back on, with where it comes from.
export const ASSUMPTIONS = {
  idleShare: {
    label: "Idle power, when a chip has no measured figure", value: 0.20, unit: "of max power",
    source: "Lawrence Berkeley National Laboratory (2025 update): AI servers idle at 20% of rated power, 30% in its high case",
    url: "https://eta-publications.lbl.gov/publications/united-states-data-center-energy-2025",
  },
  pue: {
    label: "Data-centre overhead (PUE)", value: 1.56, unit: "×",
    source: "Green Algorithms data v3.1 default, from Uptime Institute's 2024 survey",
    url: "https://github.com/Cambridge-Sustainable-Computing-Lab/Green-Algorithms-data",
  },
  price: {
    label: "Electricity price", value: 0.0862, unit: "USD/kWh",
    source: "US EIA: average US industrial price in 2025. Replace it with what you pay",
    url: "https://www.eia.gov/energyexplained/electricity/prices-and-factors-affecting-prices.php",
  },
  scc: {
    label: "Social cost of carbon", value: 190, unit: "USD/tonne",
    source: "US EPA (2023), central estimate at a 2% discount rate. Withdrawn as US federal guidance in 2025",
    url: "https://www.epa.gov/environmental-economics/scghg",
  },
  scaling: {
    label: "Throughput kept when work is split across chips", value: 1, unit: "×",
    source: "Assumption: perfect scaling. The robustness check also tries 0.8",
  },
};
export const defaults = () => Object.fromEntries(Object.entries(ASSUMPTIONS).map(([k, a]) => [k, a.value]));

const HOURS_PER_YEAR = 8760;
const EPSILON = 1e-9;

const capacity = (chip, n, scaling) => n * chip.perf * (n > 1 ? scaling : 1);
export const idleWatts = (chip, idleShare) => chip.idle_w ?? chip.max_w * idleShare;

/** Energy, carbon and cost of running `n` chips at an average load (0–1). */
export function footprint(chip, n, load, job) {
  const idle = idleWatts(chip, job.idleShare);
  const watts = n * (idle + (chip.max_w - idle) * load);
  const kwh = (job.hours * watts * job.pue) / 1000;
  const kg = (kwh * job.intensity) / 1000;
  return {
    model: chip.model, n, load, watts, kwh, kg,
    electricity: kwh * job.price,
    social: (kg / 1000) * job.scc,
    embodiedKg: chip.embodied_kg == null ? null : n * chip.embodied_kg,
    idleMeasured: chip.idle_w != null,
    waitingKwh: (job.hours * n * idle * (1 - load) * job.pue) / 1000,   // drawn while waiting for work
  };
}

/** Fewest chips that cover the busiest moment and hold the job in memory, or null if over the limit. */
export function chipsNeeded(chip, peakWork, memoryGb, scaling, maxChips) {
  if (memoryGb > 0 && !chip.memory_gb) return null;
  for (let n = Math.max(1, Math.ceil((memoryGb || 0) / (chip.memory_gb || 1) - EPSILON)); n <= maxChips; n++) {
    if (capacity(chip, n, scaling) >= peakWork * (1 - EPSILON)) return n;
  }
  return null;
}

function check(job) {
  const need = (ok, message) => { if (!ok) throw new Error(message); };
  const number = (v) => typeof v === "number" && Number.isFinite(v);
  need(Number.isInteger(job.count) && job.count >= 1 && job.count <= 100000, "Number of chips must be a whole number from 1 to 100,000.");
  need(number(job.average) && job.average > 0 && job.average <= 1, "Average load must be above 0% and at most 100%.");
  need(number(job.peak) && job.peak <= 1, "Busiest load must be at most 100%.");
  need(job.peak >= job.average, "Busiest load can't be lower than average load.");
  need(number(job.hours) && job.hours > 0, "Hours must be above 0.");
  need(number(job.memoryGb) && job.memoryGb >= 0, "Memory can't be negative.");
  need(number(job.intensity) && job.intensity >= 0, "Grid carbon intensity can't be negative.");
  need(number(job.pue) && job.pue >= 1, "PUE can't be below 1.");
  need(number(job.price) && job.price >= 0 && number(job.scc) && job.scc >= 0, "Prices can't be negative.");
  need(number(job.idleShare) && job.idleShare >= 0 && job.idleShare < 1, "Idle share must be from 0% to 99%.");
  need(number(job.scaling) && job.scaling > 0 && job.scaling <= 1, "Scaling must be above 0 and at most 1.");
}

/**
 * Compare a running setup with every chip measured on the same benchmark.
 *
 * job: { model, benchmark, count, average, peak, hours, memoryGb, intensity, ...assumptions }
 * Average load sets the energy. Busiest load sets how many chips are needed.
 */
export function compare(job, chips) {
  job = { ...defaults(), ...job };
  check(job);
  const pool = chips.filter((c) => c.benchmark === job.benchmark);
  const mine = pool.find((c) => c.model === job.model);
  if (!mine) throw new Error(`${job.model} has no "${job.benchmark}" figure.`);
  if (job.memoryGb > job.count * (mine.memory_gb || Infinity)) {
    throw new Error(`The job needs ${job.memoryGb} GB, but ${job.count}× ${mine.model} hold ${job.count * mine.memory_gb} GB.`);
  }
  const total = capacity(mine, job.count, job.scaling);
  const work = total * job.average;
  const peakWork = total * job.peak;
  const maxChips = Math.max(8, job.count * 2);

  const current = footprint(mine, job.count, job.average, job);
  const options = [], excluded = [];
  for (const chip of pool) {
    const n = chipsNeeded(chip, peakWork, job.memoryGb, job.scaling, maxChips);
    if (n == null) { excluded.push(chip.model); continue; }
    options.push(footprint(chip, n, work / capacity(chip, n, job.scaling), job));
  }
  options.sort((a, b) => a.kg - b.kg || a.watts - b.watts);
  // Rank by watts, not kg: they agree, and watts still work on a zero-carbon grid.
  const lowest = Math.min(current.watts, options[0]?.watts ?? Infinity);
  for (const o of [current, ...options]) o.score = lowest / o.watts;
  const best = options[0] && options[0].watts < current.watts * (1 - EPSILON) ? options[0] : current;
  const same = options.find((o) => o.model === job.model);
  return {
    job, current, options, excluded, best, work, peakWork, unit: job.benchmark,
    enough: best === current,
    fewer: same && same.n < job.count ? same : null,     // the option that needs no purchase
  };
}

/** Years for the carbon saved to repay making the new chips. Null if unknown or never. */
export function paybackYears(result, option) {
  const saved = result.current.kg - option.kg;
  if (option.embodiedKg == null || option.model === result.current.model || saved <= 0) return null;
  return (option.embodiedKg / saved) * (result.job.hours / HOURS_PER_YEAR);
}

/**
 * Does the answer survive other assumptions? Every case here is able to change the ranking.
 * PUE, grid and price are left out on purpose: they multiply every option equally, so they never can.
 */
export function robustness(job, chips) {
  const base = compare(job, chips);
  const scaled = (pick, factor) => chips.map((c) => (pick(c) ? { ...c, perf: c.perf * factor } : c));
  const cases = [
    ["Unmeasured chips idle at 10%", { idleShare: 0.1 }, chips],
    ["Unmeasured chips idle at 35%", { idleShare: 0.35 }, chips],
    ["Splitting work across chips loses 20%", { scaling: 0.8 }, chips],
    ["Busiest load is a quarter higher", { peak: Math.min(1, base.job.peak * 1.25) }, chips],
  ];
  if (base.best.model !== base.job.model) {
    cases.push([`${base.best.model} is 20% slower than its score`, {}, scaled((c) => c.model === base.best.model, 0.8)]);
  }
  const rows = cases.map(([label, change, pool]) => {
    const r = compare({ ...base.job, ...change }, pool);
    const pick = r.options.find((o) => o.model === base.best.model);
    return {
      label, best: r.best, holds: r.best.model === base.best.model,
      saving: pick ? 1 - pick.kwh / r.current.kwh : null,   // share of energy the base pick still saves
    };
  });
  const savings = [1 - base.best.kwh / base.current.kwh, ...rows.map((r) => r.saving)].filter((s) => s != null);
  return { rows, holds: rows.filter((r) => r.holds).length, low: Math.min(...savings), high: Math.max(...savings) };
}

/**
 * What turning off the driver's idle boost saves on the current setup (CUDA_DISABLE_PERF_BOOST=1).
 * Only for chips where someone has measured it. Null otherwise.
 */
export function idleFix(result, chip) {
  if (chip.low_idle_w == null || chip.idle_w == null) return null;
  const { job, current } = result;
  const kwh = current.waitingKwh * (1 - chip.low_idle_w / chip.idle_w);
  return { kwh, kg: (kwh * job.intensity) / 1000, electricity: kwh * job.price, share: kwh / current.kwh };
}

/** Watts drawn by the fewest of one chip that can meet a demand, in the benchmark's own units. */
export function powerAt(chip, demand, idleShare) {
  const n = Math.max(1, Math.ceil(demand / chip.perf - EPSILON));
  const idle = idleWatts(chip, idleShare);
  return { n, load: demand / (n * chip.perf), watts: n * (idle + (chip.max_w - idle) * (demand / (n * chip.perf))) };
}

/** Power for each chip as demand grows from near zero to `top`, and which one draws least at each step. */
export function demandCurve(chips, top, idleShare, steps = 240) {
  return Array.from({ length: steps }, (_, i) => {
    const demand = (top * (i + 1)) / steps;
    const points = chips.map((c) => powerAt(c, demand, idleShare));
    const least = points.reduce((best, p, k) => (p.watts < points[best].watts ? k : best), 0);
    return { demand, points, least };
  });
}

/** Is changing hardware or changing grid the bigger lever? `elsewhere` is the other grid's intensity. */
export function levers(result, elsewhere) {
  const move = elsewhere / result.job.intensity;
  return {
    hardware: result.current.kg - result.best.kg,
    location: result.current.kg * (1 - move),
    both: result.current.kg - result.best.kg * move,
  };
}

/** What the Green Algorithms calculator reports for the same setup: max power × usage, no idle floor. */
export function greenAlgorithms(job, chip) {
  job = { ...defaults(), ...job };
  const kwh = (job.hours * job.count * chip.max_w * job.average * job.pue) / 1000;
  return { kwh, kg: (kwh * job.intensity) / 1000 };
}

// Everyday comparisons, using Green Algorithms' own reference values (data v3.1, context.csv).
export const EVERYDAY = { treeYearKg: 11, carKgPerKm: 0.175 };
