// Reading files: the two data contracts, plus logs from tools people already run.
// Everything happens in the browser. Nothing is uploaded anywhere.

export const CONTRACTS = {
  chips: {
    title: "Chips",
    about: "Your own hardware or benchmark results. One row per chip per benchmark. Chips are only ever compared within one benchmark.",
    columns: [
      { name: "model", type: "text", required: true, about: "Chip name", example: "My ASIC" },
      { name: "benchmark", type: "text", required: true, about: "What perf measures. Use the same text on every row you want compared", example: "My chatbot (requests/s)" },
      { name: "perf", type: "number", required: true, above: 0, about: "Throughput of one chip. Higher is faster", example: "420" },
      { name: "max_w", type: "number", required: true, above: 0, about: "Watts at full load: measured, or the spec-sheet TDP", example: "300" },
      { name: "idle_w", type: "number", min: 0, about: "Watts with the job loaded but no work arriving. Estimated if empty", example: "55" },
      { name: "low_idle_w", type: "number", min: 0, about: "The same, with the driver's idle boost turned off (CUDA_DISABLE_PERF_BOOST=1)", example: "" },
      { name: "memory_gb", type: "number", min: 0, about: "Memory per chip. Without it, the chip is skipped when a job needs memory", example: "48" },
      { name: "embodied_kg", type: "number", min: 0, about: "kg CO2e to manufacture one chip", example: "" },
      { name: "source", type: "text", about: "Where the numbers come from", example: "Our load test, March 2026" },
    ],
    row(r) {
      if (r.idle_w != null && r.idle_w >= r.max_w) return "idle_w must be lower than max_w";
      if (r.low_idle_w != null && !(r.low_idle_w <= r.idle_w)) return "low_idle_w needs an idle_w that is at least as high";
    },
    key: (r) => `${r.model}|${r.benchmark}`,
  },
  grids: {
    title: "Grids",
    about: "Your own carbon intensity: a supplier's figure, a site meter, or a region that isn't listed.",
    columns: [
      { name: "region", type: "text", required: true, about: "Name shown in the list", example: "Our Leeds site" },
      { name: "g_co2e_per_kwh", type: "number", required: true, min: 0, about: "Grams of CO2e per kWh", example: "95" },
      { name: "year", type: "number", min: 1990, about: "Year the figure covers", example: "2025" },
      { name: "basis", type: "text", about: "lifecycle or direct. Only compare like with like", example: "lifecycle" },
      { name: "source", type: "text", about: "Where the number comes from", example: "Supplier disclosure" },
    ],
    key: (r) => r.region,
  },
};

export const NVIDIA_SMI_COMMAND =
  "nvidia-smi --query-gpu=timestamp,index,name,power.draw,power.limit,utilization.gpu,memory.used,memory.total --format=csv -l 5 > usage.csv";

/** CSV text → array of rows. Handles quotes, line breaks inside quotes, BOMs, and , ; or tab separators. */
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, "");
  const header = text.split(/\r?\n/, 1)[0];
  const separator = [",", ";", "\t"].map((s) => [header.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [];
  let row = [], cell = "", quoted = false;
  const endRow = () => { row.push(cell.trim()); if (row.some((c) => c !== "")) rows.push(row); row = []; cell = ""; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (ch === separator) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n") endRow();
    else if (ch !== "\r") cell += ch;
  }
  endRow();
  return rows;
}

const objects = (rows) => {
  const names = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? ""])));
};

/** Check rows against a contract. Returns { records, errors }; any error means nothing should be used. */
export function validate(name, rows) {
  const contract = CONTRACTS[name];
  const errors = [], records = [], seen = new Set();
  const header = rows[0].map((h) => h.toLowerCase());
  for (const c of contract.columns) {
    if (c.required && !header.includes(c.name)) errors.push(`Missing column: ${c.name}`);
  }
  if (errors.length) return { records, errors };
  if (rows.length === 1) return { records, errors: ["The file has headings but no rows"] };
  rows.slice(1).forEach((cells, i) => {
    const line = i + 2, record = {};
    let ok = true;
    const fail = (message) => { errors.push(`Row ${line}: ${message}`); ok = false; };
    for (const c of contract.columns) {
      const raw = cells[header.indexOf(c.name)] ?? "";
      if (raw === "") {
        record[c.name] = null;
        if (c.required) fail(`${c.name} is empty`);
      } else if (c.type === "number") {
        const value = Number(raw);
        if (!Number.isFinite(value)) fail(`${c.name} should be a number, got "${raw}"`);
        else if (c.above != null && value <= c.above) fail(`${c.name} must be above ${c.above}, got ${raw}`);
        else if (c.min != null && value < c.min) fail(`${c.name} must be at least ${c.min}, got ${raw}`);
        record[c.name] = value;
      } else record[c.name] = raw;
    }
    const problem = ok && contract.row?.(record);
    if (problem) fail(problem);
    if (ok && seen.has(contract.key(record))) fail(`repeats an earlier row (${contract.key(record).replace("|", ", ")})`);
    seen.add(contract.key(record));
    if (ok) records.push(record);
  });
  return { records, errors };
}

