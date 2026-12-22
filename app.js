import { ASSUMPTIONS, EVERYDAY, compare, defaults, greenAlgorithms, levers, paybackYears, robustness } from "./engine.js";
import { CONTRACTS, NVIDIA_SMI_COMMAND, merge, parseCsv, readFile, template, toGreenAlgorithms, validate } from "./data.js";

const $ = (id) => document.getElementById(id);
const form = $("form"), field = form.elements;

/** Build an element. Text goes in as text, never as HTML, so uploaded files can't inject markup. */
function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
/** Round to a few significant digits. Most inputs are estimates, so more would be false precision. */
const format = (n, digits = 3) => Number(n.toPrecision(digits)).toLocaleString("en-GB", { maximumFractionDigits: 10 });
const carbon = (kg) => (Math.abs(kg) >= 1000 ? `${(kg / 1000).toLocaleString("en-GB", { minimumSignificantDigits: 3, maximumSignificantDigits: 3 })} tonnes` : Math.abs(kg) >= 1 || kg === 0 ? `${format(kg)} kg` : `${format(kg * 1000)} g`);
const money = (usd) => `$${usd.toLocaleString("en-US", { maximumFractionDigits: usd < 10 ? 2 : 0 })}`;
const percent = (share) => `${Math.round(share * 100)}%`;
const setup = (o) => `${o.n}× ${o.model}`;

let chips = [], grids = [];
let job = {
  model: "H100 SXM5", count: 8, average: 0.3, peak: 0.6, hours: 8760, memoryGb: 160,
  region: "United Kingdom", benchmark: "Llama 2 70B tokens/s (MLPerf Server)", elsewhere: "France", ...defaults(),
};
const DEFAULT_JOB = { ...job };
const FROM_FILE = "From your file";
const intensity = (region) => grids.find((g) => g.region === region)?.g_co2e_per_kwh;

// ---------- form ----------
const unique = (list) => [...new Set(list)];
const options = (values, chosen) => values.map((v) => h("option", { value: v, textContent: v, selected: v === chosen }));

function fillForm() {
  const benchmarks = unique(chips.map((c) => c.benchmark));
  if (!benchmarks.includes(job.benchmark)) job.benchmark = benchmarks[0];
  const models = unique(chips.map((c) => c.model)).sort();
  // Keep the chosen chip and switch benchmark if that chip has no figure on the current one.
  const has = (benchmark) => chips.some((c) => c.model === job.model && c.benchmark === benchmark);
  if (!models.includes(job.model)) job.model = models[0];
  if (!has(job.benchmark)) job.benchmark = benchmarks.find(has);
  field.model.replaceChildren(...options(models, job.model));
  field.benchmark.replaceChildren(...benchmarks.map((b) =>
    h("option", { value: b, textContent: has(b) ? b : `${b} (no figure for ${job.model})`, selected: b === job.benchmark, disabled: !has(b) })));

  if (intensity(job.region) == null) job.region = "World";
  field.region.replaceChildren(...gridOptions(job.region));
  for (const name of ["count", "hours", "memoryGb"]) field[name].value = +Number(job[name]).toFixed(2);
  for (const name of ["average", "peak"]) {
    field[name].value = Math.round(job[name] * 100);
    field[`${name}Out`].textContent = percent(job[name]);
  }
  for (const key of Object.keys(ASSUMPTIONS)) field[key].value = job[key];
}

function gridOptions(chosen) {
  const states = grids.filter((g) => g.region.startsWith("US: "));
  const rest = grids.filter((g) => !g.region.startsWith("US: ")).sort((a, b) => a.region.localeCompare(b.region));
  return [
    ...options(rest.map((g) => g.region), chosen),
    h("optgroup", { label: "US states (direct emissions only)" }, options(states.map((g) => g.region), chosen)),
  ];
}

