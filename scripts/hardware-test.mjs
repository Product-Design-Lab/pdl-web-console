// npm run test:hardware: the pairing flow with a real device, this computer's real BlueZ and a real Google Chrome.
// Linux only. It changes this computer's Bluetooth state: it removes the device's pairing (unpairs it) more than once,
// pairs it again with the pairing script, and leaves it paired at the end.
//
//   HW_ADDR=AA:BB:CC:DD:EE:FF HW_PASSKEY=123456 npm run test:hardware            (a Chrome window opens; watch it)
//   HW_HEADLESS=1 ...                                                             (no window)
//   npm run test:hardware -- competing                                            (only the steps with that word)
//
// HW_ADDR: the device's Bluetooth address. HW_PASSKEY: its fixed passkey (the script is given it as a person would type
// it). The device's name is read from BlueZ. Nothing about the device is kept in this repo.
// Chrome runs with its own temporary profile and --enable-features=WebBluetooth, and its debugging port picks the
// device in Chrome's Bluetooth list (DeviceAccess), so no clicks are needed. The page is the built site/.
// Before each step that needs it, the device is unpaired on this computer (bluetoothctl remove). The device keeps its
// own record of the pairing: if it still has an old one, the first pairing may fail until it is cleared on the device.
// Each step checks that bluetoothd did not crash or restart (a bluetoothctl that ends while BlueZ waits on it crashes 5.85).
import { spawn, execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const root = new URL("..", import.meta.url).pathname, site = join(root, "site");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ADDR = (process.env.HW_ADDR || "").toUpperCase(), PASSKEY = process.env.HW_PASSKEY || "";
const only = process.argv.slice(2);
const stopWith = msg => { console.error("test:hardware: " + msg); process.exit(1); };
if (process.platform !== "linux") stopWith("this runs on Linux only.");
if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(ADDR)) stopWith("set HW_ADDR to the device's Bluetooth address (AA:BB:CC:DD:EE:FF).");
if (!/^\d{1,6}$/.test(PASSKEY)) stopWith("set HW_PASSKEY to the device's passkey (digits).");
if (!existsSync(join(site, "index.html"))) stopWith("site/index.html is missing: run npm run build first.");
const chromePath = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => p && existsSync(p));
if (!chromePath) stopWith("Google Chrome was not found (CHROME=/path/to/chrome).");

/* ---- this computer's BlueZ ---- */
const bt = (...args) => { try { return execFileSync("bluetoothctl", args, { encoding: "utf8", timeout: 15000 }); } catch (e) { return String(e.stdout ?? ""); } };
const info = () => { const t = bt("info", ADDR); return { known: !/not available/.test(t), name: /\tName: (.*)/.exec(t)?.[1] ?? null, paired: /\tPaired: yes/.test(t), connected: /\tConnected: yes/.test(t) }; };
const restarts = () => execFileSync("systemctl", ["show", "bluetooth", "-p", "NRestarts", "--value"], { encoding: "utf8" }).trim() + "/" + execFileSync("systemctl", ["show", "bluetooth", "-p", "MainPID", "--value"], { encoding: "utf8" }).trim();
const unpair = async () => { bt("disconnect", ADDR); bt("remove", ADDR); await sleep(1500); };
let name = info().name;

/* the pairing script, the one the page hands out, in a terminal (tests/pair-script/drive.py) */
function script(steps, args = [ADDR], wait = "40") {
  return new Promise(ok => execFile("python3", [join(root, "tests", "pair-script", "drive.py"), JSON.stringify(steps), "bash", join(site, "pair-linux.sh"), ...args],
    { env: { ...process.env, PAIR_LINUX_WAIT: wait }, maxBuffer: 1 << 24, timeout: 180000 }, (_e, out) => {
      try { ok(JSON.parse(String(out).trim().split("\n").pop())); } catch { ok({ exit: "crashed", out: String(out), failed: "drive.py" }); }
    }));
}
const keyIn = [{ expect: "Passkey for the device \\(digits\\): ", timeout: 60 }, { send: PASSKEY + "\\r" }];
const keepTerminal = [{ expect: "Press Enter to close the terminal", timeout: 70 }, { send: "x" }];

