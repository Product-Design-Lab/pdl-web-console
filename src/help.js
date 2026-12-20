"use strict";
/* What to tell the person when the browser cannot connect. Plain words, one next step each. */

const MIN_CHROMIUM = 110;   // Chrome, Edge and Opera share the engine version; older ones lack parts of Web Bluetooth / Web Serial

function chromiumVersion(ua) { const m = /\bChrome\/(\d+)/.exec(ua || ""); return m ? +m[1] : 0; }

/** Notes shown on the connect screen. nav: navigator-like { bluetooth, serial }, env: { ua, platform, secure }. */
function availabilityNotes(nav, env) {
  const notes = [];
  const v = chromiumVersion(env.ua);
  if (!v) notes.push("This browser can't connect to devices. Open this page in Chrome or Edge.");
  else if (v < MIN_CHROMIUM) notes.push("This browser is out of date (version " + v + "). Update Chrome or Edge to version " + MIN_CHROMIUM + " or newer, then reload.");
  if (v && env.secure === false) notes.push("Open this page from a file, from https:// or from http://localhost. The browser blocks device access on other pages.");
  if (v && !nav.bluetooth) {
    notes.push(/linux/i.test(env.platform || "")
      ? "Bluetooth is off in Chrome on Linux. Open chrome://flags/#enable-web-bluetooth, set it to Enabled, relaunch, and reload this page."
      : "Bluetooth is not available in this browser. Check that the computer has Bluetooth and that it is switched on.");
  }
  if (v && !nav.serial) notes.push("USB serial is not available in this browser.");
  return notes;
}

/** Turn an error from the browser into { text, quiet }. quiet = the person cancelled: say nothing. */
function describeError(err, kind) {
  const name = (err && err.name) || "", msg = (err && err.message) || String(err);
  if (/cancel|no port selected|no device selected/i.test(msg)) return { quiet: true, text: "" };
  if (name === "SecurityError") return { text: "The browser blocked access. Open this page from a file, from https:// or from http://localhost." };
  if (kind === "ble") {
    if (/adapter/i.test(msg)) return { text: "Bluetooth is switched off or missing on this computer. Switch it on and try again." };
    if (name === "NotFoundError" && /service/i.test(msg)) return { text: "This device has no Nordic UART service, so there is no console to open. Pick a different device." };
    if (name === "NetworkError" || /GATT/i.test(msg)) return { text: "Could not connect. Switch the device on, move it closer, and make sure no other app or computer is connected to it." };
  } else {
    if (name === "NetworkError" || name === "InvalidStateError" || /failed to open|already open/i.test(msg)) return { text: "The port could not be opened. It may be in use: close any other program using it (a serial monitor, another tab), then try again." };
    if (name === "NotFoundError") return { text: "The port is gone. Plug the cable in again and choose it again." };
  }
  return { text: "Could not connect: " + msg };
}

if (typeof module !== "undefined") module.exports = { availabilityNotes, describeError, chromiumVersion, MIN_CHROMIUM };