form.addEventListener("submit", (e) => e.preventDefault());
form.addEventListener("input", (e) => {
  const { name, value } = e.target;
  if (!name) return;
  if (["model", "benchmark", "region"].includes(name)) job[name] = value;
  else if (name === "average" || name === "peak") {
    job[name] = value / 100;
    if (name === "average") job.peak = Math.max(job.peak, job.average);
    else job.average = Math.min(job.average, job.peak);
  } else job[name] = value === "" ? NaN : Number(value);
  // Rewriting a number box while someone types in it would move the cursor, so only refresh for the others.
  if (e.target.type !== "number") fillForm();
  update();
});

// ---------- result ----------
function update() {
  // The job already runs on this setup, so it can't need more memory than the setup has.
  const chip = chips.find((c) => c.model === job.model);
  if (job.count > 0 && chip.memory_gb && job.memoryGb > job.count * chip.memory_gb) {
    job.memoryGb = job.count * chip.memory_gb;
    if (document.activeElement !== field.memoryGb) field.memoryGb.value = job.memoryGb;
  }
  history.replaceState(null, "", shareHash());
  const out = $("result");
  out.setAttribute("aria-busy", "false");
  try {
    const full = { ...job, intensity: intensity(job.region) };
    out.replaceChildren(...render(compare(full, chips), robustness(full, chips)));
  } catch (err) {
    out.replaceChildren(h("p", { className: "problem", textContent: err.message }));
  }
}

function render(r, checks) {
  const { current, best } = r;
  const saved = { kg: current.kg - best.kg, usd: current.electricity - best.electricity, social: current.social - best.social };
  const period = Math.abs(r.job.hours - 8760) < 1 ? "a year" : `over ${format(r.job.hours)} hours`;
  const steady = checks.holds === checks.rows.length;
  const payback = paybackYears(r, best);

  const verdict = r.enough
    ? [h("h2", { textContent: `Your ${setup(current)} is already enough` }),
       h("p", { className: "lead", textContent: `Nothing in the list does this job with less energy. It uses ${carbon(current.kg)} of CO2e and ${money(current.electricity)} of electricity ${period}.` })]
    : [h("h2", { textContent: `${setup(best)} would be enough` }),
       h("p", { className: "lead", textContent: `It does the same work as your ${setup(current)} with ${percent(saved.kg / current.kg || 1 - best.watts / current.watts)} less energy, saving ${carbon(saved.kg)} of CO2e and ${money(saved.usd)} of electricity ${period}.` })];
  if (!r.enough && r.fewer && r.fewer.model !== best.model && r.fewer.kg <= current.kg) {
    verdict.push(h("p", {}, h("strong", { textContent: "Without buying anything: " }),
      `switch off ${current.n - r.fewer.n} of your ${current.n} and save ${carbon(current.kg - r.fewer.kg)} (${percent(1 - r.fewer.watts / current.watts)}).`));
  }
  if (!r.enough && saved.social > 0) {
    verdict.push(h("p", { textContent: `At $${r.job.scc} a tonne, that carbon would do about ${money(saved.social)} of damage that never shows up on a bill.` }));
  }
  if (payback != null) {
    verdict.push(h("p", { textContent: `Making ${setup(best)} emits about ${carbon(best.embodiedKg)}, which the saving repays in ${payback < 1 ? `${format(payback * 12, 2)} months` : `${format(payback, 2)} years`}.` }));
  } else if (!r.enough && best.model !== current.model && best.embodiedKg == null) {
    verdict.push(h("p", { textContent: `Making new chips has a carbon cost too, but there's no published figure for the ${best.model}.` }));
  }

  return [
    h("div", { className: `verdict ${r.enough ? "good" : ""}` },
      h("div", { className: "score" }, h("b", { textContent: current.score.toFixed(2) }), h("span", { textContent: "enoughness of your setup (1 is best)" })),
      h("div", {}, verdict)),
    ranking(r),
    robust(r, checks, steady),
    lever(r),
    green(r),
    h("p", { className: "actions" },
      h("button", { type: "button", textContent: "Copy link to this result", onclick: (e) => copy(location.href, e.target) }),
      h("button", { type: "button", textContent: "Start again", onclick: () => { job = { ...DEFAULT_JOB }; fillForm(); update(); } })),
  ];
}