/* ---- the built site ---- */
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".sh": "text/x-shellscript", ".css": "text/css" };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^\/+/, "") || "index.html";
  const file = join(site, path);
  if (!file.startsWith(site) || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader("content-type", types[extname(file)] ?? "application/octet-stream"); res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

/* ---- a real Chrome with Web Bluetooth on ---- */
const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); });
const profile = mkdtempSync(join(tmpdir(), "pdl-hw-")), cdpPort = await freePort();
const chrome = spawn(chromePath, [...(process.env.HW_HEADLESS ? ["--headless=new"] : []), "--enable-features=WebBluetooth", "--no-first-run", "--no-default-browser-check",
  "--remote-debugging-port=" + cdpPort, "--user-data-dir=" + profile, "--window-size=1100,800", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const chromeSaid = [];   // Chrome's last error lines, shown when a step fails (a crash says why here)
chrome.stderr.on("data", d => { for (const l of String(d).split("\n")) if (/FATAL|ERROR|Check failed|bluetooth/i.test(l)) { chromeSaid.push(l.slice(0, 300)); if (chromeSaid.length > 12) chromeSaid.shift(); } });
async function stop(code) {
  server.close();
  if (chrome.exitCode === null) { const gone = new Promise(r => chrome.once("exit", r)); chrome.kill(); await Promise.race([gone, sleep(3000)]); }
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  process.exit(code);
}
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find(t => t.type === "page")?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(150); }
if (!wsUrl) { console.error("test:hardware: Chrome did not start."); await stop(1); }
const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r));
let id = 0, pageErrors = [], gone = null;   // gone: why Chrome can no longer be driven (it crashed or quit)
const waiting = new Map();
const lost = why => { gone ??= why; for (const r of waiting.values()) r({ error: { message: gone } }); waiting.clear(); };
chrome.once("exit", (code, signal) => lost(`Chrome ended (${signal ?? "exit " + code}); a crash report may be in /var/crash`));
ws.addEventListener("close", () => lost("Chrome's debugging connection closed"));
const answered = new Set();   // Bluetooth lists already answered
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.exceptionThrown") pageErrors.push("uncaught: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split("\n")[0]);
  if (m.method === "Page.javascriptDialogOpening") cdp("Page.handleJavaScriptDialog", { accept: true });
  /* Chrome's Bluetooth list: choose the device once it is in it. Chrome repeats the event as more devices appear;
     choosing again in a list already answered crashed Chrome (SIGTRAP), so each list is answered once. */
  if (m.method === "DeviceAccess.deviceRequestPrompted" && !answered.has(m.params.id)) {
    const d = m.params.devices.find(d => d.name === name || d.name.includes(ADDR) || d.id === ADDR);
    if (d) { answered.add(m.params.id); cdp("DeviceAccess.selectPrompt", { id: m.params.id, deviceId: d.id }); }
  }
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
});
const cdp = (method, params = {}) => new Promise(r => { if (gone) { r({ error: { message: gone } }); return; } const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async expr => { const m = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); if (gone) throw new Error(gone); return m.result?.result?.value; };
const until = async (expr, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expr)) return true; await sleep(200); } return false; };
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("DeviceAccess.enable");

const click = async text => { if (!(await js(`(() => { const b = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === ${JSON.stringify(text)}); b?.click(); return !!b; })()`))) throw new Error(`no "${text}" button`); };
const status = () => js(`document.querySelector(".status-text")?.textContent ?? ""`);
const card = () => js(`document.querySelector(".ble-failure")?.innerText ?? null`);
const expect = (ok, what) => { if (!ok) throw new Error(what); };
async function freshPage() {
  await cdp("Page.navigate", { url }); expect(await until(`document.querySelector(".connect h2")?.textContent === "Connect to a device"`, 15000), "the connect card was not drawn");
}
/** press Bluetooth: Chrome's list (answered by DeviceAccess) or, once remembered, the list in the card */
async function bluetooth() {
  await click("Bluetooth");
  if (await until(`!!document.querySelector("#ble-list")`, 1500)) await js(`[...document.querySelectorAll("#ble-list .btn.device")].find(b => b.textContent.includes(${JSON.stringify(name ?? "")}))?.click()`);
}
async function waitConnected(ms = 40000) { expect(await until(`document.querySelector(".status-text")?.textContent === "Connected" && !document.querySelector(".connect")`, ms), "not connected; status: " + await status() + "; card: " + await card()); }
async function disconnectIfConnected() { if (await status() === "Connected") { await click("Disconnect"); await sleep(1500); } }
const scriptOk = r => expect(r.exit === 0 && /Paired in/.test(r.out), "the script did not pair (exit " + r.exit + (r.failed ? ", waited in vain for " + r.failed : "") + "):\n" + r.out.split("\n").filter(l => l && !/^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/.test(l)).slice(-12).join("\n"));
const stages = r => r.out.split("\n").filter(l => /^[✓✗]|Device busy|No answer yet/.test(l)).join(" | ");

