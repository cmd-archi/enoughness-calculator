/** Small helpers shared by every view. */

/** Build an element. Text goes in as text, never as HTML, so uploaded files can't inject markup. */
export function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
/** The same for SVG. Colours are set as attributes, so a drawing keeps them when it's saved as a picture. */
export function s(tag, attrs = {}, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

/** Round to a few significant digits. Most inputs are estimates, so more would be false precision. */
export const format = (n, digits = 3) => Number(n.toPrecision(digits)).toLocaleString("en-GB", { maximumFractionDigits: 10 });
export const carbon = (kg) => (Math.abs(kg) >= 1000 ? `${(kg / 1000).toLocaleString("en-GB", { minimumSignificantDigits: 3, maximumSignificantDigits: 3 })} tonnes` : Math.abs(kg) >= 1 || kg === 0 ? `${format(kg)} kg` : `${format(kg * 1000)} g`);
export const money = (usd) => `$${usd.toLocaleString("en-US", { maximumFractionDigits: usd < 10 ? 2 : 0 })}`;
export const percent = (share) => `${Math.round(share * 100)}%`;
export const setup = (o) => `${o.n}× ${o.model}`;
export const unique = (list) => [...new Set(list)];
export const options = (values, chosen) => values.map((v) => h("option", { value: v, textContent: v, selected: v === chosen }));

/** The first of 1, 2 or 5 times a power of ten that is at least n. */
export function niceStep(n) {
  const ten = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 5, 10].map((k) => k * ten).find((step) => step >= n * (1 - 1e-9));
}

export function download(name, content, type = "text/csv") {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Copy failed"; }
  setTimeout(() => { button.textContent = label; }, 1500);
}
