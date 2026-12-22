import { ASSUMPTIONS, EVERYDAY, compare, defaults, greenAlgorithms, idleFix, levers, paybackYears, robustness } from "./engine.js";
import { CONTRACTS, NVIDIA_SMI_COMMAND, merge, parseCsv, readFile, template, toGreenAlgorithms, validate } from "./data.js";
import { h, carbon, copy, download, format, money, options, percent, setup, unique } from "./ui.js";
import { savePicture, trees } from "./tree.js";
import { compareView } from "./compare.js";

const $ = (id) => document.getElementById(id);
const form = $("form"), field = form.elements;

let chips = [], grids = [];
let job = {
  model: "H100 SXM5", count: 8, average: 0.3, peak: 0.6, hours: 8760, memoryGb: 160,
  region: "United Kingdom", benchmark: "Llama 2 70B tokens/s (MLPerf Server)", elsewhere: "France", ...defaults(),
};
const DEFAULT_JOB = { ...job };
let view = "job";
let shown = null;        // the ranking row drawn as the second tree, if someone picked one
let drawn = "";          // what the trees last showed, so they only grow again when that changes
const FROM_FILE = "From your file";
const intensity = (region) => grids.find((g) => g.region === region)?.g_co2e_per_kwh;

// ---------- form ----------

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
  shown = null;
  versus.reset();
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
  if (view === "job") history.replaceState(null, "", shareHash());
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
  const chip = chips.find((c) => c.model === job.model && c.benchmark === job.benchmark);
  const saved = { kg: current.kg - best.kg, usd: current.electricity - best.electricity, social: current.social - best.social };
  const period = Math.abs(r.job.hours - 8760) < 1 ? "a year" : `over ${format(r.job.hours)} hours`;
  const steady = checks.holds === checks.rows.length;
  const payback = paybackYears(r, best);

  const verdict = r.enough
    ? [h("h2", { textContent: `Your ${setup(current)} is already enough` }),
       h("p", { className: "lead", textContent: `Nothing in the list does this job with less energy. It uses ${carbon(current.kg)} of CO2e and ${money(current.electricity)} of electricity ${period}.` })]
    : [h("h2", { textContent: `${setup(best)} would be enough` }),
       h("p", { className: "lead", textContent: `It does the same work as your ${setup(current)} with ${percent(saved.kg / current.kg || 1 - best.watts / current.watts)} less energy, saving ${carbon(saved.kg)} of CO2e and ${money(saved.usd)} of electricity ${period}.` })];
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
    picture(r, period),
    free(r, chip, period),
    ranking(r),
    robust(r, checks, steady),
    lever(r),
    green(r, chip),
    h("p", { className: "actions" },
      h("button", { type: "button", textContent: "Copy link to this result", onclick: (e) => copy(location.href, e.target) }),
      h("button", { type: "button", textContent: "Start again", onclick: () => { job = { ...DEFAULT_JOB }; shown = null; versus.reset(); fillForm(); update(); } })),
  ];
}

/** The two trees. The second is the best setup, or whichever row was picked in the ranking. */
function picture(r, period) {
  const other = r.options.find((o) => o.model === shown) ?? (r.enough ? null : r.best);
  const setups = other ? [r.current, other] : [r.current];
  const labels = ["You now", other === r.best ? "Enough" : "Instead"];
  const key = setups.map(setup).join();
  const figure = trees(setups, labels, period, key !== drawn);
  if (!figure) return null;
  drawn = key;
  const headline = other === r.best ? `${setup(other)} would be enough` : other ? `${setup(r.current)} or ${setup(other)}?` : `${setup(r.current)} is already enough`;
  figure.append(h("button", { type: "button", textContent: "Save as picture", onclick: async (e) => {
    try { download("enough.png", await savePicture(setups, labels, period, headline)); } catch (err) { console.error(err); e.target.textContent = "Couldn't save"; }
  } }));
  return figure;
}

