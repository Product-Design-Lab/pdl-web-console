/* Every text colour on every surface it sits on, in every theme, reaches WCAG AA: 4.5:1 for text, 3:1 for status symbols. */
import test from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/app.css", import.meta.url), "utf8");
const block = (sel: string) => { const i = css.indexOf(sel), j = css.indexOf("}", i); return Object.fromEntries([...css.slice(i, j).matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()])); };
const base = block(":root {");
const themes: Record<string, Record<string, string>> = { light: { ...base }, dark: { ...base, ...block(':root[data-theme="dark"]') }, aubergine: { ...base, ...block(':root[data-theme="aubergine"]') } };
for (const t of Object.values(themes)) for (const [k, v] of Object.entries(t)) { const m = /^var\(--([\w-]+)\)$/.exec(v); if (m) t[k] = t[m[1]]; }
type C = [number, number, number, number];
const rgba = (v: string): C => v.startsWith("#") ? [0, 2, 4].map(i => parseInt(v.slice(1 + i, 3 + i), 16)).concat(1) as C : (n => [n[0], n[1], n[2], n[3] ?? 1])(v.match(/[\d.]+/g)!.map(Number)) as C;
const over = (a: C, b: C): C => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1) as C;
const lum = (c: C) => [0, 1, 2].map(i => { const x = c[i] / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }).reduce((s, x, i) => s + x * [.2126, .7152, .0722][i], 0);
const ratio = (a: C, b: C) => { const [h, l] = [lum(a), lum(b)].sort((x, y) => y - x); return (h + .05) / (l + .05); };
const surfaces: Record<string, string[]> = { "title bar": ["bar-bg"], "card or menu": ["bg-2"], terminal: ["term-bg"], "page": ["bg"], "tint on the bar": ["fill-2", "bar-bg"], "tint on a card": ["fill-2", "bg-2"] };
const surface = (t: Record<string, string>, stack: string[]) => stack.slice(0, -1).reduceRight((c, n) => over(rgba(t[n]), c), rgba(t[stack.at(-1)!]));

for (const [name, t] of Object.entries(themes)) test(`${name}: text and symbols are readable on every surface`, () => {
  const low: string[] = [];
  const check = (fg: string, bg: C, where: string, need: number) => { const r = ratio(over(rgba(t[fg] ?? fg), bg), bg); if (r < need) low.push(`${fg} on ${where}: ${r.toFixed(2)}`); };
  for (const [where, stack] of Object.entries(surfaces)) {
    for (const fg of ["label", "label-2", "accent-text", "red-text"]) check(fg, surface(t, stack), where, 4.5);
    if (where !== "terminal" && where !== "page") for (const sym of ["ok", "orange"]) check(sym, surface(t, stack), where, 3);
  }
  check("banner-text", rgba(t["banner-bg"]), "the banner", 4.5);
  check("#ffffff", rgba(t["accent-fill"]), "a prominent button", 4.5);
  assert.deepEqual(low, []);
});
