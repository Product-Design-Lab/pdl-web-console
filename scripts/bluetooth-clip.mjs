// The clips that show how to turn Bluetooth on in Chrome and in Edge on Linux, each tied to the version it was made with.
// Both browsers are done unless --browser=chrome or --browser=edge is given. Below, "Chrome" is whichever one it is.
// Edge may be missing (its clip is then not checked, and says so); Chrome may not.
//   npm run clip:check   does what the clip shows in the installed Chrome, without a window and in an empty profile: the address
//                        opens the setting, it can be set to Enabled, Relaunch appears, and a page then has Bluetooth. Fails when
//                        a step is gone or renamed. A newer Chrome with the same steps passes, and says the clip is older.
//   npm run clip -- --window   the check, then takes two still pictures of that Chrome's window (it opens for a few seconds and
//                        takes the keyboard focus, so nobody can type meanwhile: ask first; without --window nothing is opened) and makes
//                        src/lib/bluetooth-on.mp4 (Edge: bluetooth-on-edge.mp4) from them (H.264; the pointer is drawn on), and a .json beside it (the
//                        version and the words on screen). Needs an X display, ffmpeg and Python with Pillow. Look at the
//                        video afterwards, then npm run build.
//   --also=FILE.gif      also makes it as a GIF of key frames (or a .webm or .mp4), for use outside the page (Chrome's, unless --browser=edge).
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = new URL("..", import.meta.url).pathname, build = process.argv.includes("--build");
const also = process.argv.filter(a => a.startsWith("--also=")).map(a => resolve(a.slice(7)));
if (also.some(f => !/\.(gif|webm|mp4)$/.test(f))) { console.error("clip: --also takes a .gif, .webm or .mp4 file."); process.exit(1); }
if (build && !process.argv.includes("--window")) { console.error("clip: this opens browser windows that take the keyboard focus for about 20 seconds. When nobody is typing: npm run clip -- --window"); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (process.platform !== "linux") { console.log("clip: not checked, the setting exists only in Chrome on Linux."); process.exit(0); }
const BROWSERS = {   // bar: the address field in the browser's own toolbar, which no page can ask about: measured by eye from the page's top, on version 159, in picture pixels
  chrome: { file: "bluetooth-on", bar: [162, -90, 838, -4], paths: [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"] },
  edge: { file: "bluetooth-on-edge", bar: [2, -78, 698, -3], paths: [process.env.EDGE, "/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"] },
};
const which = process.argv.find(a => a.startsWith("--browser="))?.slice(10);
if (!which) {   // both: side by side for the check, one after the other when windows open
  const one = b => new Promise(r => spawn(process.execPath, [process.argv[1], ...process.argv.slice(2).filter(a => b === "chrome" || !a.startsWith("--also=")), "--browser=" + b], { stdio: "inherit" }).once("exit", c => r(c ?? 1)));
  const codes = []; if (build) for (const b of Object.keys(BROWSERS)) codes.push(await one(b)); else codes.push(...await Promise.all(Object.keys(BROWSERS).map(one)));
  process.exit(Math.max(...codes));
}
if (!BROWSERS[which]) { console.error("clip: --browser takes chrome or edge."); process.exit(1); }
const { file, bar, paths } = BROWSERS[which], record = join(root, "src", "lib", file + ".json"), clip = join(root, "src", "lib", file + ".mp4");
const chromePath = paths.find(p => p && existsSync(p));
if (!chromePath && which === "edge") { console.log("clip: Edge is not installed, so its clip was not checked."); process.exit(build ? 1 : 0); }
if (!chromePath) { console.error("clip: Chrome was not found. Set CHROME=/path/to/chrome. Nothing was checked."); process.exit(1); }
const [, name, address, button] = new RegExp(`\\b${which}: \\{ name: "([^"]+)", address: "([^"]+)", button: "([^"]+)" \\}`).exec(readFileSync(join(root, "src", "lib", "help.ts"), "utf8")) ?? [];   // what the page tells people
if (!address) { console.error(`clip: ${which} is not in BLUETOOTH_SETTINGS in src/lib/help.ts.`); process.exit(1); }
const flag = address.split("#")[1];

const temp = mkdtempSync(join(tmpdir(), "pdl-clip-")), profile = join(temp, "profile");
const server = createServer((_, res) => { res.setHeader("content-type", "text/html"); res.end("<title>clip</title>"); });   // a page of our own: Bluetooth exists only on secure origins
await new Promise(r => server.listen(0, "127.0.0.1", r));
const pageUrl = `http://127.0.0.1:${server.address().port}/`;
const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); });