export const template = (name) => {
  const cols = CONTRACTS[name].columns;
  const quote = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `${cols.map((c) => c.name).join(",")}\n${cols.map((c) => quote(c.example)).join(",")}\n`;
};

/** Add rows to a table, replacing any with the same key. */
export function merge(name, table, records) {
  const key = CONTRACTS[name].key;
  const fresh = new Set(records.map(key));
  return [...table.filter((r) => !fresh.has(key(r))), ...records];
}

// How each chip names itself in nvidia-smi, CodeCarbon and Green Algorithms output.
const ALIASES = [
  ["H200 SXM", /\bH200\b(?!.*NVL)/i], ["B200", /\bB200\b/i],
  ["H100 PCIe", /\bH100\b.*PCIe/i], ["H100 SXM5", /\bH100\b(?!.*(PCIe|NVL|MIG)).*(SXM|HBM3)/i],
  ["A100 PCIe", /\bA100\b(?!.*40 ?GB).*PCIe/i], ["A100 SXM4", /\bA100\b(?!.*40 ?GB).*SXM/i],
  ["L40S", /\bL40S\b/i], ["L40", /\bL40\b/i], ["L4", /\bL4\b/i],
  ["MI355X", /\bMI355X\b/i], ["MI325X", /\bMI325X\b/i], ["MI300X", /\bMI300X\b/i], ["MI250X", /\bMI250X\b/i], ["MI210", /\bMI210\b/i],
];

/** Match a reported device name to a chip in the table, or null. Exact names win, so your own chips work too. */
export function identify(name, chips) {
  const clean = String(name).trim().toLowerCase();
  const exact = chips.find((c) => c.model.toLowerCase() === clean);
  if (exact) return exact.model;
  const alias = ALIASES.find(([, pattern]) => pattern.test(name))?.[0];
  return chips.some((c) => c.model === alias) ? alias : null;
}

const known = (name, chips) => {
  const model = identify(name, chips);
  if (!model) throw new Error(`Found "${name}", which isn't in the chip list. Add it with a chips file, then try again.`);
  return chips.find((c) => c.model === model);
};
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const percentile = (a, p) => [...a].sort((x, y) => x - y)[Math.ceil(p * a.length) - 1];
const loadFromWatts = (watts, chip, idleShare) => {
  const idle = chip.idle_w ?? chip.max_w * idleShare;
  return clamp((watts - idle) / (chip.max_w - idle), 0, 1);
};

/**
 * nvidia-smi log → job. Load comes from power, not utilization.gpu: that column only says a program
 * was running, so a barely used GPU can read 100%.
 */
function fromNvidiaSmi(rows, chips, idleShare) {
  const records = objects(rows);
  const value = (r, column) => parseFloat(Object.entries(r).find(([k]) => k.startsWith(column))?.[1]);
  const names = [...new Set(records.map((r) => r.name).filter(Boolean))];
  if (!names.length) throw new Error("The log has no GPU names. Include `name` in the query.");
  if (names.length > 1) throw new Error(`The log mixes GPU types (${names.join(", ")}). Log one type at a time.`);
  const chip = known(names[0], chips);
  const byGpu = new Map(), loads = [];
  for (const r of records) {
    const watts = value(r, "power.draw");
    if (!Number.isFinite(watts)) continue;
    const id = r.index ?? "0";
    const memory = value(r, "memory.used");
    byGpu.set(id, Math.max(byGpu.get(id) ?? 0, Number.isFinite(memory) ? memory : 0));
    loads.push(loadFromWatts(watts, chip, idleShare));
  }
  if (!loads.length) throw new Error("The log has no power readings. Some GPUs don't report power.draw.");
  const average = Math.max(0.01, mean(loads));
  return {
    job: {
      model: chip.model, count: byGpu.size, average, peak: Math.max(average, percentile(loads, 0.99)),
      memoryGb: Math.min(byGpu.size * (chip.memory_gb ?? Infinity), Math.round([...byGpu.values()].reduce((a, b) => a + b, 0) / 1024)),
    },
    note: `${byGpu.size}× ${chip.model}, from ${loads.length} power readings. Memory is the total in use: lower it if each chip holds a copy of the same model.`,
  };
}

