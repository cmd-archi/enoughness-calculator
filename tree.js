/**
 * The result, drawn as two trees on a circuit board.
 *
 * Both crowns are the same because both setups do the same work. The roots show the energy each one needs
 * for it: every pad is the same number of kWh. Round pads are energy spent working, square ones are energy
 * drawn while waiting for work, and faint rings are energy the second setup doesn't need.
 */
import { h, s, format, niceStep, percent, setup } from "./ui.js";

const WIDTH = 720, GROUND = 200;
const REACH = 6;             // traces on each side of the trunk
const SPREAD = 24;           // distance between branches, and between roots
const MAX_PADS = 60;
const BOARD = "#0d2b1f", SOIL = "#17170f", COPPER = "#c98b4e", LEAVES = ["#5fae5b", "#86c96a", "#b4dc7c"];
export const WORKING = "#8fdca0", WAITING = "#f5b13d", SAVED = "#7f8f7c";

/** Pads for each setup, on one scale. Exported so the tests can check the picture against the numbers. */
export function pads(setups) {
  const most = Math.max(...setups.map((o) => o.kwh));
  if (!(most > 0)) return null;
  const unit = niceStep(most / MAX_PADS);
  return { unit, counts: setups.map((o) => {
    const total = Math.max(1, Math.round(o.kwh / unit));
    return { total, waiting: Math.min(total, Math.round(o.waitingKwh / unit)) };
  }) };
}

/** Where the pads go: middle first, then outwards and down. A smaller tree always fits inside a bigger one. */
const SPOTS = (() => {
  const spots = [];
  for (let k = -REACH; k <= REACH; k++) for (let row = 0; row < 12; row++) spots.push({ k, row, depth: row + 0.55 * Math.abs(k) + (k > 0 ? 0.01 : 0) });
  return spots.sort((a, b) => a.depth - b.depth);
})();
const padAt = ({ k, row }) => [k * SPREAD, 268 + row * 17];

/** A trace from the trunk to column k: along, with the corners cut at 45° as on a real board. */
function trace(k, from, level, to) {
  const start = k * 5, end = k * SPREAD, side = Math.sign(k), down = Math.sign(to - from), cut = Math.min(8, Math.abs(end - start) / 2);
  if (!k) return `M0 ${from}V${to}`;
  return `M${start} ${from}V${level - down * cut}L${start + side * cut} ${level}H${end - side * cut}L${end} ${level + down * cut}V${to}`;
}

function leaf(x, y, angle, i) {
  return s("path", { d: "M0 0C3 -5 9 -6 14 0C9 5 3 4 0 0ZM0 0L10 0", transform: `translate(${x} ${y}) rotate(${angle})`,
    fill: LEAVES[(i * 7) % 3], stroke: BOARD, "stroke-width": 0.8, class: "leaf" });
}

function crown() {
  const parts = [];
  for (let k = -REACH; k <= REACH; k++) {
    const far = Math.abs(k), level = 160 - (REACH - far) * 13, tip = 24 + 82 * (far / REACH) ** 2;
    parts.push(s("path", { d: trace(k, GROUND - 20, level, tip), pathLength: 100, class: "trace", fill: "none", stroke: COPPER, "stroke-width": 2 }));
    let i = far;
    for (let y = level - 14; y > tip + 4; y -= 11, i++) parts.push(leaf(k * SPREAD, y, i % 2 ? -35 : -145, i));
    parts.push(leaf(k * SPREAD, tip + 2, -90, i));
  }
  return parts;
}

