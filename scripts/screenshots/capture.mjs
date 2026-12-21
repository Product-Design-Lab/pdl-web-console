/* Makes the pictures in docs/images/ for the README: the built page (site/index.html) runs in headless Chrome with a
 * simulated device (demo-device.js), and a script clicks through it.  Run: npm run screenshots  (needs Chrome and Python with Pillow).
 * Set CHROME=/path/to/chrome if Chrome is not at /usr/bin/google-chrome. */
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..", ".."), images = join(root, "docs", "images");
mkdirSync(images, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---- the page, with the simulated device in front of it ---- */
const demo = readFileSync(join(here, "demo-device.js"), "utf8");
const html = readFileSync(join(root, "site", "index.html"), "utf8").replace("<head>", "<head><script>" + demo.replace(/<\/script/g, "<\\/script") + "</script>");
const server = createServer((_, res) => { res.setHeader("content-type", "text/html; charset=utf-8"); res.end(html); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = "http://127.0.0.1:" + server.address().port + "/";

/* ---- headless Chrome, driven over its debugging port ---- */
const port = 9300 + Math.floor(Math.random() * 500), profile = mkdtempSync(join(tmpdir(), "pdl-shots-"));
const chrome = spawn(process.env.CHROME || "/usr/bin/google-chrome", ["--headless=new", "--disable-gpu", "--no-first-run", "--no-sandbox", "--hide-scrollbars",
  "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) {
  try { wsUrl = (await (await fetch("http://127.0.0.1:" + port + "/json")).json()).find(t => t.type === "page")?.webSocketDebuggerUrl; } catch (_) {}
  if (!wsUrl) await sleep(100);
}
if (!wsUrl) throw new Error("Chrome did not start");
const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r));
let id = 0; const waiting = new Map();
ws.addEventListener("message", e => { const m = JSON.parse(e.data);
  if (m.method === "Page.javascriptDialogOpening") cdp("Page.handleJavaScriptDialog", { accept: true });   // "leave this page?" after an unsaved session
  if (m.id && waiting.has(m.id)) { const [ok, bad] = waiting.get(m.id); waiting.delete(m.id); m.error ? bad(new Error(m.error.message)) : ok(m.result); } });
const cdp = (method, params = {}) => new Promise((ok, bad) => { const n = ++id; waiting.set(n, [ok, bad]); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => { if (waiting.delete(n)) bad(new Error("no answer from Chrome to " + method)); }, 15000); });
const js = async expr => { const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "script error"); return r.result.value; };
const until = async (expr, what, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return; await sleep(80); } throw new Error("timed out waiting for " + what); };

await cdp("Page.enable");
await cdp("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36" });   // headless Chrome says "HeadlessChrome", which the page would not recognise
const size = (width, height, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
const shot = async file => { const { data } = await cdp("Page.captureScreenshot", { format: "png" }); const buf = Buffer.from(data, "base64"); if (file) writeFileSync(join(images, file), buf); return buf; };

/* a fresh page: theme and remembered devices set before it starts */
const HISTORY = [{ id: "demo-1", name: "Demo device", at: Date.now() - 3600e3, serial: "D1-0007" }, { id: "demo-3", name: "Demo device", at: Date.now() - 2 * 86400e3, serial: "D1-0012" }, { id: "demo-2", name: "Unit 0042", at: Date.now() - 86400e3 }];   // two of one name, told apart by serial number
async function open({ theme = "light", history = [], w = 1000, h = 620, delay = 400 } = {}) {
  await size(w, h);
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme === "dark" || theme === "aubergine" ? "dark" : "light" }] });
  await cdp("Page.navigate", { url });
  await until("document.readyState === 'complete'", "page");
  await js(`localStorage.clear(); localStorage.setItem("theme", ${JSON.stringify(theme)}); localStorage.setItem("bleHistory", ${JSON.stringify(JSON.stringify(history))}); window.__connectDelay = ${delay}; true`);
  await cdp("Page.navigate", { url }); await sleep(300);
  await js(`window.__connectDelay = ${delay}; true`);
  await until("!!document.querySelector('.connect')", "start screen");
  await sleep(250);
}
const text = (t, tag = "button") => `[...document.querySelectorAll(${JSON.stringify(tag)})].find(b => b.textContent.replace(/\\s+/g, " ").trim().startsWith(${JSON.stringify(t)}))`;
const click = async expr => { if (!(await js(`(() => { const e = ${expr}; if (!e) return false; e.click(); return true; })()`))) throw new Error("not found: " + expr); await sleep(250); };
const connect = async () => { await click(text("Bluetooth")); await until("document.querySelector('.status-menu')", "connected"); await sleep(900); };
const press = async ch => {   // a real key press, so the terminal sees it like a person's typing
  const code = ch === "\r" ? "Enter" : ch, vk = ch === "\r" ? 13 : ch.toUpperCase().charCodeAt(0);
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: code, code: ch === "\r" ? "Enter" : "Key" + ch.toUpperCase(), windowsVirtualKeyCode: vk, text: ch });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: code, code: ch === "\r" ? "Enter" : "Key" + ch.toUpperCase(), windowsVirtualKeyCode: vk });
};
async function type(s) {
  await js("document.querySelector('.xterm-helper-textarea')?.focus(); true");
  for (const ch of s) { await press(ch); await sleep(45); }
  await press("\r"); await sleep(500);
}
const menu = label => `[...document.querySelectorAll("header details > summary")].find(s => (s.getAttribute("aria-label") || s.textContent).includes(${JSON.stringify(label)}))`;