const steps = {
  async "the script lists the device by name, without waiting for a fixed time"() {
    expect(name, `BlueZ does not know ${ADDR} yet: switch the device on and run this again`);
    const r = await script([{ expect: name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), timeout: 30 }, { send: "q" }, ...keepTerminal], []);
    expect(r.failed === null && r.exit === 0, "not listed (exit " + r.exit + "):\n" + r.out.slice(-600));
  },
  async "unpaired: the page fails while pairing and offers the script"() {
    await unpair(); await freshPage(); await bluetooth();
    expect(await until(`!!document.querySelector(".ble-failure")`, 60000), "no failure card; status: " + await status());
    expect(await js(`!!document.querySelector(".ble-failure .pair-script")`), "the card has no pairing script: " + await card());
    return (await card()).split("\n")[2];
  },
  async "the script pairs it with the passkey"() {
    const r = await script([...keyIn, { expect: "Paired in", timeout: 60 }, ...keepTerminal]);
    scriptOk(r); expect(info().paired, "BlueZ does not say Paired: yes"); return stages(r);
  },
  async "Try again connects, and the console answers"() {
    if (!(await card())) { await freshPage(); await bluetooth(); } else await click("Try again");
    await waitConnected();
    const before = await js(`document.querySelector("#term")?.innerText.length ?? 0`);
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    expect(await until(`(document.querySelector("#term")?.innerText.length ?? 0) > ${before}`, 8000), "nothing came back after Enter");
  },
  async "paired: a new page connects through the remembered list with no pairing"() {
    await disconnectIfConnected(); await freshPage(); await bluetooth(); await waitConnected();
    expect(!(await card()), "a failure card for a paired device");
  },
  async "competing: the page and the script at the same time end paired and connected, and bluetoothd keeps running"() {
    await disconnectIfConnected(); await unpair(); await freshPage();
    await bluetooth(); await sleep(2500);   // the page's attempt is under way (it stalls while pairing)
    const r = await script([...keyIn, { expect: "Paired in", timeout: 60 }, ...keepTerminal]);
    scriptOk(r);
    expect(await until(`!!document.querySelector(".ble-failure") || document.querySelector(".status-text")?.textContent === "Connected"`, 45000), "the page's attempt never ended");
    if (await card()) await click("Try again");
    await waitConnected();
    return stages(r);
  },
  async "Ctrl+C while the script asks for the passkey leaves BlueZ running, and the script then pairs it again"() {
    await disconnectIfConnected(); await unpair();
    const r = await script([{ expect: "Passkey for the device \\(digits\\): ", timeout: 60 }, { sleep: 1 }, { send: "\\x03" }]);
    expect(r.exit === 130, "exit " + r.exit + ":\n" + r.out.slice(-400));
    await sleep(2000);
    scriptOk(await script([...keyIn, { expect: "Paired in", timeout: 60 }, ...keepTerminal]));
  },
};

const crashBefore = restarts();
console.log(`test:hardware: ${name ?? "(not known to BlueZ yet)"} ${ADDR}, Chrome ${process.env.HW_HEADLESS ? "headless" : "in a window"}, bluetoothd ${crashBefore}`);
let failed = 0, ran = 0;
for (const [title, run] of Object.entries(steps)) {
  if (only.length && !only.some(o => title.includes(o))) continue;
  ran++; pageErrors = []; const t = Date.now(), before = restarts();
  try {
    let limit; const note = await Promise.race([run(), new Promise((_, no) => { limit = setTimeout(() => no(new Error("took over 3 minutes")), 180000); })]).finally(() => clearTimeout(limit));
    name ??= info().name;
    if (restarts() !== before) throw new Error(`bluetoothd crashed or restarted (${before} -> ${restarts()}); see journalctl -u bluetooth`);
    if (pageErrors.length) throw new Error(pageErrors.join("; "));
    console.log(`ok   ${title} (${((Date.now() - t) / 1000).toFixed(1)} s)${note ? "\n     " + note : ""}`);
  } catch (e) {
    failed++; console.log(`FAIL ${title} (${((Date.now() - t) / 1000).toFixed(1)} s)\n     ${e.message.split("\n").join("\n     ")}`);
    if (gone && chromeSaid.length) console.log("     Chrome said:\n       " + chromeSaid.join("\n       "));
    break;   // each step builds on the one before
  }
}
if (!gone) await disconnectIfConnected();
const end = info();
console.log(`${failed ? "test:hardware: failed" : `test:hardware: all ${ran} steps passed`}. The device is ${end.paired ? "paired" : "NOT paired"} with this computer; bluetoothd ${restarts() === crashBefore ? "never restarted" : "RESTARTED"}.`);
await stop(failed ? 1 : 0);