/** The chips, filled to how busy they are. Above 20, each square stands for several. */
function hardware(o) {
  const each = Math.ceil(o.n / 20), n = Math.ceil(o.n / each), step = Math.min(42, 300 / n), size = step - Math.max(3, step * 0.24);
  const width = Math.max(70, n * step), parts = [];
  for (const y of [GROUND - 20, GROUND + 20]) parts.push(s("path", { d: `M${-width / 2} ${y}H${width / 2}`, stroke: COPPER, "stroke-width": 3, "stroke-linecap": "round" }));
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * step, fill = (size - 4) * o.load;
    parts.push(
      s("path", { d: `M${x} ${GROUND - 20}V${GROUND + 20}`, stroke: COPPER, "stroke-width": 2 }),
      s("rect", { x: x - size / 2, y: GROUND - size / 2, width: size, height: size, rx: 2, fill: "#0a1511", stroke: "#d9c39a", "stroke-width": 1.2 }),
      s("rect", { x: x - size / 2 + 2, y: GROUND + size / 2 - 2 - fill, width: size - 4, height: fill, fill: WORKING }));
  }
  return parts;
}

function roots(count, ghosts) {
  const deepest = new Map(), parts = [], dots = [];
  SPOTS.slice(0, Math.max(count.total, ghosts)).forEach((spot, i) => {
    const [x, y] = padAt(spot), saved = i >= count.total;
    const at = deepest.get(spot.k) ?? {};
    at[saved ? "saved" : "used"] = y;
    deepest.set(spot.k, at);
    const waiting = !saved && i >= count.total - count.waiting;
    const pad = saved ? s("circle", { cx: x, cy: y, r: 4, fill: SOIL, stroke: SAVED, "stroke-width": 1.2, "stroke-dasharray": "2 2" })
      : waiting ? s("rect", { x: x - 4.6, y: y - 4.6, width: 9.2, height: 9.2, fill: WAITING })
        : s("circle", { cx: x, cy: y, r: 5.4, fill: WORKING });
    if (!saved && !waiting) dots.push(s("circle", { cx: x, cy: y, r: 1.8, fill: SOIL, class: "pad" }));
    pad.setAttribute("class", "pad");
    pad.style.animationDelay = `${0.5 + spot.depth * 0.09}s`;
    dots.splice(waiting || saved ? dots.length : dots.length - 1, 0, pad);
  });
  for (const [k, { used, saved }] of deepest) {
    const level = 226 + (REACH - Math.abs(k)) * 4;
    if (used) {
      const d = trace(k, GROUND + 20, level, used);
      parts.push(s("path", { d, pathLength: 100, class: "trace", fill: "none", stroke: COPPER, "stroke-width": 2 }));
      const pulse = s("path", { d, pathLength: 100, class: "pulse", fill: "none", stroke: "#ffe9b8", "stroke-width": 2.4, "stroke-linecap": "round", "stroke-opacity": 0 });
      pulse.style.animationDelay = `${1.6 + ((k + REACH) * 5 % 13) * 0.25}s`;
      parts.push(pulse);
    }
    if (saved) parts.unshift(s("path", { d: used ? `M${k * SPREAD} ${used}V${saved}` : trace(k, GROUND + 20, level, saved), fill: "none", stroke: SAVED, "stroke-width": 1, "stroke-dasharray": "2 4" }));
  }
  return [...parts, ...dots];
}

/** How tall the picture is: down to the deepest pad, plus a margin. */
const depth = (plan) => Math.max(...SPOTS.slice(0, Math.max(...plan.counts.map((c) => c.total))).map((p) => padAt(p)[1])) + 26;

function draw(setups, plan) {
  const most = Math.max(...plan.counts.map((c) => c.total));
  const HEIGHT = depth(plan);
  const strata = [250, 300, 350].map((y, i) => s("path", { d: `M0 ${y}C160 ${y - 14} 260 ${y + 12} 400 ${y}S620 ${y - 10} 720 ${y + 4}`, fill: "none", stroke: ["#2b2a1a", "#26261a", "#222217"][i], "stroke-width": 1.5 }));
  return s("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, xmlns: "http://www.w3.org/2000/svg", "aria-hidden": "true" },
    s("rect", { width: WIDTH, height: HEIGHT, fill: BOARD }),
    s("rect", { y: GROUND, width: WIDTH, height: HEIGHT - GROUND, fill: SOIL }),
    strata,
    s("path", { d: `M0 ${GROUND}H${WIDTH}`, stroke: "#4e7a45", "stroke-width": 3 }),
    setups.map((o, i) => s("g", { transform: `translate(${setups.length === 1 ? 360 : 180 + i * 360} 0)` },
      crown(), roots(plan.counts[i], i === 1 ? most : 0), hardware(o))));
}

