// npm run e2e: the connection flows of the built page (site/), in headless Chrome, with a simulated Bluetooth device
// (scripts/screenshots/demo-device.js) that each scenario makes behave differently: connects at once, needs pairing,
// refuses the link, never answers while pairing, has no console, or the person cancels Chrome's list. It checks what
// the page shows, where focus goes, that the pairing script and its command are offered on Linux only and only when they
// help, that the page never tries again on its own, and that the downloaded script is the one in src/lib.
// It fails on an uncaught exception or a console error too. Needs Chrome (CHROME=/path/to/chrome) and a built site/.
// Real hardware is not here: see scripts/hardware-test.mjs.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const root = new URL("..", import.meta.url).pathname, site = join(root, "site");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chromePath = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(p => p && existsSync(p));
if (!chromePath) { console.error("e2e: Chrome was not found. Set CHROME=/path/to/chrome. Nothing was checked."); process.exit(1); }
if (!existsSync(join(site, "index.html"))) { console.error("e2e: site/index.html is missing: run npm run build first."); process.exit(1); }
const only = process.argv.slice(2);   // npm run e2e -- pairing   runs the scenarios whose name has that word

/* ---- the built site, served as files ---- */
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".sh": "text/x-shellscript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/+/, "") || "index.html";
  const file = join(site, path);
  if (!file.startsWith(site) || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader("content-type", types[extname(file)] ?? "application/octet-stream"); res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

/* ---- headless Chrome over its debugging port ---- */
const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); });
const profile = mkdtempSync(join(tmpdir(), "pdl-e2e-")), downloads = mkdtempSync(join(tmpdir(), "pdl-e2e-dl-")), cdpPort = await freePort();
const chrome = spawn(chromePath, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-sandbox", "--remote-debugging-port=" + cdpPort, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
async function stop(code) {
  server.close();
  if (chrome.exitCode === null) { const gone = new Promise(r => chrome.once("exit", r)); chrome.kill(); await Promise.race([gone, sleep(3000)]); }
  for (const d of [profile, downloads]) try { rmSync(d, { recursive: true, force: true }); } catch {}
  process.exit(code);
}
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find(t => t.type === "page")?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(100); }
if (!wsUrl) { console.error("e2e: Chrome did not start."); await stop(1); }
const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r));
let id = 0, pageErrors = [];
const waiting = new Map();
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.exceptionThrown") pageErrors.push("uncaught: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split("\n")[0]);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") pageErrors.push("console error: " + m.params.args.map(a => a.value ?? a.description).join(" ").split("\n")[0]);
  if (m.method === "Page.javascriptDialogOpening") cdp("Page.handleJavaScriptDialog", { accept: true });
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
});
const cdp = (method, params = {}) => new Promise(r => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async expr => { const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
const until = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return true; await sleep(80); } return false; };
await cdp("Runtime.enable"); await cdp("Page.enable");
await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
await cdp("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: url.slice(0, -1) });
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });   // the clipboard needs a focused page
await cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });

const UA = {
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
};
const demo = readFileSync(join(root, "scripts", "screenshots", "demo-device.js"), "utf8");
/* How the simulated device behaves in one scenario. window.__connects counts the page's attempts to open the link. */
const behaviour = b => `(() => {
  if (!location.protocol.startsWith("http")) return;   // not on about:blank between scenarios
  localStorage.clear();
  const B = ${JSON.stringify(b)}, TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
  const g = window.__device.gatt, open = g.connect.bind(g);
  window.__connects = 0; window.__choosers = 0;
  const choose = navigator.bluetooth.requestDevice;
  navigator.bluetooth.requestDevice = async o => { window.__choosers++;
    if (B.chooser === "cancel") throw new DOMException("User cancelled the requestDevice() chooser.", "NotFoundError");
    if (B.chooser === "no-adapter") throw new DOMException("Bluetooth adapter not available.", "NotFoundError");
    window.__chosen = true; return choose(o); };
  navigator.bluetooth.getDevices = async () => window.__chosen ? [window.__device] : [];   // a device chosen once stays allowed, as in Chrome
  g.connect = async () => {
    const n = ++window.__connects;
    if (n <= (B.linkFails ?? 0)) { await new Promise(r => setTimeout(r, 150)); throw new DOMException("Connection attempt failed.", "NetworkError"); }
    const s = await open();
    return { getPrimaryService: async u => {
      if (B.noConsole && u.startsWith("6e400001")) throw new DOMException("No Services matching UUID " + u + " found in Device.", "NotFoundError");
      const sv = await s.getPrimaryService(u);
      return { getCharacteristic: async c => {
        const ch = await sv.getCharacteristic(c);
        if (c !== TX || n > (B.notifyFails ?? 0) && !B.notifyHangs) return ch;
        return new Proxy(ch, { get(t, k) {
          if (k === "startNotifications") return () => B.notifyHangs ? new Promise(() => {}) : Promise.reject(new DOMException("GATT operation failed for unknown reason.", "NetworkError"));
          const v = t[k]; return typeof v === "function" ? v.bind(t) : v; } });
      } };
    } };
  };
})();`;

