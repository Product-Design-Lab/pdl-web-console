"use strict";
/* The page: connect screen, terminal, status, save, theme. Uses recording.js, help.js and links.js (built in before this). */

const $ = id => document.getElementById(id);
const encoder = new TextEncoder();

/* Terminal palettes, every colour at least 4.5:1 on its background. */
const THEMES = {
  light: { background: "#ffffff", foreground: "#000000", cursor: "#000000", cursorAccent: "#ffffff", selectionBackground: "rgba(0,122,255,.25)",
    black: "#000000", red: "#c41a16", green: "#1a7a1f", yellow: "#8a6400", blue: "#0b4fc7", magenta: "#a0218f", cyan: "#076f7a", white: "#636366",
    brightBlack: "#595960", brightRed: "#d4251e", brightGreen: "#1f7f25", brightYellow: "#7d5a00", brightBlue: "#0a47b5", brightMagenta: "#8f1b80", brightCyan: "#066670", brightWhite: "#48484a" },
  dark: { background: "#1c1c1e", foreground: "#ffffff", cursor: "#ffffff", cursorAccent: "#1c1c1e", selectionBackground: "rgba(10,132,255,.4)",
    black: "#8e8e93", red: "#ff6961", green: "#32d74b", yellow: "#ffd60a", blue: "#6cb0ff", magenta: "#ff7ad9", cyan: "#5ac8fa", white: "#d1d1d6",
    brightBlack: "#aeaeb2", brightRed: "#ff8a84", brightGreen: "#6ae17d", brightYellow: "#ffe24d", brightBlue: "#9acaff", brightMagenta: "#ffa1e6", brightCyan: "#8ddcff", brightWhite: "#ffffff" },
};
const KEYS = { esc: "\x1b", tab: "\t", up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", left: "\x1b[D", "ctrl-c": "\x03" };

/* ---- state ---- */
const rec = createRecorder();
let link = null;          // the current link (kept after a drop so Reconnect can reuse it)
let status = "idle";      // idle | connecting | connected | lost | ended
let unsaved = false;      // there is recorded data that was not saved

/* ---- terminal ---- */
const term = new Terminal({ fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace', fontSize: 14, cursorBlink: true, scrollback: 10000 });
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.open($("term"));
term.onData(d => send(d));
term.onResize(({ cols, rows }) => { if (rec.count || link) rec.resize(cols, rows); });
new ResizeObserver(() => { try { fit.fit(); } catch (_) {} }).observe($("term"));

function send(text) {
  if (!link || status !== "connected") return;
  rec.input(text); unsaved = true;
  link.write(encoder.encode(text)).catch(e => note("Could not send: " + e.message));
}

/* ---- theme: follows the system until the toggle is used ---- */
const dark = matchMedia("(prefers-color-scheme: dark)");
function isDark() { const t = document.documentElement.dataset.theme; return t ? t === "dark" : dark.matches; }
function applyTheme() {
  term.options.theme = isDark() ? THEMES.dark : THEMES.light;
  $("theme").setAttribute("aria-label", isDark() ? "Switch to light mode" : "Switch to dark mode");
}
try { const t = localStorage.getItem("theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; } catch (_) {}
$("theme").onclick = () => {
  const next = isDark() ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch (_) {}
  applyTheme();
};
dark.addEventListener("change", applyTheme);
applyTheme();

/* ---- status and screens ---- */
const STATUS_TEXT = { idle: "Not connected", connecting: "Connecting…", connected: "Connected", lost: "Connection lost", ended: "Disconnected" };

function setStatus(s) {
  status = s;
  $("status").dataset.state = s; $("state-text").textContent = STATUS_TEXT[s];
  $("connect").hidden = !(s === "idle" || s === "connecting");
  $("go-ble").disabled = $("go-serial").disabled = s === "connecting";
  $("disconnect").hidden = s !== "connected";
  const dropped = s === "lost" || s === "ended";
  $("notice").hidden = !dropped;
  if (dropped) $("notice-text").textContent = s === "lost" ? "The connection was lost. The device may be off or out of range." : "Disconnected.";
  $("keys").hidden = !(s === "connected" && (matchMedia("(pointer: coarse)").matches || innerWidth <= 700));
  $("save-menu").hidden = !rec.count;
  if (s === "connected") { try { fit.fit(); } catch (_) {} term.focus(); }
  if (s === "idle") { $("dev-name").textContent = "Web Console"; $("dev-info").textContent = ""; $("battery").hidden = true; document.title = "Web Console"; }
}
function note(text) { const h = $("help"); h.hidden = false; h.replaceChildren(Object.assign(document.createElement("p"), { textContent: text })); }

function showInfo(info) {
  $("dev-info").textContent = [info.manufacturer, info.model, info.firmware && "firmware " + info.firmware].filter(Boolean).join(" · ");
  const b = $("battery"); b.hidden = typeof info.battery !== "number"; if (!b.hidden) b.textContent = "Battery " + info.battery + " %";
}

/* ---- connecting ---- */
async function openLink(l, resuming) {
  const previous = status;
  setStatus("connecting");
  $("help").hidden = true;
  l.onData = bytes => { rec.out(bytes); term.write(bytes); unsaved = true; $("save-menu").hidden = false; };
  l.onInfo = showInfo;
  l.onClose = () => {   // a USB unplug can report twice (the port event and the read loop): the second is ignored
    if (link !== l || (status !== "connected" && status !== "connecting")) return;
    rec.marker("connection lost"); setStatus("lost");
  };
  try { await l.open(); }
  catch (e) { setStatus(resuming ? previous : "idle"); throw e; }
  link = l;
  $("dev-name").textContent = l.name; document.title = l.name + " – Web Console";
  if (resuming) rec.marker("reconnected");
  setStatus("connected");
}

async function begin(kind) {
  let l;
  try {   // no confirm() before the picker: the browser only opens it shortly after the click
    l = kind === "ble" ? await BleLink.pick() : await SerialLink.pick(serialOptions());
  } catch (e) { return report(e, kind); }
  try {
    term.reset();
    rec.start({ title: l.name + " – session", width: term.cols, height: term.rows });
    unsaved = false; link = null;
    await openLink(l, false);
  } catch (e) { link = null; report(e, kind); }
}
function report(e, kind) {
  const d = describeError(e, kind); if (d.quiet) return;
  if (!$("connect").hidden) note(d.text); else $("notice-text").textContent = d.text;   // connect card, or the banner after a drop
}

function serialOptions() {
  return { baudRate: +$("baud").value, dataBits: +$("databits").value, parity: $("parity").value, stopBits: +$("stopbits").value };
}
function discardOk() { return !unsaved || confirm("The last session was not saved. Start a new one anyway?"); }

$("go-ble").onclick = () => begin("ble");
$("go-serial").onclick = () => begin("serial");
$("disconnect").onclick = async () => {
  const l = link; if (!l) return;
  rec.marker("disconnected"); setStatus("ended");
  try { await l.close(); } catch (_) {}
};
$("reconnect").onclick = async () => {
  if (!link) return;
  try { await openLink(link, true); } catch (e) { report(e, link instanceof BleLink ? "ble" : "serial"); }
};
$("new-connection").onclick = () => { if (!discardOk()) return; link = null; unsaved = false; term.reset(); rec.start({}); setStatus("idle"); };

/* ---- save ---- */
function download(name, text, type) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function stamp() { return new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15); }
$("save-cast").onclick = () => { download("console-" + stamp() + ".cast", rec.toCast(), "application/x-asciicast"); unsaved = false; $("save-menu").open = false; };
$("save-text").onclick = () => { download("console-" + stamp() + ".txt", rec.toText(), "text/plain"); unsaved = false; $("save-menu").open = false; };
document.addEventListener("click", e => { const m = $("save-menu"); if (m.open && !m.contains(e.target)) m.open = false; });
addEventListener("beforeunload", e => { if (unsaved) { e.preventDefault(); e.returnValue = ""; } });

/* ---- touch keys ---- */
$("keys").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (b) { send(KEYS[b.dataset.k]); term.focus(); } });

/* ---- what this browser can do ---- */
(function init() {
  const notes = availabilityNotes(navigator, { ua: navigator.userAgent, platform: navigator.platform, secure: window.isSecureContext });
  $("go-ble").disabled = !navigator.bluetooth; $("go-serial").disabled = !navigator.serial;
  if (!navigator.bluetooth) $("go-ble").hidden = true;
  if (notes.length) { const h = $("help"); h.hidden = false; h.replaceChildren(...notes.map(t => Object.assign(document.createElement("p"), { textContent: t }))); }
  setStatus("idle");
})();
