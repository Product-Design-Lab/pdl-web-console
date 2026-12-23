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
  edge: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
};
const demo = readFileSync(join(root, "scripts", "screenshots", "demo-device.js"), "utf8");
/* How the simulated device behaves in one scenario. window.__connects counts the page's attempts to open the link. */
const behaviour = b => `(() => {
  if (!location.protocol.startsWith("http")) return;   // not on about:blank between scenarios
  localStorage.clear();
  const B = ${JSON.stringify(b)}, TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
  const g = window.__device.gatt, open = g.connect.bind(g);
  window.__connects = 0; window.__choosers = 0; window.__updateMode = !!B.updateMode;
  /* a USB serial port with a bootloader on it that takes Nordic's legacy serial DFU (B.serial === "bootloader"), or a console
     that never answers in that protocol (B.serial === "console"). window.__sdfu shows what it got. */
  if (B.serial) {
    const sdfu = window.__sdfu = { frames: 0, size: 0, got: 0, stopped: false, typed: "", expected: 1 };
    let out, buf = [], inFrame = false, esc = false;
    const answer = () => { const h0 = sdfu.expected << 3; try { out.enqueue(Uint8Array.from([0xc0, h0, 0, 0, (~h0 + 1) & 0xff, 0xc0])); } catch {} /* unplugged */ };
    const take = f => {
      if ((f[0] & 7) !== sdfu.expected) { setTimeout(answer, 1); return; }   // thrown away, and acknowledged all the same
      sdfu.expected = (sdfu.expected + 1) % 8; sdfu.frames++;
      const len = (f[1] >> 4) | (f[2] << 4), p = f.slice(4, 4 + len), type = p[0];
      if (type === 3) sdfu.size = p[16] | (p[17] << 8) | (p[18] << 16) | (p[19] << 24);
      if (type === 4) sdfu.got += p.length - 4;
      if (type === 5) { sdfu.stopped = true; setTimeout(() => { try { out.close(); } catch {} navigator.serial.dispatchEvent(Object.assign(new Event("disconnect"), {})); }, 300); }
      setTimeout(answer, window.__sdfuDelay ?? 1);
    };
    window.__sdfuUnplug = () => { try { out.close(); } catch {} };
    const port = new EventTarget();
    Object.assign(port, {
      getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 1 }),
      async open() {
        port.readable = new ReadableStream({ start(c) { out = c; } });
        port.writable = new WritableStream({ write(chunk) {
          if (B.serial === "console") { sdfu.typed += String.fromCharCode(...chunk); return; }
          for (const b of chunk) {
            if (b === 0xc0) { if (inFrame && buf.length) take(buf); buf = []; inFrame = true; continue; }
            if (esc) { buf.push(b === 0xdc ? 0xc0 : 0xdb); esc = false; } else if (b === 0xdb) esc = true; else buf.push(b);
          }
        } });
      },
      async close() {},
    });
    const serial = new EventTarget();
    Object.assign(serial, { getPorts: async () => [port], requestPort: async () => port });
    Object.defineProperty(navigator, "serial", { value: serial, configurable: true });
  }
  if (B.noBluetooth) { Object.defineProperty(navigator, "bluetooth", { value: undefined, configurable: true }); return; }
  const choose = navigator.bluetooth.requestDevice;
  navigator.bluetooth.requestDevice = async o => { window.__choosers++;
    if (B.chooser === "cancel") throw new DOMException("User cancelled the requestDevice() chooser.", "NotFoundError");
    if (B.chooser === "no-adapter") throw new DOMException("Bluetooth adapter not available.", "NotFoundError");
    window.__named = o.optionalServices; window.__filters = o.filters; window.__chosen = true; return choose(o); };
  navigator.bluetooth.getDevices = async () => window.__chosen ? [window.__device] : [];   // a device chosen once stays allowed, as in Chrome
  g.connect = async () => {
    const n = ++window.__connects;
    if (n <= (B.linkFails ?? 0)) { await new Promise(r => setTimeout(r, 150)); throw new DOMException("Connection attempt failed.", "NetworkError"); }
    const s = await open();
    return { getPrimaryService: async u => {
      /* B.service: a console in a service of its own (one characteristic each way, told apart only by what they can do) */
      if (u === B.service) {
        if (!window.__named?.includes(u)) throw new DOMException("Origin is not allowed to access the service.", "SecurityError");
        const s0 = await s.getPrimaryService("6e400001-b5a3-f393-e0a9-e50e24dcca9e");
        const as = (ch, properties) => new Proxy(ch, { get(t, k) { if (k === "properties") return properties; const v = t[k]; return typeof v === "function" ? v.bind(t) : v; } });
        const rx = as(await s0.getCharacteristic("6e400002-b5a3-f393-e0a9-e50e24dcca9e"), { writeWithoutResponse: true, write: false, notify: false }), tx = as(await s0.getCharacteristic(TX), { notify: true });
        return { getCharacteristics: async () => B.readOnly ? [tx] : [rx, tx] };
      }
      if (B.noConsole && String(u).startsWith("6e400001")) throw new DOMException("No Services matching UUID " + u + " found in Device.", "NotFoundError");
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

/* A legacy DFU package (manifest.json, application.bin, application.dat with the image's CRC-16), stored, not compressed. */
function legacyPackage(n) {
  const app = Uint8Array.from({ length: n }, (_, i) => (i * 13 + 5) & 255);
  let c16 = 0xffff; for (const b of app) { c16 = ((c16 >> 8) & 0xff) | ((c16 << 8) & 0xff00); c16 ^= b; c16 ^= (c16 & 0xff) >> 4; c16 ^= (c16 << 12) & 0xffff; c16 ^= ((c16 & 0xff) << 5) & 0xffff; }
  const files = { "manifest.json": new TextEncoder().encode(JSON.stringify({ manifest: { application: { bin_file: "application.bin", dat_file: "application.dat" }, dfu_version: 0.5 } })), "application.bin": app, "application.dat": Uint8Array.from([0x52, 0, 255, 255, 255, 255, 255, 255, 1, 0, 0xfe, 0xff, c16 & 255, c16 >> 8]) };
  const T = Array.from({ length: 256 }, (_, k) => { let c = k; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const out = [], cen = [], u16 = (a, x) => a.push(x & 255, (x >> 8) & 255), u32 = (a, x) => { u16(a, x & 0xffff); u16(a, x >>> 16); };
  for (const [name, d] of Object.entries(files)) {
    const nb = [...new TextEncoder().encode(name)], off = out.length, c = crc(d);
    u32(out, 0x04034b50); u16(out, 20); u16(out, 0); u16(out, 0); u32(out, 0); u32(out, c); u32(out, d.length); u32(out, d.length); u16(out, nb.length); u16(out, 0); out.push(...nb, ...d);
    u32(cen, 0x02014b50); u16(cen, 20); u16(cen, 20); u16(cen, 0); u16(cen, 0); u32(cen, 0); u32(cen, c); u32(cen, d.length); u32(cen, d.length); u16(cen, nb.length); u16(cen, 0); u16(cen, 0); u16(cen, 0); u16(cen, 0); u32(cen, 0); u32(cen, off); cen.push(...nb);
  }
  const end = []; u32(end, 0x06054b50); u16(end, 0); u16(end, 0); u16(end, 3); u16(end, 3); u32(end, cen.length); u32(end, out.length); u16(end, 0);
  return [...out, ...cen, ...end];
}
const giveFile = (bytes, name) => js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JSON.stringify(bytes)})], ${JSON.stringify(name)})); const i = document.querySelector(".update-layer input[type=file]"); i.files = dt.files; i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const updateCard = () => js(`document.querySelector(".update-layer")?.innerText ?? null`);

let scripts = [];
async function open(ua, b, query = "") {
  for (const s of scripts) await cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier: s });
  scripts = [];
  for (const source of [demo, behaviour(b)]) scripts.push((await cdp("Page.addScriptToEvaluateOnNewDocument", { source })).result.identifier);
  await cdp("Emulation.setUserAgentOverride", { userAgent: UA[ua] });
  await cdp("Page.navigate", { url: "about:blank" });
  // leaving a page with an unsaved session asks first (accepted above); a load sent while that question is open is aborted, so try again
  for (let i = 0; i < 5 && (await cdp("Page.navigate", { url: url + query })).result?.errorText; i++) await sleep(200);
  if (!(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device"`, 15000))) throw new Error("the connect card was not drawn; the page shows: " + String(await js(`location.href + " " + document.readyState + " " + (document.body?.innerText.slice(0, 160) ?? "")`)).replace(/\n+/g, " | "));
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
  async "Bluetooth off in Chrome on Linux: the usual first screen; clicking Bluetooth opens a card with the address with Copy and the clip, which plays and pauses, and Back; Edge gets its own; words only on Windows"() {
    await open("linux", { noBluetooth: true });
    const first = async where => {
      expect(await js(`["Bluetooth", "USB cable", "Open a recording"].every(t => [...document.querySelectorAll(".connect button, .connect label")].some(b => b.textContent.trim() === t && !b.disabled))`), "the first screen lacks a choice on " + where);
      expect(!(await js(`!!document.querySelector(".connect .help, .connect video")`)), "help is shown before Bluetooth is clicked on " + where);
    };
    const trouble = title => until(`document.querySelectorAll(".connect").length === 1 && document.querySelector(".ble-trouble h2")?.textContent === ${JSON.stringify(title)}`);
    const back = async how => { expect(await until(`!document.querySelector(".ble-trouble") && document.activeElement.textContent.trim() === "Bluetooth"`), how + " does not go back to Bluetooth; focus is on " + await focused()); await first("coming back"); };
    await first("Linux"); await click("Bluetooth"); expect(await trouble("Bluetooth is off in Chrome"), "no card of its own after clicking Bluetooth");
    expect(await js(`(a => a.tagName === "H2" && document.getElementById(a.getAttribute("aria-describedby")).textContent.startsWith("Open this address"))(document.activeElement)`), "the title, described by the words, is not focused");
    await click("Back"); await back("Back");
    await click("Bluetooth"); expect(await trouble("Bluetooth is off in Chrome"), "the card does not open again");
    await js(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`); await back("Escape");
    await click("Bluetooth");
    expect(await until(`(v => !v.paused && v.currentTime > 0.2 && v.videoWidth === 640 && v.src.startsWith("data:video/mp4"))(document.querySelector(".ble-trouble video"))`), "the clip does not play");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: false });
    expect(await until(`innerWidth === 320 && (c => c.scrollWidth <= c.clientWidth)(document.querySelector(".connect")) && (c => c.scrollWidth <= c.clientWidth)(document.querySelector(".connect .card"))`, 2000), "the card is wider than a 320 px screen");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });
    await js(`document.querySelector("button[aria-label='Pause the clip']").click()`);
    expect(await until(`document.querySelector(".ble-trouble video").paused && !!document.querySelector("button[aria-label='Play the clip']")`), "Pause did not pause it");
    await js(`document.querySelector("button[aria-label='Play the clip']").click()`); expect(await until(`!document.querySelector(".ble-trouble video").paused`), "Play does not start it again");
    await js(`document.querySelector("button[aria-label='Copy address']").click()`);
    expect(await until(`document.querySelector(".connect .card > [role=status]").textContent === "Address copied"`), "the copy was not spoken");
    expect(await js(`navigator.clipboard.readText()`) === "chrome://flags/#enable-web-bluetooth", "clipboard: " + await js(`navigator.clipboard.readText()`));
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    try {
      await open("linux", { noBluetooth: true }); await click("Bluetooth");
      expect(await until(`document.querySelector(".ble-trouble video")?.currentTime === 7`), "with reduced motion the clip does not rest on its last step");
      await sleep(400); expect(await js(`document.querySelector(".ble-trouble video").paused`), "the clip starts by itself with reduced motion");
    } finally { await cdp("Emulation.setEmulatedMedia", { features: [] }); }
    const chromeClip = await js(`document.querySelector(".ble-trouble video").src`);
    await open("edge", { noBluetooth: true }); await first("Edge"); await click("Bluetooth"); expect(await trouble("Bluetooth is off in Edge"), "no card in Edge");
    expect(await js(`document.querySelector(".ble-trouble .command code").textContent`) === "edge://flags/#enable-experimental-web-platform-features" && /then Restart at/.test(await js(`document.querySelector("#ble-trouble-text").textContent`)), "Edge does not get its own setting");
    expect(await until(`(v => v.videoWidth === 640 && v.currentTime > 0.2)(document.querySelector(".ble-trouble video"))`) && await js(`document.querySelector(".ble-trouble video").src`) !== chromeClip, "Edge does not get its own clip");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: false });
    expect(await until(`innerWidth === 320 && (c => c.scrollWidth <= c.clientWidth)(document.querySelector(".connect")) && (c => c.scrollWidth <= c.clientWidth)(document.querySelector(".connect .card"))`, 2000), "Edge's card is wider than a 320 px screen");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });
    await open("windows", { noBluetooth: true }); await first("Windows"); await click("Bluetooth");
    expect(await trouble("Bluetooth is not available"), "no card on Windows");
    expect(!(await js(`!!document.querySelector(".ble-trouble video, .ble-trouble .command")`)), "the Linux setting is shown on Windows");
    await click("Back"); await back("Back on Windows");
  },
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
  async "no known console service: asks for its UUID, refuses a wrong one, connects with the right one and remembers it"() {
    const S = "0000ffe0-0000-1000-8000-00805f9b34fb";
    await open("linux", { noConsole: true, service: S }); await click("Bluetooth"); await failureCard();
    expect(/does not offer the usual console service\. Enter the UUID/.test(await card()), "text: " + await card());
    expect(await until(`document.activeElement?.id === "service-uuid"`, 2000), "focus is on " + await focused());
    expect(!/Try again/.test(await card()), "Try again cannot help here");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: false });
    expect(await until(`innerWidth === 320 && [".connect", ".connect .card"].every(q => (c => c.scrollWidth <= c.clientWidth)(document.querySelector(q)))`, 2000), "the card is wider than a 320 px screen");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1000, height: 760, deviceScaleFactor: 1, mobile: false });
    expect(await js(`document.querySelector(".ble-failure .command code").textContent`) === "bash ~/Downloads/pair-linux.sh services", "command");
    const enter = async v => { await js(`(i => { i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event("input", { bubbles: true })); })(document.querySelector("#service-uuid"))`); await click("Connect"); };
    await enter("hello");
    expect(await until(`/not a UUID/.test(document.querySelector("#service-wrong")?.textContent) && document.querySelector("#service-uuid").getAttribute("aria-invalid") === "true"`, 2000), "a wrong UUID is not refused");
    expect(await js("window.__choosers") === 1, "the chooser opened for a wrong UUID");
    await enter("0x1234"); await until("window.__choosers === 2"); await failureCard();
    expect(/no service with this UUID/.test(await card()) && await js(`document.querySelector("#service-uuid").value`) === "00001234-0000-1000-8000-00805f9b34fb", "text: " + await card());
    await enter("FFE0"); await connected();
    expect(await js("JSON.stringify(window.__filters)") === '[{"name":"Demo device"}]', "the chooser is not narrowed to the device");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "h", text: "h" }); await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "h" });
    expect(await until(`window.__heard.includes("h")`, 3000), "typing does not reach the device over the new service");
    expect(await js(`localStorage.getItem("bleServices")`) === JSON.stringify([S]), "remembered: " + await js(`localStorage.getItem("bleServices")`));
  },
  async "a service that cannot carry a console says so; Windows gets Chrome's Bluetooth page, not the script"() {
    await open("windows", { noConsole: true, service: "0000ffe0-0000-1000-8000-00805f9b34fb", readOnly: true }, "?service=ffe0"); await click("Bluetooth"); await failureCard();
    expect(await js(`document.querySelector(".ble-failure .command code").textContent`) === "chrome://bluetooth-internals/#devices" && !/script/i.test(await card()), "card: " + await card());
    await js(`(i => { i.value = "ffe0"; i.dispatchEvent(new Event("input", { bubbles: true })); })(document.querySelector("#service-uuid"))`); await click("Connect");
    await until("window.__choosers === 2"); await failureCard();
    expect(/cannot both send and receive/.test(await card()), "text: " + await card());
  },
  async "a website that embeds the console gives the UUID in the address: connects without asking; a bad one is named"() {
    await open("linux", { noConsole: true, service: "0000ffe0-0000-1000-8000-00805f9b34fb" }, "?service=ffe0"); await click("Bluetooth"); await connected();
    expect(await js(`window.__named[0]`) === "0000ffe0-0000-1000-8000-00805f9b34fb", "named: " + await js(`String(window.__named)`));
    await open("linux", {}, "?service=nonsense");
    expect(await until(`/service UUID in this page's address is not valid/.test(document.querySelector(".help")?.innerText)`), "a bad UUID in the address is not named");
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
  async "the terminal answers a shell's cursor and window-size questions"() {
    await open("linux", {}); await click("Bluetooth"); await connected();
    await js(`window.__heard = ""; window.__send("\\x1b[6n\\x1b[18t")`);
    expect(await until(`/\\x1b\\[8;\\d+;\\d+t/.test(window.__heard) && /\\x1b\\[\\d+;\\d+R/.test(window.__heard)`), "answers: " + JSON.stringify(await js("window.__heard")));
    const [rows, cols] = (await js(`window.__heard.match(/\\x1b\\[8;(\\d+);(\\d+)t/).slice(1).map(Number)`));
    expect(rows === await js(`document.querySelectorAll(".xterm-rows > div").length`) && cols > 20, `size ${rows}x${cols} is not the terminal's`);
  },
  async "Disconnect on Linux: the command that ends the link, Copy, Close; none on Windows"() {
    await open("linux", {}); await click("Bluetooth"); await connected();
    await click("Disconnect");
    expect(await until(`!!document.querySelector(".connect .linger code")`), "no disconnect command after Disconnect");
    const cmd = await js(`document.querySelector(".linger code").textContent`);
    expect(cmd.includes("'Demo device'") && cmd.startsWith("bluetoothctl devices Connected"), "command: " + cmd);
    await js(`document.querySelector(".linger button[aria-label='Copy command']").click()`);
    expect(await js(`navigator.clipboard.readText()`) === cmd, "clipboard: " + await js(`navigator.clipboard.readText()`));
    expect(await until(`document.querySelector(".connect [role=status]").textContent === "Command copied"`), "Copied was not spoken");
    await js(`document.querySelector(".linger button[aria-label='Close']").click()`);
    expect(await until(`!document.querySelector(".linger")`), "Close did not hide it");
    await click("Bluetooth"); await js(`document.querySelector("#ble-list .btn.device")?.click()`); await connected(); await click("Disconnect");
    await sleep(300); expect(await until(`!!document.querySelector(".linger")`), "not shown after the next Disconnect");
    await open("windows", {}); await click("Bluetooth"); await connected(); await click("Disconnect");
    await sleep(500); expect(!(await js(`!!document.querySelector(".linger")`)), "shown on Windows");
  },
  async "a device in its update mode: no console, the update card opens, a legacy package is sent and started"() {
    await open("linux", { updateMode: true }); await click("Bluetooth");
    expect(await until(`document.querySelector(".update-layer h2")?.textContent === "Update firmware"`), "no update card; failure card: " + await card());
    expect(!(await card()), "the failure card is shown");
    expect(await until(`document.activeElement?.classList.contains("drop")`, 2000), "focus is on " + await focused());
    await giveFile(legacyPackage(6000), "update.zip");
    expect(await until(`document.querySelector(".update-layer")?.innerText.includes("Install")`), "not ready: " + await updateCard());
    expect(/update\.zip/.test(await updateCard()) && /6 KB|5\.9 KB/.test(await updateCard()), "ready card: " + await updateCard());
    await click("Install");
    expect(await until(`document.querySelector(".update-layer")?.innerText.includes("Clearing the old firmware")`, 3000), "no erase step: " + await updateCard());
    expect(!(await js(`[...document.querySelectorAll(".update-layer button")].some(b => b.textContent.trim() === "Close" || b.textContent.trim() === "Cancel")`)), "the busy card can be closed");
    expect(await until(`document.querySelector(".update-layer h2")?.textContent === "Firmware sent"`, 20000), "not done: " + await updateCard());
    const d = await js(`JSON.stringify(window.__dfu)`); const dfu = JSON.parse(d);
    expect(dfu.got === 6000 && dfu.size === 6000 && dfu.prn === 8 && dfu.activated, "the device got: " + d);
    expect(await until(`document.querySelector(".status-text")?.textContent === "Connection lost"`, 3000), "status after the restart: " + await status());
    expect(!(await js(`!!document.querySelector(".notice")`)), "an expected restart is reported as a lost connection");
    await click("Done");
    expect(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device"`, 3000), "Done did not go back to the connect card");
  },
  async "a device in its update mode refuses a package of another kind, in words"() {
    await open("linux", { updateMode: true }); await click("Bluetooth");
    expect(await until(`!!document.querySelector(".update-layer")`), "no update card");
    await giveFile([1, 2, 3, 4, 5, 6, 7, 8], "firmware.bin");
    expect(await until(`document.querySelector(".update-layer h2")?.textContent === "Not a firmware file"`), "card: " + await updateCard());
    expect(/application\.bin and application\.dat/.test(await updateCard()), "words: " + await updateCard());
    await click("Close");
    expect(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device"`, 3000), "Close did not go back to the connect card");
  },
  async "over USB: Update, a legacy package, the bootloader on the port takes it and starts it"() {
    await open("linux", { serial: "bootloader" });
    await click("USB cable");
    await js(`[...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith("Choose port")).click()`);
    await connected();
    await click("Update");
    expect(await until(`document.querySelector(".update-layer h2")?.textContent === "Update firmware"`), "no update card");
    await giveFile(legacyPackage(5000), "update.zip");
    expect(await until(`document.querySelector(".update-layer")?.innerText.includes("Install")`), "not ready: " + await updateCard());
    await js("window.__sdfuDelay = 20");
    await click("Install");
    expect(await until(`document.querySelector(".update-layer")?.innerText.includes("Clearing the old firmware")`, 3000), "no erase step: " + await updateCard());
    await js(`document.querySelector(".xterm-helper-textarea")?.focus()`); await cdp("Input.insertText", { text: "x" });
    expect(await until(`document.querySelector(".update-layer h2")?.textContent === "Firmware sent"`, 30000), "not done: " + await updateCard());
    const d = JSON.parse(await js(`JSON.stringify(window.__sdfu)`));
    expect(d.size === 5000 && d.got === 5000 && d.stopped && d.frames === 2 + 10 + 1, "the bootloader got: " + JSON.stringify(d));
    expect(await until(`document.querySelector(".status-text")?.textContent === "Connection lost"`, 3000), "status after the restart: " + await status());
    expect(!(await js(`!!document.querySelector(".notice")`)), "an expected restart is reported as a lost connection");
    await click("Done");
    expect(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device"`, 3000), "Done did not go back to the connect card");
  },
  async "over USB: Stop, then the update again is refused until the device restarts; an unplug says so"() {
    const start = async () => {
      await click("Update");
      await giveFile(legacyPackage(40000), "update.zip");
      expect(await until(`document.querySelector(".update-layer")?.innerText.includes("Install")`), "not ready: " + await updateCard());
      await click("Install");
    };
    const usb = async () => {
      await open("linux", { serial: "bootloader" });
      await click("USB cable");
      await js(`[...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith("Choose port")).click()`);
      await connected();
      await js("window.__sdfuDelay = 20");
    };
    await usb(); await start();
    expect(await until(`window.__sdfu.frames >= 6`, 10000), "the update did not start: " + await updateCard());
    await js(`(window.__sdfuDelay = 300, 0)`);
    await click("Stop");
    expect(await until(`/You stopped it\\. Restart the device/.test(document.querySelector(".update-layer")?.innerText)`, 5000), "after Stop: " + await updateCard());
    expect(!(await js(`[...document.querySelectorAll(".update-layer button")].some(b => b.textContent.trim() === "Try again")`)), "Try again is offered after Stop");
    await click("Close"); await sleep(400);
    await js(`(window.__sdfu.expected = 5, window.__sdfuDelay = 1)`);
    const got = await js("window.__sdfu.got");
    await start();
    expect(await until(`/broken off on the device\\. Restart the device/.test(document.querySelector(".update-layer")?.innerText)`, 5000), "the second update: " + await updateCard());
    expect(await js("window.__sdfu.got") === got, "the bootloader took more of a broken-off update");
    await usb(); await start();
    expect(await until(`window.__sdfu.frames >= 4`, 10000), "the update did not start: " + await updateCard());
    await js(`navigator.serial.dispatchEvent(new Event("disconnect")), window.__sdfuUnplug()`);
    expect(await until(`/USB connection dropped\\. Restart the device/.test(document.querySelector(".update-layer")?.innerText)`, 5000), "after the unplug: " + await updateCard());
    expect(await until(`/connection was lost/.test(document.querySelector(".notice")?.innerText)`, 2000), "the banner says: " + await js(`document.querySelector(".notice")?.innerText`));
  },
  async "over USB to a console, not an update mode: one packet, then Not in update mode"() {
    await open("linux", { serial: "console" });
    await click("USB cable");
    await js(`[...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith("Choose port")).click()`);
    await connected();
    await click("Update");
    await giveFile(legacyPackage(5000), "update.zip");
    expect(await until(`document.querySelector(".update-layer")?.innerText.includes("Install")`), "not ready: " + await updateCard());
    await click("Install");
    expect(await until(`document.querySelector(".update-layer h2")?.textContent === "Not in update mode"`, 8000), "card: " + await updateCard());
    const typed = await js("window.__sdfu.typed");
    expect(typed.length > 0 && typed.length < 40, "sent to the console: " + typed.length + " bytes");
    await click("Close");
    expect(await until(`document.activeElement?.classList.contains("xterm-helper-textarea")`, 2000), "focus is on " + await focused());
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