/** CodeCarbon emissions.csv → job (the last run in the file). */
function fromCodeCarbon(rows, chips, idleShare) {
  const r = objects(rows).at(-1);
  const seconds = Number(r.duration), kwh = Number(r.gpu_energy), count = Math.round(Number(r.gpu_count));
  if (!(seconds > 0)) throw new Error("The last CodeCarbon run has no duration.");
  if (!(kwh > 0 && count > 0)) throw new Error("The last CodeCarbon run recorded no GPU energy.");
  const chip = known(r.gpu_model.replace(/^\s*\d+\s*x\s*/i, ""), chips);
  const average = Math.max(0.01, loadFromWatts((kwh * 3.6e6) / seconds / count, chip, idleShare));
  return {
    job: { model: chip.model, count, average, hours: seconds / 3600, region: r.country_name || undefined },
    note: `${count}× ${chip.model} over ${(seconds / 3600).toFixed(1)} h. CodeCarbon only records the average, so check the busiest load.`,
  };
}

/** A CSV exported from calculator.green-algorithms.org → job. */
function fromGreenAlgorithms(rows, chips) {
  const r = objects(rows).at(-1);     // the row before it holds units
  if (!/GPU/.test(r.coreType)) throw new Error("This Green Algorithms file is CPU-only. The built-in chips are GPUs and accelerators.");
  const chip = known(r.GPUmodel, chips);
  const hours = Number(r.runTime_hour) + Number(r.runTime_min || 0) / 60;
  const count = Math.round(Number(r.numberGPUs)), average = Number(r.usageGPU);
  if (!(hours > 0 && count > 0 && average > 0)) throw new Error("The file needs a run time, a number of GPUs and a usage above 0.");
  const intensity = Number(r.carbonIntensity), pue = Number(r.PUE);
  return {
    job: {
      model: chip.model, count, average, hours,
      ...(intensity > 0 && { intensity }), ...(pue >= 1 && { pue }),
    },
    note: `${count}× ${chip.model} for ${+hours.toFixed(2)} h. Green Algorithms only records the average, so check the busiest load.`,
  };
}

/**
 * Work out what a dropped file is and read it.
 * Returns { kind: "chips" | "grids", records } or { kind: "job", from, job, note }. Throws with a readable message.
 */
export function readFile(text, chips, idleShare) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error("The file is empty.");
  const has = (...names) => names.every((n) => rows[0].some((h) => h.trim().toLowerCase().startsWith(n)));
  const need = () => { if (rows.length < 2) throw new Error("The file has headings but no rows."); };
  if (has("coretype", "runtime_hour")) { need(); return { kind: "job", from: "Green Algorithms", ...fromGreenAlgorithms(rows, chips) }; }
  if (has("duration", "energy_consumed")) { need(); return { kind: "job", from: "CodeCarbon", ...fromCodeCarbon(rows, chips, idleShare) }; }
  if (has("name", "power.draw")) { need(); return { kind: "job", from: "nvidia-smi", ...fromNvidiaSmi(rows, chips, idleShare) }; }
  const name = has("region") || has("g_co2e_per_kwh") ? "grids" : has("model") || has("max_w") ? "chips" : null;
  if (!name) throw new Error("Not a file this tool knows. It reads chips, grids, nvidia-smi, CodeCarbon and Green Algorithms CSVs.");
  const { records, errors } = validate(name, rows);
  if (errors.length) {
    throw new Error(errors.slice(0, 5).join("\n") + (errors.length > 5 ? `\n…and ${errors.length - 5} more` : ""));
  }
  return { kind: name, records };
}

/** The same setup as a CSV that calculator.green-algorithms.org can import. */
export function toGreenAlgorithms(job, chip) {
  const minutes = Math.round(job.hours * 60);
  const fields = {
    coreType: ["string", "GPU"], numberGPUs: ["unit", job.count], GPUmodel: ["string", "other"], tdpGPU: ["Watt", chip.max_w],
    ...(chip.memory_gb && { GPU_memory: ["GB", chip.memory_gb] }),
    usageGPUradio: ["str", "Yes"], usageGPU: ["< 1", +job.average.toFixed(4)], memory: ["GB", 0],
    runTime_hour: ["hour", Math.floor(minutes / 60)], runTime_min: ["minutes", minutes % 60],
    platformType: ["string", "localServer"], locationContinent: ["string", "custom"], carbonIntensity: ["gCO2e/kWh", job.intensity],
    PUEradio: ["string", "Yes"], PUE: ["> 1", job.pue], mult_factor_radio: ["string", "No"], mult_factor: ["> 0", 1],
    appVersion: ["string", "v3.1"],
  };
  const line = (cells) => cells.join(";");
  return [Object.keys(fields), Object.values(fields).map((f) => f[0]), Object.values(fields).map((f) => f[1])].map(line).join("\n") + "\n";
}