let scripts = [];
async function open(ua, b) {
  for (const s of scripts) await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: s });
  scripts = [];
  for (const source of [demo, behaviour(b)]) scripts.push((await cdp("Page.addScriptToEvaluateOnNewDocument", { source })).result.identifier);
  await cdp("Emulation.setUserAgentOverride", { userAgent: UA[ua] });
  await cdp("Page.navigate", { url: "about:blank" }); await cdp("Page.navigate", { url });
  if (!(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device"`, 15000))) throw new Error("the connect card was not drawn");
}
const click = async text => { const ok = await js(`(() => { const b = [...document.querySelectorAll("button, label")].find(b => b.textContent.trim() === ${JSON.stringify(text)}); b?.click(); return !!b; })()`); if (!ok) throw new Error(`no "${text}" button`); };
const card = () => js(`document.querySelector(".ble-failure")?.innerText ?? null`);
const focused = () => js(`document.activeElement?.textContent.trim()`);
const status = () => js(`document.querySelector(".status-text")?.textContent ?? ""`);
const hasScript = () => js(`!!document.querySelector(".ble-failure .pair-script")`);
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const failureCard = async () => expect(await until(`!!document.querySelector(".ble-failure")`), "no failure card");
const connected = async () => expect(await until(`document.querySelector(".status-text")?.textContent === "Connected" && !document.querySelector(".connect")`), "not connected; status is: " + await status());

const scenarios = {
  async "normal connection: a device that needs no pairing connects at once, and its console answers"() {
    await open("linux", {}); await click("Bluetooth"); await connected();
    expect(await until(`document.querySelector("#term")?.innerText.includes("Demo shell")`), "the device's greeting is not in the terminal");
    expect(await js("window.__connects") === 1, "more than one attempt");
  },
  async "needs pairing, Linux: the pairing words, the script and its command, focus on Try again"() {
    await open("linux", { notifyFails: 1 }); await click("Bluetooth"); await failureCard();
    const t = await card();
    expect(/Couldn't connect to Demo device/.test(t), "heading: " + t);
    expect(/may need pairing\. Enter its passkey when your computer asks\. No prompt\? Run the pairing script:/.test(t), "text: " + t);
    expect(await hasScript(), "no pairing script on Linux");
    expect(await js(`document.querySelector(".ble-failure .command code")?.textContent`) === "bash ~/Downloads/pair-linux.sh", "command");
    expect(await focused() === "Try again", "focus is on " + await focused());
    expect(await js(`document.activeElement.getAttribute("aria-describedby") === "ble-failure-why"`), "Try again is not described by the reason");
    // the live region is filled after it is drawn, so screen readers speak it
    expect(await until(`/^Couldn't connect to Demo device\\. The device may need pairing.* bash ~\\/Downloads\\/pair-linux\\.sh$/.test(document.querySelector('.ble-failure [role="status"]')?.textContent ?? "")`, 2000), "the live region never said why: " + await js(`document.querySelector('.ble-failure [role="status"]')?.textContent`));
  },
  async "paired after the script: Try again connects"() {
    await open("linux", { notifyFails: 1 }); await click("Bluetooth"); await failureCard();
    await click("Try again"); await connected();
    expect(await js("window.__connects") === 2 && await js("window.__choosers") === 1, "Try again should reuse the device without Chrome's list");
  },
  async "competing with the script: the page never tries again on its own, not on a timer and not on coming back to the window"() {
    await open("linux", { notifyFails: 1 }); await click("Bluetooth"); await failureCard();
    await js(`window.dispatchEvent(new Event("blur")); document.dispatchEvent(new Event("visibilitychange"))`); await sleep(3500);
    await js(`window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange"))`); await sleep(7000);
    expect(await js("window.__connects") === 1, "the page tried again by itself: " + await js("window.__connects") + " attempts");
    expect(!!(await card()), "the card went away by itself");
  },
  async "needs pairing, Windows: the Bluetooth settings advice, no script"() {
    await open("windows", { notifyFails: 1 }); await click("Bluetooth"); await failureCard();
    expect(/No prompt\? Remove the device in Bluetooth settings and try again\./.test(await card()), "text: " + await card());
    expect(!(await hasScript()), "the Linux script is offered on Windows");
  },
  async "link will not open, Linux: an old pairing looks like this, so the script is offered"() {
    await open("linux", { linkFails: 1 }); await click("Bluetooth"); await failureCard();
    expect(/Could not connect\. Switch the device on and move it closer\. Still failing\? Run the pairing script:/.test(await card()), "text: " + await card());
    expect(await hasScript(), "no script");
    await click("Try again"); await connected();
  },
  async "link will not open, Windows: the plain advice, no script"() {
    await open("windows", { linkFails: 1 }); await click("Bluetooth"); await failureCard();
    expect(/Could not connect\. Switch the device on, move it closer, and make sure no other app/.test(await card()), "text: " + await card());
    expect(!(await hasScript()), "script on Windows");
  },
  async "the downloaded script is src/lib/pair-linux.sh, named pair-linux.sh"() {
    await open("linux", { notifyFails: 1 }); await click("Bluetooth"); await failureCard();
    await click("Download pairing script");
    const file = join(downloads, "pair-linux.sh"), t = Date.now();
    while (Date.now() - t < 8000 && !existsSync(file)) await sleep(100);
    expect(existsSync(file), "no download; the folder has: " + readdirSync(downloads).join(", "));
    expect(readFileSync(file, "utf8") === readFileSync(join(root, "src", "lib", "pair-linux.sh"), "utf8"), "the download differs from src/lib/pair-linux.sh");
    rmSync(file);
  },
  async "Copy puts the command on the clipboard and says Copied"() {
    await open("linux", { notifyFails: 1 }); await click("Bluetooth"); await failureCard();
    await js(`document.querySelector('.ble-failure button[aria-label="Copy command"]').click()`);
    expect(await until(`document.querySelector('.ble-failure .command button')?.getAttribute("aria-label") === "Copied"`, 3000), "the button did not say Copied");
    expect(await js(`navigator.clipboard.readText()`) === "bash ~/Downloads/pair-linux.sh", "clipboard: " + await js(`navigator.clipboard.readText()`));
  },
  async "a pairing that stalls: the hint comes, can be closed while it keeps trying, and Cancel goes back"() {
    await open("linux", { notifyHangs: true }); await click("Bluetooth");
    expect(await until(`!!document.querySelector(".help.closable")`, 8000), "no pairing hint after a few seconds");
    expect(/may be asking to pair/.test(await js(`document.querySelector(".help.closable").innerText`)), "hint text");
    await js(`document.querySelector('.help.closable button[aria-label="Close"]').click()`); await sleep(300);
    expect(!(await js(`!!document.querySelector(".help.closable")`)), "the hint did not close");
    expect(await js(`!!document.querySelector(".progress")`), "closing the hint stopped the attempt");
    await click("Cancel");
    expect(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device" && !document.querySelector(".progress")`), "Cancel did not go back to the connect card");
  },
  async "Chrome's list cancelled: nothing is said, the connect card stays"() {
    await open("linux", { chooser: "cancel" }); await click("Bluetooth"); await sleep(800);
    expect(!(await card()), "a failure card for a cancelled list");
    expect(await js(`document.querySelector(".connect h2")?.textContent`) === "Connect to a device", "the connect card went away");
  },
  async "Bluetooth off: says so, and offers no script"() {
    await open("linux", { chooser: "no-adapter" }); await click("Bluetooth"); await failureCard();
    expect(/Bluetooth is switched off or missing/.test(await card()), "text: " + await card());
    expect(!(await hasScript()), "script for a missing adapter");
  },
  async "a device with no console: says so, and offers no script"() {
    await open("linux", { noConsole: true }); await click("Bluetooth"); await failureCard();
    expect(/does not offer a console/.test(await card()), "text: " + await card());
    expect(!(await hasScript()), "script for a device with no console");
  },
  async "Back and Choose another device from the failure card"() {
    await open("linux", { notifyFails: 2 }); await click("Bluetooth"); await failureCard();
    await click("Back");
    expect(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device" && document.activeElement?.textContent.trim() === "Bluetooth"`), "Back: not the connect card with focus on Bluetooth");
    await click("Bluetooth");   // now remembered: the list opens in the card
    expect(await until(`!!document.querySelector("#ble-list")`), "the remembered device list did not open");
    await js(`document.querySelector("#ble-list .btn.device").click()`); await failureCard();
    const before = await js("window.__choosers");
    await click("Choose another device");
    expect(await until(`window.__choosers === ${before + 1}`), "Choose another device did not open Chrome's list");
    await connected();
  },
  async "a lost link: the status says Connection lost"() {
    await open("linux", {}); await click("Bluetooth"); await connected();
    await js(`window.__device.gatt.disconnect()`);
    expect(await until(`document.querySelector(".status-text")?.textContent === "Connection lost"`), "status: " + await status());
  },
};

let failed = 0, ran = 0;
for (const [name, run] of Object.entries(scenarios)) {
  if (only.length && !only.some(o => name.includes(o))) continue;
  ran++; pageErrors = [];
  const t = Date.now();
  try { await run(); if (pageErrors.length) throw new Error(pageErrors.join("; ")); console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); }
  catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); }
}
console.log(failed ? `e2e: ${failed} of ${ran} scenarios failed.` : `e2e: all ${ran} scenarios passed.`);
await stop(failed ? 1 : 0);