let running = null;
function finish(code, text) {
  (code ? console.error : console.log)("clip: " + text);
  if (running && running.exitCode === null) running.kill();
  server.close();
  setTimeout(() => { try { rmSync(temp, { recursive: true, force: true }); } catch {} process.exit(code); }, 300);
  return new Promise(() => {});
}
const broken = why => finish(1, why + "\n      The clip and the words on the card (BluetoothTrouble.svelte, help.ts) no longer match this browser. Correct them, then npm run clip -- --window.");

/* one run of Chrome on the temporary profile; the profile keeps the setting for the next run */
async function chrome(args, work) {
  const port = await freePort();
  const c = running = spawn(chromePath, [...args, "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
  let target;
  for (let i = 0; i < 100 && !target; i++) { await sleep(100); target = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === "page")).catch(() => null); }
  if (!target) return finish(1, name + " did not start. Nothing was checked.");
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener("open", r));
  let id = 0; const waiting = new Map();
  ws.addEventListener("message", e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); });
  const cdp = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async e => (await cdp("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const until = async (e, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(e)) return true; await sleep(80); } return false; };
  const out = await work({ cdp, js, until, pid: c.pid });
  const gone = new Promise(r => c.once("exit", r)); cdp("Browser.close"); await Promise.race([gone, sleep(5000)]);
  return out;
}
const headless = ["--headless=new", "--disable-gpu"];
const hasBluetooth = async ({ cdp, js, until }) => { await cdp("Page.navigate", { url: pageUrl }); await until(`document.title === "clip" && document.readyState === "complete"`); return js(`!!navigator.bluetooth`); };
/* finds things by what they are, through the settings page's shadow roots, and by the words a person reads */
const FIND = `const all = (r, out = []) => { for (const e of r.querySelectorAll("*")) { out.push(e); if (e.shadowRoot) all(e.shadowRoot, out); } return out; };
  const row = all(document).find(e => e.id === ${JSON.stringify(flag)}), select = row && (all(row).concat(row.shadowRoot ? all(row.shadowRoot) : [])).find(e => e.tagName === "SELECT");
  const relaunch = all(document).find(e => /BUTTON$/.test(e.tagName) && e.textContent.trim() === ${JSON.stringify(button)} && e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().bottom <= innerHeight + 1);
  const box = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };`;
const ask = (page, e) => page.js(`(() => { ${FIND} return ${e}; })()`);
const wait = async (page, e, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ask(page, e)) return true; await sleep(80); } return false; };
const enable = page => ask(page, `(select.selectedIndex = [...select.options].findIndex(o => o.textContent.trim() === "Enabled"), select.dispatchEvent(new Event("change", { bubbles: true, composed: true })), select.selectedOptions[0]?.textContent.trim())`);

/* ---- the steps, in the installed Chrome ---- */
const version = /[\d.]+/.exec(execFileSync(chromePath, ["--version"], { encoding: "utf8" }))[0], major = v => v.split(".")[0];
let screen;
await chrome(headless, async page => {
  if (await hasBluetooth(page)) return broken(`${name} ${version} has Bluetooth on without the setting: the card may no longer be needed.`);
  await page.cdp("Page.navigate", { url: address });
  if (!(await wait(page, "!!select"))) return broken(`${name} ${version} has no setting at ${address}.`);
  screen = await ask(page, `({ options: [...select.options].map(o => o.textContent.trim()) })`);
  if (!screen.options.includes("Enabled")) return broken(`The setting offers ${screen.options.join(", ")} in ${name} ${version}, not Enabled.`);
  if (!(await wait(page, `box(select)[1] >= 0 && box(select)[3] <= innerHeight`))) return broken(`${name} ${version} does not scroll to the setting.`);
  if (await ask(page, "!!relaunch")) return broken(`${name} ${version} shows ${button} before anything is changed.`);
  await enable(page);
  if (!(await wait(page, "!!relaunch"))) return broken(`${name} ${version} shows no ${button} button after Enabled is chosen.`);
  await sleep(300);   // the setting is saved
});
if (!(await chrome(headless, hasBluetooth))) await broken(`After Enabled and a relaunch, ${name} ${version} still gives pages no Bluetooth.`);