/** The whole figure: picture, labels, key and text alternative. `grow` plays the growing animation. */
export function trees(setups, labels, period, grow) {
  const plan = pads(setups);
  if (!plan) return null;
  const picture = draw(setups, plan);
  const energy = (o) => `${format(o.kwh)} kWh ${period}`;
  const [now, next] = setups;
  const summary = next
    ? `Both setups do the same work. ${setup(now)} uses ${energy(now)}. ${setup(next)} uses ${energy(next)}.`
    : `${setup(now)} uses ${energy(now)}. ${percent(now.waitingKwh / now.kwh)} of it is drawn while waiting for work.`;
  const mark = (shape, text) => h("li", {}, s("svg", { viewBox: "0 0 14 14", width: 14, height: 14, "aria-hidden": "true" }, shape), text);
  const key = h("ul", { className: "key" },
    mark(s("circle", { cx: 7, cy: 7, r: 5.5, fill: WORKING }), `${format(plan.unit)} kWh working`),
    mark(s("rect", { x: 2, y: 2, width: 10, height: 10, fill: WAITING }), `${format(plan.unit)} kWh waiting for work`),
    next && plan.counts[1].total < plan.counts[0].total && mark(s("circle", { cx: 7, cy: 7, r: 5, fill: "none", stroke: SAVED, "stroke-width": 1.4, "stroke-dasharray": "2 2" }), "no longer needed"));
  return h("figure", { className: `trees ${grow ? "grow" : ""}` },
    h("div", { className: `labels ${next ? "" : "one"}` }, setups.map((o, i) => h("div", {},
      h("span", { textContent: labels[i] }), h("b", { textContent: setup(o) }), h("span", { textContent: `${energy(o)}, ${percent(o.load)} busy` })))),
    h("div", { role: "img", ariaLabel: summary }, picture),
    h("figcaption", {}, h("p", { textContent: next ? "Same crown, because it's the same work. The roots are the energy it takes." : "The roots are the energy this work takes." }), key));
}

/** Save the figure as a PNG, with its labels drawn in. */
export async function savePicture(setups, labels, period, headline) {
  const plan = pads(setups), HEIGHT = depth(plan), top = 120, foot = 50, scale = 2;
  const words = (x, y, size, text, more = {}) => {
    const node = s("text", { x, y, "font-size": size, "font-family": "system-ui, sans-serif", fill: "#e9f2e4", "text-anchor": "middle", ...more });
    node.textContent = text;
    return node;
  };
  const picture = draw(setups, plan);
  picture.setAttribute("viewBox", `0 ${-top} ${WIDTH} ${HEIGHT + top + foot}`);
  picture.setAttribute("width", WIDTH * scale);
  picture.setAttribute("height", (HEIGHT + top + foot) * scale);
  picture.prepend(s("rect", { y: -top, width: WIDTH, height: HEIGHT + top + foot, fill: BOARD }));
  picture.append(words(360, -84, 24, headline, { "font-weight": 700 }),
    ...setups.flatMap((o, i) => {
      const x = setups.length === 1 ? 360 : 180 + i * 360;
      return [words(x, -42, 17, `${labels[i]}: ${setup(o)}`, { "font-weight": 600 }), words(x, -20, 14, `${format(o.kwh)} kWh ${period}`)];
    }),
    words(360, HEIGHT + 22, 13, `Each pad is ${format(plan.unit)} kWh. Round: working. Square: waiting for work.`),
    words(360, HEIGHT + 40, 12, "cmd-archi.github.io/enoughness-calculator", { "fill-opacity": 0.75 }));
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(picture))}`;
  await image.decode();
  const canvas = h("canvas", { width: WIDTH * scale, height: (HEIGHT + top + foot) * scale });
  canvas.getContext("2d").drawImage(image, 0, 0);
  return new Promise((done) => canvas.toBlob(done, "image/png"));
}
