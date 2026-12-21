// Helpers for the committed static site in site/ (no dependencies).
//   node scripts/site.mjs stamp    after a build: record a fingerprint of the sources the site was built from
//   node scripts/site.mjs verify   check the site is complete and matches the current sources
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const site = join(root, "site");
const INPUTS = ["src", "static", "package.json", "package-lock.json", "vite.config.ts", "tsconfig.json"];

function files(path) {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).sort().flatMap(n => files(join(path, n)));
}
function fingerprint() {
  const h = createHash("sha256");
  for (const p of INPUTS.flatMap(i => files(join(root, i)))) h.update(relative(root, p) + "\0").update(readFileSync(p)).update("\0");
  return h.digest("hex");
}
const stampFile = join(site, ".build-info.json");
/* the Linux pairing script: its source is in src/lib (the page builds it in for the download button; Vite will not let
   page code import from static/), and it is also published on its own next to the page */
const pairSource = join(root, "src", "lib", "pair-linux.sh"), pairPublished = join(site, "pair-linux.sh");

function fail(msg) { console.error("site check failed: " + msg); process.exit(1); }

const [cmd] = process.argv.slice(2);
if (cmd === "stamp") {
  // SvelteKit's built-in error page is a string inside the script and contains a literal </body>. Tools that inject
  // into the first </body> (VS Code Live Server) would then break the page. Escape every one but the real closing tag.
  const html0 = readFileSync(join(site, "index.html"), "utf8");
  const last = html0.lastIndexOf("</body>");
  writeFileSync(join(site, "index.html"), html0.slice(0, last).replaceAll("</body>", "<\\/body>") + html0.slice(last));
  writeFileSync(pairPublished, readFileSync(pairSource)); chmodSync(pairPublished, 0o755);
  writeFileSync(stampFile, JSON.stringify({ sources: fingerprint() }, null, 2) + "\n");
  console.log("site/ stamped");
} else if (cmd === "verify") {
  const index = join(site, "index.html");
  if (!existsSync(index)) fail("site/index.html is missing: run npm run build");
  if (!existsSync(join(site, ".nojekyll"))) fail("site/.nojekyll is missing");
  const html = readFileSync(index, "utf8");
  if ((html.match(/<\/body>/g) ?? []).length !== 1) fail("index.html has more than one </body>: a tool that injects into it (Live Server) would break the page. Run npm run build");
  if ((html.match(/data:font\/woff2;base64/g) ?? []).length < 2) fail("the two fonts are not built into index.html (the page must stay one file). Run npm run build");
  if (!/<script[\s>]/.test(html)) fail("index.html has no script");
  if (/(?:src|href)="\/(?!\/)/.test(html)) fail("index.html has a root-relative link, which breaks under a GitHub Pages base path");
  if (/(?:src|href)="https?:\/\/(?:localhost|127\.0\.0\.1)/.test(html)) fail("index.html points at a local server");
  if (!existsSync(pairPublished) || !readFileSync(pairPublished).equals(readFileSync(pairSource))) fail("site/pair-linux.sh is missing or differs from src/lib/pair-linux.sh. Run npm run build");
  if (!existsSync(stampFile)) fail("site/.build-info.json is missing: run npm run build");
  if (JSON.parse(readFileSync(stampFile, "utf8")).sources !== fingerprint()) fail("site/ is out of date: the sources changed after the last build. Run npm run build");
  console.log("site/ is complete and matches the sources (" + (html.length / 1024).toFixed(0) + " KB)");
} else {
  fail("usage: site.mjs stamp|verify");
}