function ranking(r) {
  const rows = [{ ...r.current, now: true }, ...r.options];
  const widest = Math.max(...rows.map((o) => o.watts));
  const line = (o) => {
    const kind = o.now ? "now" : o.model === r.best.model && !r.enough ? "best" : "";
    const bar = h("i", { className: `bar ${kind}` });
    bar.style.width = `${(o.watts / widest) * 100}%`;
    return h("tr", { className: kind, title: `${setup(o)}: ${format(o.watts)} W on average, ${format(o.kwh)} kWh` },
      h("th", { scope: "row" }, setup(o), o.now && h("small", { textContent: "you, now" }), kind === "best" && h("small", { textContent: "enough" })),
      h("td", { className: "plot" }, bar),
      h("td", { textContent: carbon(o.kg) }), h("td", { textContent: percent(o.load) }), h("td", { textContent: o.score.toFixed(2) }));
  };
  const head = h("thead", {}, h("tr", {}, ["Setup", "", "CO2e", "Load", "Score"].map((t) => h("th", { scope: "col", textContent: t }))));
  const lead = 7;
  const tail = rows.slice(lead);
  return h("section", {},
    h("h3", { textContent: "Every way to do this job" }),
    h("table", { className: "ranking" }, head, h("tbody", {}, rows.slice(0, lead).map(line))),
    tail.length > 0 && h("details", {}, h("summary", { textContent: `${tail.length} more` }), h("table", { className: "ranking" }, h("tbody", {}, tail.map(line)))),
    r.excluded.length > 0 && h("p", { className: "hint", textContent: `Left out, because they'd need more than ${Math.max(8, r.job.count * 2)} chips: ${r.excluded.join(", ")}.` }));
}

function robust(r, checks, steady) {
  const name = r.best.model;
  const range = `${percent(Math.max(0, checks.low))} to ${percent(checks.high)}`;
  const text = r.enough
    ? steady ? "Yes. Your setup stays the best option in every case tried." : `Not always. It holds in ${checks.holds} of ${checks.rows.length} cases, so treat this as a close call.`
    : steady ? `Yes. ${name} stays the best option in every case tried, saving ${range} of the energy.`
      : `Mostly a close call. ${name} wins ${checks.holds} of ${checks.rows.length} cases. Whichever wins, ${name} still saves ${range} of the energy.`;
  return h("section", {},
    h("h3", { textContent: "Does the answer hold up?" }), h("p", { textContent: text }),
    h("details", { open: !steady }, h("summary", { textContent: "What was tried" }),
      h("ul", { className: "checks" }, checks.rows.map((c) =>
        h("li", { className: c.holds ? "" : "flip" }, h("span", { textContent: c.label }), h("b", { textContent: c.holds ? "same answer" : `${setup(c.best)} wins` }))))));
}

function lever(r) {
  const there = intensity(job.elsewhere);
  const pick = h("select", { ariaLabel: "Grid to compare with", onchange: (e) => { job.elsewhere = e.target.value; update(); } }, gridOptions(job.elsewhere));
  const section = h("section", {}, h("h3", { textContent: "Hardware or location?" }), h("label", { className: "inline" }, "Compare with moving to ", pick));
  if (!(r.job.intensity > 0) || there == null) return section;
  const gain = levers(r, there);
  const basis = (region) => grids.find((g) => g.region === region)?.basis;
  const say = (kg) => (kg >= 0 ? `saves ${carbon(kg)}` : `adds ${carbon(-kg)}`);
  section.append(
    h("ul", { className: "checks" },
      h("li", {}, h("span", { textContent: "Change hardware, stay put" }), h("b", { textContent: r.enough ? "nothing to gain" : say(gain.hardware) })),
      h("li", {}, h("span", { textContent: `Keep hardware, run in ${job.elsewhere}` }), h("b", { textContent: say(gain.location) })),
      h("li", {}, h("span", { textContent: "Do both" }), h("b", { textContent: say(gain.both) }))));
  if (basis(job.region) !== basis(job.elsewhere)) {
    section.append(h("p", { className: "problem", textContent: "These two grids are counted differently (whole lifecycle or direct emissions only), so this comparison isn't fair." }));
  }
  return section;
}

