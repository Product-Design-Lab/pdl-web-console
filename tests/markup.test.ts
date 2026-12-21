/* Checks on the shipped markup and styles that cannot run in a browser here: they read the source files, so a
 * regression in the structure (not the look) fails the build. The behaviour itself was checked in a browser. */
import test from "node:test";
import assert from "node:assert";
import { readFileSync, existsSync, readdirSync } from "node:fs";

const page = readFileSync(new URL("../src/routes/+page.svelte", import.meta.url), "utf8");
const terminal = readFileSync(new URL("../src/lib/components/Terminal.svelte", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/app.css", import.meta.url), "utf8");

test("theme choice is a labelled radio group, not pressed buttons", () => {
  assert.match(page, /<fieldset class="pop choices">\s*<legend class="visually-hidden">Colour theme<\/legend>/);
  assert.match(page, /type="radio" name="theme"/);
  assert.match(page, /checked=\{chosen === c\.id\}/);
  assert.doesNotMatch(page, /aria-pressed/);
});
test("saving is announced politely and the unsaved state is spoken, not drawn", () => {
  assert.match(page, /class="saved-note" role="status" aria-live="polite"/);
  assert.match(page, /\{#if unsaved\}<span class="visually-hidden">\(not saved yet\)<\/span>/);
  assert.doesNotMatch(page, /class="unsaved"/);
  assert.match(page, /unsaved = false; saveOpen = false;/);   // cleared by either export
});
test("menus close on Escape and give focus back to their button", () => {
  assert.match(page, /e\.key !== "Escape"/);
  assert.match(page, /m\.querySelector\("summary"\)\?\.focus\(\)/);
});
test("connection status shows words and a mark, and is announced when it changes", () => {
  assert.match(page, /<span class="mark" aria-hidden="true">\{view\.mark\}<\/span>/);
  assert.match(page, /<span class="status-text">\{view\.label\}<\/span>/);
  assert.match(page, /<span class="visually-hidden" role="status" aria-live="polite">\{view\.label\}<\/span>/);
});
test("terminal: screen reader support on, hidden console unreachable, a way out by keyboard", () => {
  assert.match(terminal, /screenReaderMode: true/);
  assert.match(terminal, /inert=\{inactive\}/);
  assert.match(terminal, /e\.key === "Tab" && e\.shiftKey/);
  assert.match(terminal, /terminalReading\(term\.buffer\.active\.type === "alternate"\)/);
  assert.match(page, /inactive=\{showConnect\}/);
});
test("terminal padding sits on the terminal element so the last row is never cut off", () => {
  assert.match(css, /#term \.xterm \{ padding: 8px 0 0 12px;/);
  assert.doesNotMatch(css, /#term \{[^}]*padding/);
});
test("title bar: 8 px between controls; on a narrow screen words become icons, the row wraps", () => {
  assert.match(css, /\.actions \{[^}]*gap: 8px/);
  const narrow = css.slice(css.lastIndexOf("@media (max-width: 700px) {\n  .bar"));
  assert.match(narrow, /\.bat-word \{ display: none; \}/);
  assert.match(narrow, /\.disc-word \{ position: absolute;/);
  assert.match(narrow, /\.bar \{ flex-wrap: wrap/);
  assert.match(narrow, /\.save \.label, \.status \.status-text \{ position: absolute/);
});
test("Disconnect is a quiet button with an icon and red text, and asks nothing", () => {
  assert.match(page, /class="btn btn--red" type="button" onclick=\{disconnect\}/);   // red text with its icon, no fill: one quiet style in the title bar
  assert.match(css, /\.btn--neutral \{ background: var\(--fill-2\); color: var\(--label\)/);
  assert.match(css, /\.btn--red \{ color: var\(--red-text\)/);
});
test("battery is a plain reading in the title bar (no menu), greyed out when the device does not report it", () => {
  assert.match(page, /class="btn battery" role="img"/);
  assert.doesNotMatch(page, /battery-menu/);
  assert.match(page, /class="btn battery-off"/);
  assert.match(css, /\.battery-off \{[^}]*opacity: \.4;/);
});
test("the footer is one quiet line: copyright, the AGPL-3.0 source link and the version; links open in a new tab", () => {
  const foot = page.match(/<footer class="site-foot">[\s\S]*<\/footer>/)![0];
  assert.match(foot, /© \{new Date\(\)\.getFullYear\(\)\} <a href="https:\/\/www\.productdesignlab\.com\.au\/"/);
  assert.match(foot, /<a href="https:\/\/github\.com\/Product-Design-Lab\/pdl-web-console"[^>]*>AGPL-3\.0 source/);
  assert.match(foot, /v\{__APP_VERSION__\}/);
  assert.equal((foot.match(/target="_blank" rel="noopener noreferrer"/g) ?? []).length, 2);
});
test("the licence is AGPL-3.0 in the package and in the LICENSE file", () => {
  assert.equal(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).license, "AGPL-3.0-only");
  assert.match(readFileSync(new URL("../LICENSE", import.meta.url), "utf8"), /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3/);
});
test("the Save menu shows the size of each file, worked out when it opens", () => {
  assert.match(page, /const saveSizes = \$derived\.by/);
  assert.match(page, /<span class="size">\{saveSizes\[c\.kind\]/);
  assert.match(css, /\.menu \.pop \.btn \.size \{ margin-left: auto;/);
});
test("fonts: Geist for the interface and JetBrains Mono for the terminal, both built in, no ligatures, with their licences", () => {
  assert.match(css, /--font: "Geist", -apple-system/);
  assert.match(css, /--font-console: "JetBrains Mono", "Sarasa Mono SC", "SF Mono", Menlo, Consolas, monospace;/);
  assert.match(css, /font-family: "Geist";[^}]*src: url\("\.\/fonts\/geist-latin-wght\.woff2"\)/);
  assert.match(css, /font-family: "JetBrains Mono";[^}]*src: url\("\.\/fonts\/jetbrains-mono-latin-wght\.woff2"\)/);
  assert.match(css, /#term \.xterm \{[^}]*font-variant-ligatures: none;/);
  for (const f of ["geist-latin-wght.woff2", "jetbrains-mono-latin-wght.woff2", "OFL-Geist.txt", "OFL-JetBrains-Mono.txt"]) assert.ok(existsSync(new URL("../src/fonts/" + f, import.meta.url)), f);
  const term = readFileSync(new URL("../src/lib/components/Terminal.svelte", import.meta.url), "utf8");
  assert.match(term, /fontSize: 14, lineHeight: 1\.35, letterSpacing: 0/);
  assert.match(term, /document\.fonts\.load\(.*\)\.then\(.*fit\(\)/);   // measured again once the font has loaded
});

test("the update card's drop area is also its file button, and the page takes a file dropped anywhere", () => {
  const card = readFileSync(new URL("../src/lib/components/UpdateCard.svelte", import.meta.url), "utf8");
  assert.match(card, /<button class="drop" type="button" data-main onclick=\{\(\) => input\?\.click\(\)\}>/);
  assert.doesNotMatch(card, />Choose file…</);   // one target, not a drop area next to a button
  assert.doesNotMatch(card, /ondrop=/);          // the page handles every drop, so a file is never taken twice
  for (const ev of ["dragover", "dragleave", "drop"]) assert.match(page, new RegExp(`window\\.addEventListener\\("${ev}", \\w+, true\\)`));
  assert.match(page, /dropEffect = takesDroppedFile \? "copy" : "none"/);   // refused, but never opened or downloaded by the browser
});

test("a lost link greys out the terminal (faded, no colour, no cursor) so the old prompt does not look live", () => {
  assert.match(page, /dimmed=\{status === "lost"\}/);
  assert.match(css, /#term\.dimmed \.xterm-screen \{ opacity: \.45; filter: grayscale\(1\); \}/);
  assert.match(css, /#term\.dimmed \.xterm-cursor-layer/);
});

/* Every source file of the page, for checks on how they import each other. */
const sourceFiles = (dir: URL): URL[] => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? sourceFiles(new URL(e.name + "/", dir)) : /\.(ts|svelte|js)$/.test(e.name) ? [new URL(e.name, dir)] : []);
test("no page code imports from static/: the dev server refuses it, though the build allows it", () => {
  for (const f of sourceFiles(new URL("../src/", import.meta.url))) {
    const imports = [...readFileSync(f, "utf8").matchAll(/(?:import|from)\s*\(?\s*["']([^"']+)["']/g)].map(m => m[1]);
    for (const spec of imports) assert.doesNotMatch(spec, /(^|\/)static\//, f.pathname + " imports " + spec);
  }
  assert.match(page, /import pairTemplate from "\.\.\/lib\/pair-linux\.sh\?raw";/);   // the pairing script's one source is src/lib
});
