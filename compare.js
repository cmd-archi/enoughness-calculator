/** The "Compare chips" view: up to four chips side by side, and which draws least as demand grows. */
import { demandCurve, idleWatts } from "./engine.js";
import { h, s, carbon, copy, format, money, niceStep, percent, unique } from "./ui.js";

const MOST = 4;

/** How to talk about a benchmark. TFLOPS and tokens need different units for energy per piece of work. */
export function units(benchmark) {
  if (/TFLOPS/i.test(benchmark)) return { rate: "TFLOPS", work: "TFLOPS per watt", per: "Energy per operation", unit: "pJ", energy: (watts, rate) => watts / rate };
  const thing = benchmark.match(/([\w-]+)\/s\b/)?.[1] ?? "units";
  return { rate: `${thing}/s`, work: `${thing[0].toUpperCase()}${thing.slice(1)} per joule`, per: `Energy per million ${thing}`, unit: "Wh", energy: (watts, rate) => (watts / rate) * (1e6 / 3600) };
}

/** Say in words which chip draws least, from the demand curve. */
export function inWords(curve, chips, rate) {
  const runs = [];
  for (const { demand, least } of curve) {
    if (runs.at(-1)?.least === least) runs.at(-1).to = demand;
    else runs.push({ least, from: runs.at(-1)?.to ?? 0, to: demand });
  }
  const name = (r) => chips[r.least].model;
  if (runs.length === 1) return `The ${name(runs[0])} draws the least power at every demand shown.`;
  if (runs.length <= 4) return `Least power: ${runs.map((r, i) => (i ? `${name(r)} from ${format(r.from, 2)}` : `${name(r)} up to ${format(r.to, 2)} ${rate}`)).join(", then ")}.`;
  const share = chips.map((c, i) => ({ model: c.model, share: curve.filter((p) => p.least === i).length / curve.length })).filter((c) => c.share > 0).sort((a, b) => b.share - a.share);
  return `Least power: ${share.map((c) => `${c.model} for ${percent(c.share)} of the range`).join(", ")}. It switches back and forth because each extra chip adds its own idle power.`;
}