/* ---- pictures ---- */
await open(); await shot("start.png");

await open({ history: HISTORY }); await click(text("Bluetooth")); await shot("bluetooth-list.png");

await open({ delay: 4000 }); await click(text("Bluetooth")); await until("document.body.textContent.includes('Connecting')", "connecting"); await sleep(1500); await shot("connecting.png");

await open(); await connect(); await type("help"); await type("battery"); await shot("connected.png");
await click(menu("Demo device")); await shot("device-info.png"); await click(menu("Demo device"));
await click(menu("Connected")); await shot("status.png"); await click(menu("Connected"));
await click(menu("Save")); await shot("save.png"); await click(menu("Save"));
await click(menu("Colour theme")); await shot("theme-menu.png"); await click(menu("Colour theme"));

/* the four themes side by side */
const themeFiles = [];
for (const theme of ["light", "dark", "aubergine"]) {
  await open({ theme, w: 760, h: 440 }); await connect(); await type("help"); await shot(); const f = join(tmpdir(), "theme-" + theme + ".png"); writeFileSync(f, await shot()); themeFiles.push(f);
}
execFileSync("python3", [join(here, "compose.py"), join(images, "themes.png"), "3", ...themeFiles]);

/* a phone-sized window: the touch keys appear */
await open({ w: 390, h: 760 }); await connect(); await type("version"); await shot("phone.png");

/* firmware update: the card in its main states (a made-up image with a valid header and signature area) */
const image = `(() => { const n = 60000, d = new Uint8Array(n); d.set([0x3d, 0xb8, 0xf3, 0x96]); d[8] = 32; d[20] = 1; d[21] = 3; new DataView(d.buffer).setUint32(12, n - 36, true); d.set([7, 0x69, 4, 0], n - 4); return d; })()`;
await open(); await connect(); await click(text("Update")); await shot("update-choose.png");
await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${image}], "firmware-1.3.0.bin")); const i = document.querySelector(".update-layer input[type=file]"); i.files = dt.files; i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await until("document.querySelector('.update-layer')?.textContent.includes('Install')", "ready"); await sleep(250); await shot("update-ready.png");
await js("window.__smpDelay = 50; true"); await click(text("Install"));
await until("document.querySelector('.update-layer')?.textContent.includes('left')", "sending", 20000); await shot("update-sending.png");
await until("document.querySelector('.update-layer')?.textContent.includes('Now running')", "done", 30000); await sleep(250); await shot("update-done.png");

/* replay of a saved recording */
const cast = ['{"version":2,"width":80,"height":24,"timestamp":1767225600}', ...[[0.3, "demo> "], [0.9, "help"], [1.2, "\r\nCommands:\r\n  help      this list\r\n  version   firmware and build\r\n  battery   charge level\r\n"], [1.4, "demo> "], [2.4, "battery"], [2.7, "\r\nBattery: 87 %\r\ndemo> "]].map(([t, d]) => JSON.stringify([t, "o", d]))].join("\n") + "\n";
await open();
await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(cast)}], "session.cast")); const i = document.querySelector("#replay-file"); i.files = dt.files; i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
await until("!!document.querySelector('.replay, [aria-label*=\"Replay\"]') || document.body.textContent.includes('session.cast')", "replay"); await sleep(4500); await shot("replay.png");

/* the connect flow as a GIF */
const frames = []; const frame = async ms => frames.push([await shot(), ms]);
await open({ history: HISTORY, w: 900, h: 520, delay: 1600 });
await frame(1200);
await click(text("Bluetooth")); await frame(1600);
await click("document.querySelector('.devices .device')"); await sleep(500); await frame(900); await sleep(700); await frame(700);
await until("document.querySelector('.status-menu')", "connected"); await sleep(900); await frame(1200);
for (const cmd of ["help", "battery"]) { await js("document.querySelector('.xterm-helper-textarea')?.focus(); true"); for (const ch of cmd) { await press(ch); await sleep(45); } await frame(500);
  await press("\r"); await sleep(500); await frame(1600); }
await click(menu("Demo device")); await frame(2200);
const dir = mkdtempSync(join(tmpdir(), "pdl-frames-"));
frames.forEach(([buf], i) => writeFileSync(join(dir, String(i).padStart(3, "0") + ".png"), buf));
writeFileSync(join(dir, "delays.json"), JSON.stringify(frames.map(f => f[1])));
execFileSync("python3", [join(here, "make_gif.py"), dir, join(images, "connect.gif")]);
rmSync(dir, { recursive: true, force: true });

ws.close(); chrome.kill(); await new Promise(r => chrome.once("exit", r)); server.close(); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log("pictures written to docs/images/");