function green(r) {
  const chip = chips.find((c) => c.model === job.model && c.benchmark === job.benchmark);
  const theirs = greenAlgorithms(r.job, chip);
  const save = () => download("green-algorithms.csv", toGreenAlgorithms(r.job, chip));
  return h("section", {},
    h("h3", { textContent: "Check it in Green Algorithms" }),
    h("p", { textContent: `The Green Algorithms formula gives ${carbon(theirs.kg)} for your current setup. This tool gives ${carbon(r.current.kg)}, because it also counts the power chips draw while waiting for work.` }),
    h("p", { textContent: `Your setup's footprint is about ${format(r.current.kg / EVERYDAY.carKgPerKm, 2)} km in an average European car, or what ${format(r.current.kg / EVERYDAY.treeYearKg, 2)} trees absorb in a year.` }),
    h("p", { className: "actions" },
      h("button", { type: "button", textContent: "Download for Green Algorithms", onclick: save }),
      h("a", { href: "https://calculator.green-algorithms.org", textContent: "Open their calculator and import it" })));
}

// ---------- files ----------
async function take(files) {
  const notes = [];
  for (const file of files) {
    const say = (ok, text) => notes.push(h("p", { className: ok ? "ok" : "problem" }, h("strong", { textContent: `${file.name}: ` }), text));
    try {
      if (file.size > 50e6) throw new Error("This file is over 50 MB. Log less often, for example with -l 30.");
      const read = readFile(await file.text(), chips, job.idleShare);
      if (read.kind === "chips") {
        chips = merge("chips", chips, read.records);
        // Show the new rows straight away, unless the current benchmark already includes them.
        const first = read.records[0];
        if (!read.records.some((c) => c.benchmark === job.benchmark)) { job.benchmark = first.benchmark; job.model = first.model; }
        const rivals = chips.filter((c) => c.benchmark === first.benchmark).length;
        say(true, `added ${read.records.length} chip row(s).${rivals < 2 ? " It's the only chip on that benchmark, so there's nothing to compare it with yet." : ""}`);
      } else if (read.kind === "grids") {
        grids = merge("grids", grids, read.records);
        job.region = read.records[0].region;
        say(true, `added ${read.records.length} grid(s). Now using ${job.region}.`);
      } else {
        const { intensity: given, region, ...rest } = read.job;
        Object.assign(job, rest);
        job.peak = Math.max(job.peak, job.average);
        if (given) {
          grids = merge("grids", grids, [{ region: FROM_FILE, g_co2e_per_kwh: given, year: null, basis: "lifecycle", source: `${read.from} file: ${file.name}` }]);
          job.region = FROM_FILE;
        } else if (region && intensity(region) != null) job.region = region;
        say(true, `read as ${read.from}. ${read.note}`);
      }
    } catch (err) { say(false, err.message); }
  }
  $("messages").replaceChildren(...notes);
  fillForm(); tables(); update();
}
$("file").addEventListener("change", (e) => { take([...e.target.files]); e.target.value = ""; });
const drop = $("drop");
for (const type of ["dragover", "dragleave", "drop"]) {
  // Listen on the whole page so a near miss doesn't navigate away to the file.
  addEventListener(type, (e) => {
    e.preventDefault();
    drop.classList.toggle("over", type === "dragover");
    if (type === "drop" && e.dataTransfer.files.length) take([...e.dataTransfer.files]);
  });
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Copy failed"; }
  setTimeout(() => { button.textContent = label; }, 1500);
}