export function compareView(root, { chips, job, grids, gridOptions, onChange }) {
  let state = null;          // { benchmark, average, region, slots: [model or null ×4] }
  let demand = null;

  const on = (benchmark) => chips().filter((c) => c.benchmark === benchmark).sort((a, b) => b.perf - a.perf);
  const picked = () => state.slots.map((model, slot) => ({ slot, chip: on(state.benchmark).find((c) => c.model === model) })).filter((p) => p.chip);

  /** Start from the job on the first tab: your chip, plus the best performers on the same benchmark. */
  function start(from = {}) {
    const benchmarks = unique(chips().map((c) => c.benchmark));
    const benchmark = benchmarks.includes(from.benchmark) ? from.benchmark : job().benchmark;
    const pool = on(benchmark).map((c) => c.model);
    let models = (from.models ?? []).filter((m) => pool.includes(m));
    if (!models.length) models = unique([job().model, ...pool]).filter((m) => pool.includes(m));
    const average = from.average > 0 && from.average <= 1 ? from.average : job().average;
    state = { benchmark, average, region: grids().some((g) => g.region === from.region) ? from.region : job().region, slots: Array.from({ length: MOST }, (_, i) => models[i] ?? null) };
    demand = null;
  }

  const hash = () => `#compare?${new URLSearchParams({ benchmark: state.benchmark, chips: state.slots.filter(Boolean).join("|"), average: state.average, region: state.region })}`;
  function changed() { render(); onChange(hash()); }

  function controls() {
    const full = state.slots.every(Boolean);
    return h("div", { className: "card controls" },
      h("label", {}, "Compare by", h("select", { onchange: (e) => { start({ ...state, benchmark: e.target.value, models: state.slots.filter(Boolean) }); changed(); } },
        unique(chips().map((c) => c.benchmark)).map((b) => h("option", { value: b, textContent: b, selected: b === state.benchmark })))),
      h("fieldset", {}, h("legend", { textContent: `Chips (up to ${MOST})` }),
        h("div", { className: "pills" }, on(state.benchmark).map((c) => {
          const slot = state.slots.indexOf(c.model), pressed = slot >= 0;
          return h("button", { type: "button", className: `pill ${pressed ? `slot${slot}` : ""}`, ariaPressed: String(pressed), textContent: c.model, disabled: !pressed && full,
            onclick: () => {
              if (pressed) { if (picked().length > 1) state.slots[slot] = null; } else state.slots[state.slots.indexOf(null)] = c.model;
              demand = null; changed();
              [...root.querySelectorAll(".pill")].find((b) => b.textContent === c.model)?.focus();
            } });
        }))));
  }

  function table(list) {
    const u = units(state.benchmark), { hours, idleShare, pue, price } = { ...job(), hours: 8760 };
    const intensity = grids().find((g) => g.region === state.region)?.g_co2e_per_kwh ?? 0;
    const at = (c, load) => { const idle = idleWatts(c, idleShare); return u.energy(idle + (c.max_w - idle) * load, c.perf * load); };
    const idleKwh = (c) => (idleWatts(c, idleShare) * hours * pue) / 1000;
    const loads = unique([1, state.average, 0.1]).sort((a, b) => b - a);
    const rows = [
      ["Score per chip", (c) => c.perf, (v) => `${format(v)} ${u.rate}`],
      ["Most power it can draw", (c) => c.max_w, (v) => `${format(v)} W`],
      ["Power when idle", (c) => idleWatts(c, idleShare), (v, c) => [`${format(v)} W`, h("small", { textContent: c.idle_w == null ? `estimated at ${percent(idleShare)}` : "measured" })]],
      ["Idle with its boost off", (c) => c.low_idle_w, (v) => `${format(v)} W`],
      ["Memory", (c) => c.memory_gb, (v) => `${format(v)} GB`],
      [`${u.work}, flat out`, (c) => c.perf / c.max_w, (v) => format(v), Math.max],
      ...loads.map((load) => [`${u.per}, ${load === 1 ? "flat out" : `${percent(load)} busy`}`, (c) => at(c, load), (v) => `${format(v)} ${u.unit}`, Math.min]),
      ["A year sitting idle", idleKwh, (v) => [`${format(v)} kWh`, h("small", { textContent: `${carbon((v * intensity) / 1000)} CO2e, ${money(v * price)}` })]],
      ["Carbon from making it", (c) => c.embodied_kg, (v) => carbon(v)],
    ];
    return h("div", { className: "scroll wide", tabIndex: 0, role: "region", ariaLabel: "Comparison table" }, h("table", { className: "versus" },
      h("thead", {}, h("tr", {}, h("td"), list.map(({ chip, slot }) => h("th", { scope: "col" }, h("i", { className: `dot slot${slot}` }), chip.model)))),
      h("tbody", {}, rows.map(([label, value, show, pick]) => {
        const values = list.map(({ chip }) => value(chip));
        const best = pick && list.length > 1 ? pick(...values) : null;
        return h("tr", {}, h("th", { scope: "row", textContent: label }), values.map((v, i) =>
          h("td", { className: best != null && v === best ? "win" : "" }, ...(v == null ? ["not published"] : [show(v, list[i].chip)].flat()), best != null && v === best && h("small", { textContent: "best" }))));
      }))));
  }

  function chart(list) {
    const u = units(state.benchmark), idleShare = job().idleShare, only = list.map((p) => p.chip);
    const top = 2.5 * Math.max(...only.map((c) => c.perf));
    const curve = demandCurve(only, top, idleShare, 480);
    // Drawn at the size it's shown, so the text stays readable on a phone.
    const W = Math.max(300, Math.min(1130, (root.clientWidth || 760) - 46)), H = W < 500 ? 280 : 340, L = 52, R = 98, T = 20, B = 58;
    // A small chip needs dozens of copies at high demand. Cap the scale so it can't squash the others.
    const highest = Math.max(...curve.flatMap((p) => p.points.map((q) => q.watts)));
    const limit = Math.min(highest, 2.5 * Math.max(...curve.map((p) => p.points[p.least].watts)));
    const step = niceStep(limit / 5), yMax = Math.ceil(limit / step) * step;
    const x = (d) => L + (d / top) * (W - L - R), y = (w) => H - B - (w / yMax) * (H - B - T);
    const parts = [];
    for (let w = 0; w <= yMax + 1e-9; w += step) parts.push(s("path", { d: `M${L} ${y(w)}H${W - R}`, class: "grid" }), text(L - 8, y(w) + 4, format(w), "end"));
    const xStep = niceStep(top / (W < 500 ? 3 : 6));
    for (let d = 0; d <= top; d += xStep) parts.push(text(x(d), H - B + 36, format(d), "middle"));
    parts.push(text((L + W - R) / 2, H - 4, `Demand, ${u.rate}`, "middle"), text(4, 10, "Watts", "start"));
    // Which chip draws least, as a strip under the plot.
    let from = 0;
    curve.forEach((p, i) => {
      if (curve[i + 1]?.least === p.least) return;
      parts.push(s("rect", { x: x(from), y: H - B + 8, width: Math.max(0.5, x(p.demand) - x(from)), height: 9, class: `fill slot${list[p.least].slot}` }));
      from = p.demand;
    });
    const labels = list.map(({ chip, slot }, i) => {
      const inside = curve.filter((p) => p.points[i].watts <= yMax), last = inside.at(-1);
      const end = inside.length === curve.length;
      const d = curve.map((p) => `${x(p.demand).toFixed(1)} ${Math.max(-40, y(p.points[i].watts)).toFixed(1)}`).join("L");
      parts.push(s("path", { d: `M${d}`, class: `line slot${slot}`, "clip-path": "url(#plot)" }));
      return { chip, slot, x: end ? W - R + 8 : null, y: last ? y(last.points[i].watts) : T };
    });
    // Name each line at its end, nudged apart. Lines that leave the top are named in the readout only.
    const ends = labels.filter((l) => l.x != null).sort((a, b) => a.y - b.y);
    ends.forEach((l, i) => { l.y = Math.max(l.y, (ends[i - 1]?.y ?? -Infinity) + 15); });
    const over = Math.max(0, (ends.at(-1)?.y ?? 0) - (H - B));
    for (const l of ends) parts.push(s("rect", { x: l.x, y: l.y - over - 4, width: 8, height: 8, class: `fill slot${l.slot}` }), text(l.x + 12, l.y - over + 4, l.chip.model, "start"));
    const gone = labels.filter((l) => l.x == null).map((l) => l.chip.model);

    const cursor = s("path", { class: "cursor" });
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": `Watts needed as demand grows. ${inWords(curve, only, u.rate)}` },
      s("clipPath", { id: "plot" }, s("rect", { x: L, y: T, width: W - L - R, height: H - B - T })), parts, cursor);
    const slider = h("input", { type: "range", min: 1, max: curve.length, step: 1, ariaLabel: `Demand in ${u.rate}` });
    const readout = h("ul", { className: "readout" }), heading = h("p", { className: "at" });
    const show = (i) => {
      const p = curve[i - 1];
      demand = p.demand / top;
      slider.value = i;
      slider.setAttribute("aria-valuetext", `${format(p.demand)} ${u.rate}`);
      cursor.setAttribute("d", `M${x(p.demand)} ${T}V${H - B + 18}`);
      heading.replaceChildren("At ", h("b", { textContent: `${format(p.demand)} ${u.rate}` }), " you'd need:");
      readout.replaceChildren(...list.map(({ chip, slot }, k) => ({ chip, slot, k, ...p.points[k] })).sort((a, b) => a.watts - b.watts).map((o) =>
        h("li", {}, h("i", { className: `dot slot${o.slot}` }), h("span", { textContent: `${o.n}× ${o.chip.model}` }), h("b", { textContent: `${format(o.watts)} W` }), h("small", { textContent: `${percent(o.load)} busy` }))));
    };
    slider.addEventListener("input", () => show(+slider.value));
    svg.addEventListener("pointermove", (e) => {
      const box = svg.getBoundingClientRect(), at = (((e.clientX - box.left) / box.width) * W - L) / (W - L - R);
      show(Math.max(1, Math.min(curve.length, Math.round(at * curve.length))));
    });
    show(Math.max(1, Math.round((demand ?? 0.3) * curve.length)));
    return h("section", { className: "card" },
      h("h2", { textContent: "Which one draws least?" }),
      h("p", { textContent: inWords(curve, only, u.rate) }),
      svg, slider,
      h("div", {}, heading, readout),
      h("p", { className: "hint", textContent: `Uses the fewest of each chip that can keep up with a steady demand. Chips only, without cooling. The strip under the plot shows which draws least.${gone.length ? ` ${gone.join(" and ")} ${gone.length > 1 ? "leave" : "leaves"} the top of the chart, so read ${gone.length > 1 ? "them" : "it"} from the list.` : ""}` }));
  }
  const text = (x, y, words, anchor) => { const node = s("text", { x, y, "text-anchor": anchor }); node.textContent = words; return node; };

  function details(list) {
    const out = h("output", { textContent: percent(state.average) });
    const holder = h("div", {}, table(list));
    const redo = () => { out.textContent = percent(state.average); holder.replaceChildren(table(list)); onChange(hash()); };
    return h("section", { className: "card" }, h("h2", { textContent: "Side by side" }),
      h("div", { className: "pair" },
        h("label", {}, "How busy it is ", out, h("input", { type: "range", min: 1, max: 100, value: Math.round(state.average * 100), oninput: (e) => { state.average = e.target.value / 100; redo(); } })),
        h("label", {}, "Electricity grid", h("select", { onchange: (e) => { state.region = e.target.value; redo(); } }, gridOptions(state.region)))),
      holder,
      h("p", { className: "hint", textContent: "Energy figures are for the chip alone. The idle year includes data-centre overhead. MLPerf scores are system results divided by the number of chips, not official per-chip results." }),
      h("p", { className: "actions" }, h("button", { type: "button", textContent: "Copy link to this comparison", onclick: (e) => copy(location.href, e.target) })));
  }

  function render() {
    const list = picked();
    root.replaceChildren(controls(), chart(list), details(list));
  }

  return {
    /** Open the view, from a shared link's settings if there are any. */
    open(params) {
      if (params) start({ benchmark: params.get("benchmark"), models: params.get("chips")?.split("|"), average: +params.get("average"), region: params.get("region") });
      else if (!state) start();
      changed();
    },
    /** The data or the job changed elsewhere, so start again next time. */
    reset() { state = null; },
  };
}