/** Savings that need no purchase. */
function free(r, chip, period) {
  const { current, fewer } = r, items = [];
  if (fewer && fewer.watts < current.watts) {
    items.push(h("li", {}, h("b", { textContent: `Switch off ${current.n - fewer.n} of your ${current.n} chips.` }),
      ` ${setup(fewer)} still cover your busiest load. Saves ${percent(1 - fewer.watts / current.watts)} of the energy, or ${carbon(current.kg - fewer.kg)} of CO2e ${period}.`));
  }
  const fix = idleFix(r, chip);
  if (fix && fix.share >= 0.01) {
    items.push(h("li", {}, h("b", { textContent: "Turn off the driver's idle boost." }), " Set ", h("code", { textContent: "CUDA_DISABLE_PERF_BOOST=1" }),
      ` before your software starts (NVIDIA driver 580.105.08 or later). Saves about ${percent(fix.share)} of the energy, or ${carbon(fix.kg)} of CO2e ${period}. `,
      "In ", h("a", { href: "https://arxiv.org/abs/2605.23918", textContent: "tests on single GPUs" }), " steady speed didn't change, but the first request after a pause was about 0.2 seconds slower."));
  }
  if (!items.length) return null;
  return h("section", {}, h("h3", { textContent: "Free to try first" }), h("ul", { className: "free" }, items),
    items.length > 1 && h("p", { className: "hint", textContent: "These overlap, so doing both saves less than the two added together." }));
}

function ranking(r) {
  const rows = [{ ...r.current, now: true }, ...r.options];
  const widest = Math.max(...rows.map((o) => o.watts));
  const line = (o) => {
    const kind = o.now ? "now" : o.model === r.best.model && !r.enough ? "best" : "";
    const bar = h("i", { className: `bar ${kind}` });
    bar.style.width = `${(o.watts / widest) * 100}%`;
    return h("tr", { className: kind, title: `${setup(o)}: ${format(o.watts)} W on average, ${format(o.kwh)} kWh` },
      h("th", { scope: "row" }, o.now ? setup(o) : h("button", { type: "button", className: "pick", textContent: setup(o), title: "Draw this one",
        onclick: () => {
          shown = o.model; update();
          const figure = document.querySelector(".trees");
          figure?.scrollIntoView({ block: "nearest" });
          [...document.querySelectorAll(".pick")].find((b) => b.textContent === setup(o))?.focus({ preventScroll: true });
        } }), o.now && h("small", { textContent: "you, now" }), kind === "best" && h("small", { textContent: "enough" })),
      h("td", { className: "plot" }, bar),
      h("td", { textContent: carbon(o.kg) }), h("td", { textContent: percent(o.load) }), h("td", { textContent: o.score.toFixed(2) }));
  };
  const head = h("thead", {}, h("tr", {}, ["Setup", "", "CO2e", "Load", "Score"].map((t) => h("th", { scope: "col", textContent: t }))));
  const lead = 7;
  const tail = rows.slice(lead);
  return h("section", {},
    h("h3", { textContent: "Every way to do this job" }),
    h("p", { className: "hint", textContent: "Pick a setup to draw it above." }),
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

function green(r, chip) {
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
  shown = null;
  fillForm(); tables(); versus.reset(); update();
  if (view === "compare") versus.open();
  else if (view !== "job") location.hash = "#job";
  $("messages").scrollIntoView({ block: "nearest" });
}
$("pick").addEventListener("click", () => $("file").click());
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
      table(["Chip", "Benchmark", "Score", "Max W", "Idle W", "Boost off W", "GB", "Source"], chips.map((c) =>
        [c.model, c.benchmark, format(c.perf), format(c.max_w), c.idle_w == null ? "estimated" : format(c.idle_w), c.low_idle_w == null ? null : format(c.low_idle_w), c.memory_gb, source(c.source)]))),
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
  job = { ...DEFAULT_JOB };
  for (const [k, v] of new URLSearchParams(location.hash.slice(5))) {
    if (NUMBERS.includes(k)) { if (v !== "" && Number.isFinite(+v)) job[k] = +v; } else if (k in DEFAULT_JOB) job[k] = v;
  }
}

// ---------- views ----------
const versus = compareView($("versus"), {
  chips: () => chips, grids: () => grids, job: () => job, gridOptions,
  onChange: (hash) => { if (view === "compare") history.replaceState(null, "", hash); },
});
function route() {
  const [name, query] = location.hash.slice(1).split("?");
  view = ["compare", "own", "data"].includes(name) ? name : "job";
  for (const el of document.querySelectorAll("[data-in]")) el.hidden = el.dataset.in !== view;
  for (const a of document.querySelectorAll("[data-view]")) {
    if (a.dataset.view === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  if (view === "compare") versus.open(query && new URLSearchParams(query));
  if (view === "job") { readHash(); fillForm(); update(); }
}
addEventListener("hashchange", () => { $("messages").replaceChildren(...(view === "own" ? $("messages").childNodes : [])); shown = null; route(); scrollTo(0, 0); });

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
  tables(); route();
} catch (err) {
  console.error(err);
  $("result").replaceChildren(h("p", { className: "problem", textContent: `The data didn't load (${err.message}). If you opened the file directly, serve the folder instead: python3 -m http.server` }));
}