// ---------- reference sections ----------
/** Turn "Name https://…; more" into text with working links. Only http(s) links are ever made. */
const source = (text) => (text || "Not given").split(/(https?:\/\/[^\s;,]+)/).map((part) =>
  (/^https?:\/\//.test(part) ? h("a", { href: part, textContent: new URL(part).hostname.replace(/^www\./, ""), rel: "noopener" }) : part));

function tables() {
  const table = (heads, rows) => h("div", { className: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, heads.map((t) => h("th", { scope: "col", textContent: t })))),
    h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c) => h("td", {}, ...[c ?? "–"].flat())))))));
  $("tables").replaceChildren(
    h("details", {}, h("summary", { textContent: `Chips: ${chips.length} rows` }),
      table(["Chip", "Benchmark", "Score", "Max W", "Idle W", "GB", "Source"], chips.map((c) =>
        [c.model, c.benchmark, format(c.perf), format(c.max_w), c.idle_w == null ? "estimated" : format(c.idle_w), c.memory_gb, source(c.source)]))),
    h("details", {}, h("summary", { textContent: `Grids: ${grids.length} rows` }),
      table(["Grid", "g CO2e/kWh", "Year", "Counts", "Source"], grids.map((g) =>
        [g.region, format(g.g_co2e_per_kwh), g.year, g.basis, source(g.source)]))),
    h("details", {}, h("summary", { textContent: `Assumptions: ${Object.keys(ASSUMPTIONS).length}` }),
      table(["Assumption", "Default", "Source"], Object.values(ASSUMPTIONS).map((a) =>
        [a.label, `${a.value} ${a.unit}`, source(`${a.source} ${a.url ?? ""}`)]))));
}

function reference() {
  $("assumptions").replaceChildren(...Object.entries(ASSUMPTIONS).map(([key, a]) =>
    h("label", {}, `${a.label} (${a.unit})`, h("input", { name: key, type: "number", step: "any", min: 0, required: true }))));
  $("smi").textContent = NVIDIA_SMI_COMMAND;
  $("copy").addEventListener("click", (e) => copy(NVIDIA_SMI_COMMAND, e.target));
  $("contracts").replaceChildren(...Object.entries(CONTRACTS).map(([name, c]) => h("details", {},
    h("summary", { textContent: `${c.title} file` }), h("p", { textContent: c.about }),
    h("button", { type: "button", textContent: `Download ${name}.csv template`, onclick: () => download(`${name}.csv`, template(name)) }),
    h("dl", {}, c.columns.map((col) => [
      h("dt", {}, h("code", { textContent: col.name }), col.required ? " required" : ""), h("dd", { textContent: col.about })])))));
}

// ---------- link sharing ----------
const NUMBERS = ["count", "average", "peak", "hours", "memoryGb", ...Object.keys(ASSUMPTIONS)];
function shareHash() {
  const changed = Object.entries(job).filter(([k, v]) => v !== DEFAULT_JOB[k] && v === v);
  return changed.length ? `#job?${new URLSearchParams(changed.map(([k, v]) => [k, typeof v === "number" ? +v.toFixed(4) : v]))}` : location.pathname + location.search;
}
function readHash() {
  if (!location.hash.startsWith("#job?")) return;
  for (const [k, v] of new URLSearchParams(location.hash.slice(5))) {
    if (NUMBERS.includes(k)) { if (v !== "" && Number.isFinite(+v)) job[k] = +v; } else if (k in DEFAULT_JOB) job[k] = v;
  }
}

// ---------- start ----------
async function table(name) {
  const res = await fetch(`data/${name}.csv`);
  if (!res.ok) throw new Error(`data/${name}.csv: ${res.status}`);
  const { records, errors } = validate(name, parseCsv(await res.text()));
  if (errors.length) throw new Error(errors[0]);
  return records;
}
try {
  reference();
  [chips, grids] = await Promise.all([table("chips"), table("grids")]);
  readHash(); fillForm(); tables(); update();
} catch (err) {
  console.error(err);
  $("result").replaceChildren(h("p", { className: "problem", textContent: `The data didn't load (${err.message}). If you opened the file directly, serve the folder instead: python3 -m http.server` }));
}
