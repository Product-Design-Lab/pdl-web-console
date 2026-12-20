// Builds web-console.html: one file with xterm.js and the app inlined. Needs only node (no npm install).
import { readFileSync, writeFileSync } from "node:fs";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
const js = s => s.replace(/<\/script/gi, "<\\/script");
const app = ["src/recording.js", "src/help.js", "src/links.js", "src/app.js"].map(read).join("\n");
const parts = { "/*XTERM_CSS*/": read("vendor/xterm.css"), "/*STYLE*/": read("src/style.css"),
  "/*XTERM_JS*/": js(read("vendor/xterm.js")), "/*FIT_JS*/": js(read("vendor/addon-fit.js")), "/*APP_JS*/": js(app) };
let html = read("src/index.html");
for (const [key, value] of Object.entries(parts)) {
  if (!html.includes(key)) throw new Error("missing " + key);
  html = html.replace(key, () => value);                 // a function: the text may contain $& and the like
}
writeFileSync(new URL("web-console.html", import.meta.url), html);
console.log("web-console.html", (html.length / 1024).toFixed(0) + " KB");
