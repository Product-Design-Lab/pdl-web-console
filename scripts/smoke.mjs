// npm run smoke: open the page the way a person does, in headless Chrome, and fail on anything broken.
//   1. a fresh dev server (vite dev), as `npm run dev` serves it
//   2. the built site/, as GitHub publishes it
// Each must draw the connect card; Bluetooth with a simulated device that fails while pairing must show the Bluetooth
// failure card (on Linux: the pairing script and its command), and Escape must go back to the connect card.
// It fails on a server error or warning, an uncaught exception, a console error and a failed request (favicon aside).
// The type check, the tests and the build cannot see these: a page can build and still not start. Needs Chrome
// (CHROME=/path/to/chrome if it is not found).
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const root = new URL("..", import.meta.url).pathname, site = join(root, "site");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];
const fail = (where, what) => problems.push(`[${where}] ${what}`);
const chromePath = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(p => p && existsSync(p));
if (!chromePath) { console.error("smoke: Chrome was not found. Set CHROME=/path/to/chrome. The page was NOT checked."); process.exit(1); }
const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); });

/* ---- 1. a fresh dev server ---- */
const devPort = await freePort();
// --bypass-lock: a dev server someone already runs (npm run dev) may stay; this one is fresh, so nothing it serves is stale
const dev = spawn(join(root, "node_modules", ".bin", "vite"), ["dev", "--port", String(devPort), "--strictPort", "--host", "127.0.0.1", "--bypass-lock"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
let devOut = "";
dev.stdout.on("data", d => (devOut += d)); dev.stderr.on("data", d => (devOut += d));
const devUrl = `http://127.0.0.1:${devPort}/`;

/* ---- 2. the built site, served as files ---- */
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".sh": "text/x-shellscript", ".css": "text/css" };
const siteServer = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/+/, "") || "index.html";
  const file = join(site, path);
  if (!file.startsWith(site) || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader("content-type", types[extname(file)] ?? "application/octet-stream"); res.end(readFileSync(file));
});
await new Promise(r => siteServer.listen(0, "127.0.0.1", r));
const siteUrl = `http://127.0.0.1:${siteServer.address().port}/`;

/* ---- headless Chrome over its debugging port ---- */
const profile = mkdtempSync(join(tmpdir(), "pdl-smoke-")), cdpPort = await freePort();
const chrome = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-sandbox", "--remote-debugging-port=" + cdpPort, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
async function stop(code) {   // never returns: the process ends here
  try { dev.kill(); } catch {} siteServer.close();
  if (chrome.exitCode === null) { const gone = new Promise(r => chrome.once("exit", r)); chrome.kill(); await Promise.race([gone, sleep(3000)]); }
  try { rmSync(profile, { recursive: true, force: true }); } catch {}   // Chrome may still be writing its profile: a leftover temp folder is harmless
  process.exit(code);
}
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find(t => t.type === "page")?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(100); }
if (!wsUrl) { console.error("smoke: Chrome did not start."); await stop(1); }
const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r));
let id = 0, where = "";
const waiting = new Map();
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.exceptionThrown") fail(where, "uncaught: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split("\n")[0]);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") fail(where, "console error: " + m.params.args.map(a => a.value ?? a.description).join(" ").split("\n")[0]);
  if (m.method === "Network.responseReceived" && m.params.response.status >= 400 && !/favicon\.ico$/.test(m.params.response.url)) fail(where, m.params.response.status + " for " + m.params.response.url);
  if (m.method === "Page.javascriptDialogOpening") cdp("Page.handleJavaScriptDialog", { accept: true });
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
});
const cdp = (method, params = {}) => new Promise(r => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async expr => (await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const until = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return true; await sleep(100); } return false; };

/* a Bluetooth device that is found and connects, but fails while notifications are turned on: a device that needs pairing */
const FAKE = `(() => {
  const ch = () => Object.assign(new EventTarget(), { startNotifications: async () => { throw new DOMException("GATT operation failed for unknown reason.", "NetworkError"); }, writeValueWithoutResponse: async () => {}, readValue: async () => new DataView(new ArrayBuffer(0)) });
  const server = { getPrimaryService: async () => ({ getCharacteristic: async () => ch() }) };
  const d = Object.assign(new EventTarget(), { name: "Demo device", id: "demo-1", gatt: { connected: false, connect: async () => server, disconnect() {} }, watchAdvertisements: async () => {} });
  Object.defineProperty(navigator, "bluetooth", { configurable: true, value: { requestDevice: async () => d, getDevices: async () => [] } });
})();`;
await cdp("Runtime.enable"); await cdp("Network.enable"); await cdp("Page.enable");
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
await cdp("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36" });   // headless says HeadlessChrome; Linux shows the pairing script
await cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });

async function check(name, url) {
  where = name;
  await cdp("Page.navigate", { url: "about:blank" }); await cdp("Page.navigate", { url });
  if (!(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device"`, 20000))) { fail(name, "the connect card was not drawn"); return; }
  const clicked = await js(`(() => { const b = [...document.querySelectorAll(".connect button")].find(b => b.textContent.trim() === "Bluetooth"); b?.click(); return !!b; })()`);
  if (!clicked) { fail(name, "no Bluetooth button on the connect card"); return; }
  if (!(await until(`!!document.querySelector(".ble-failure")`))) { fail(name, "a failed pairing did not show the Bluetooth failure card"); return; }
  if (await js(`!!document.querySelector(".connect:not(:has(.ble-failure))")`)) fail(name, "the connect card is still drawn next to the failure card");
  if (await js(`document.querySelector(".ble-failure .command code")?.textContent`) !== "bash ~/Downloads/pair-linux.sh") fail(name, "the pairing script command is missing from the failure card");
  if (!(await js(`[...document.querySelectorAll(".ble-failure button")].some(b => b.textContent.trim() === "Download pairing script")`))) fail(name, "no Download pairing script button");
  if (await js(`document.activeElement?.textContent.trim()`) !== "Try again") fail(name, "focus is not on Try again");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  if (!(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device" && document.activeElement?.textContent.trim() === "Bluetooth"`, 5000))) fail(name, "Escape did not go back to the connect card with focus on Bluetooth");
}

const t = Date.now();
while (Date.now() - t < 30000 && !/ready in/.test(devOut)) await sleep(100);
if (!/ready in/.test(devOut)) fail("dev", "the dev server did not start:\n" + devOut);
else await check("dev", devUrl);

if (!existsSync(join(site, "index.html"))) fail("site", "site/index.html is missing: run npm run build");
else {
  await check("site", siteUrl);
  const published = await fetch(siteUrl + "pair-linux.sh").then(r => (r.ok ? r.text() : null)).catch(() => null);
  if (published !== readFileSync(join(root, "src", "lib", "pair-linux.sh"), "utf8")) fail("site", "site/pair-linux.sh is missing or differs from src/lib/pair-linux.sh");
}
/* what the dev server printed: an error or a warning there is a page that is broken or about to be */
await sleep(500);
for (const line of devOut.split("\n")) if (/error|warn|cannot be imported|failed to resolve|does the file exist/i.test(line)) fail("dev server", line.replace(/\x1b\[[0-9;]*m/g, "").trim());

if (problems.length) { console.error("smoke: the page is broken:\n  " + problems.join("\n  ")); await stop(1); }
console.log("smoke: the dev page and the built page start, and the connect card, the Bluetooth failure card and Back work.");
await stop(0);