const made = existsSync(record) ? JSON.parse(readFileSync(record, "utf8")) : null;
if (!build) {
  if (!made || !existsSync(clip)) await finish(1, "the clip or its record is missing: npm run clip -- --window.");
  if (made.address !== address) await finish(1, `the clip shows ${made.address} but the page gives ${address}: npm run clip -- --window.`);
  if (major(made.version) !== major(version)) await finish(0, `${name} ${version} still works the way the clip shows. The clip was made with ${made.version}; npm run clip -- --window makes a new one if the pages look different.`);
  await finish(0, `${name} ${version} works the way the clip shows (made with ${made.version}).`);
}

/* ---- make it: a picture of the real window before and after; the pointer and rings are drawn on ---- */
if (!process.env.DISPLAY) await finish(1, "the pictures need an X display (DISPLAY is not set).");
rmSync(profile, { recursive: true, force: true });   // the setting back to Default
const maker = join(root, "scripts", "screenshots", "make_clip.py");
const shots = await chrome(["--ozone-platform=x11", "--window-size=500,440", "--force-device-scale-factor=2"], async page => {
  await sleep(1500);
  /* the window of the Chrome started here, never another one that is open; its title may come a moment late */
  const x = (...a) => { try { return execFileSync(a[0], a.slice(1), { encoding: "utf8" }); } catch { return ""; } };
  const find = () => x("xwininfo", "-root", "-tree").split("\n").filter(l => /"[^"]*Experiments[^"]*"/.test(l)).map(l => l.trim().split(" ")[0]).find(w => x("xprop", "-id", w, "_NET_WM_PID").trim().endsWith("= " + page.pid));
  const grab = async file => {
    let wid; for (let i = 0; i < 25 && !(wid = find()); i++) await sleep(200);
    if (!wid) throw new Error(name + "'s window was not found");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-window_id", wid, "-i", process.env.DISPLAY, "-frames:v", "1", file]);
  };
  /* a new window has its focus in the address field, which then does not show the address it opens: click the page first */
  await page.cdp("Page.bringToFront"); for (const type of ["mousePressed", "mouseReleased"]) await page.cdp("Input.dispatchMouseEvent", { type, x: 200, y: 150, button: "left", clickCount: 1 });
  await sleep(300); await page.cdp("Page.navigate", { url: address });
  if (!(await wait(page, "!!select && box(select)[1] >= 0"))) return broken("The setting did not open in the window.");
  await sleep(1200); const before = join(temp, "before.png"), after = join(temp, "after.png");
  try {
    await grab(before); const select = await ask(page, "box(select)");
    await enable(page); if (!(await wait(page, "!!relaunch"))) return broken(button + " did not appear in the window.");
    const shots = { before, after, bar, select, relaunch: await ask(page, "box(relaunch)"), inner: await page.js("[innerWidth, innerHeight]") };
    for (let i = 0; i < 12; i++) {   // the page has changed, but the window on screen may be redrawn only later (seen 2026-12-24)
      if (i) await page.cdp("Page.bringToFront");   // only when needed: it moves the focus to the search box
      await sleep(1000); await grab(after); shots.relaunch = await ask(page, "box(relaunch)");   // measured now: the bar slides in
      if (await ask(page, `all(document).some(e => e.tagName === "INPUT" && e.value)`)) throw new Error("someone typed into the window, and the picture shows it. Leave the computer alone and run this again.");
      try { execFileSync("python3", [maker, JSON.stringify(shots), "--check"]); return shots; } catch (e) { if (e.status !== 3) throw e; }
    }
    throw new Error(name + "'s window never showed Enabled and " + button + ". It is not redrawn while another window is in front: leave the computer alone and run this again.");
  } catch (e) { return finish(1, "the pictures were not taken: " + e.message); }
});
try {
  execFileSync("python3", [maker, JSON.stringify(shots), clip, ...also], { stdio: "inherit" });
} catch (e) { await finish(1, "the clip was not made: " + e.message); }
writeFileSync(record, JSON.stringify({ version, address, options: screen.options }, null, 2) + "\n");
await finish(0, `made with ${name} ${version}. Look at src/lib/${file}.mp4, then npm run build.`);
