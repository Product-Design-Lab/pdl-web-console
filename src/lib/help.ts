/* What to tell the person when the browser cannot connect. Plain words, one next step each. */

const MIN_CHROMIUM = 110;   // Chrome, Edge and Opera share the engine version; older ones lack parts of Web Bluetooth / Web Serial

function chromiumVersion(ua?: string): number { const m = /\bChrome\/(\d+)/.exec(ua || ""); return m ? +m[1] : 0; }

export const BROWSER_DOWNLOADS = [
  { label: "Chrome", href: "https://www.google.com/chrome/" },
  { label: "Edge", href: "https://www.microsoft.com/edge/download" },
];

/** Download links to show when this browser cannot do the job at all (not Chrome or Edge) or is too old. */
function browserLinks(ua?: string): { label: string; href: string }[] {
  const v = chromiumVersion(ua);
  return !v || v < MIN_CHROMIUM ? BROWSER_DOWNLOADS : [];
}

/** Notes shown on the connect screen. nav: navigator-like { bluetooth, serial }, env: { ua, platform, secure }. */
function availabilityNotes(nav: { bluetooth?: unknown; serial?: unknown }, env: { ua?: string; platform?: string; secure?: boolean }): string[] {
  const notes: string[] = [];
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
function describeError(err: unknown, kind: "ble" | "serial"): { text: string; quiet?: boolean } {
  const e = err as { name?: string; message?: string } | null;
  const name = (e && e.name) || "", msg = (e && e.message) || String(err);
  if (/cancel|no port selected|no device selected/i.test(msg)) return { quiet: true, text: "" };
  if (name === "SecurityError") return { text: "The browser blocked access. Open this page from a file, from https:// or from http://localhost." };
  if (kind === "ble") {
    if (/adapter/i.test(msg)) return { text: "Bluetooth is switched off or missing on this computer. Switch it on and try again." };
    if (name === "NotFoundError" && /service/i.test(msg)) return { text: "This device does not offer a console over Bluetooth, so there is nothing to open. Pick a different device." };
    if (name === "NetworkError" || /GATT/i.test(msg)) return { text: "Could not connect. Switch the device on, move it closer, and make sure no other app or computer is connected to it." };
  } else {
    if (name === "NetworkError" || name === "InvalidStateError" || /failed to open|already open/i.test(msg)) return { text: "The port could not be opened. It may be in use: close any other program using it (a serial monitor, another tab), then try again." };
    if (name === "NotFoundError") return { text: "The port is gone. Plug the cable in again and choose it again." };
  }
  return { text: "Could not connect: " + msg };
}

/** The step where a device that needs pairing makes the connection stall: the first write to it asks for an encrypted link. */
const NOTIFY_STEP = "Turning on notifications";
const PAIRING_ASK = "The device may need pairing. Enter its passkey when your computer asks.";
const PAIRING_TEXT = PAIRING_ASK + " No prompt? Remove the device in Bluetooth settings and try again.";
/** Linux desktops without a Bluetooth agent show no passkey box at all; pairing once outside the browser fixes it. The card then
 *  offers the pairing script made for this device, which asks for the passkey itself. */
const LINUX_PAIRING_TEXT = PAIRING_ASK + " No prompt? Run the pairing script:";
/** A link that would not open (GATT, NetworkError) on Linux: an old pairing that the device still has and this computer
 *  no longer has (or the other way round) looks just like this, so the pairing script is offered here too. */
const LINUX_LINK_TEXT = "Could not connect. Switch the device on and move it closer. Still failing? Run the pairing script:";
function linkFailed(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null;
  return (e?.name === "NetworkError" || /GATT/i.test(e?.message ?? String(err))) && !/adapter/i.test(e?.message ?? "");
}
/** The command the failure card shows (and copies) under the download: bash runs a download, which browsers never save as executable. */
const PAIRING_COMMAND = "bash ~/Downloads/pair-linux.sh";
const isDesktopLinux = (userAgent: string) => /Linux/.test(userAgent) && !/Android|CrOS/.test(userAgent);
/** Pairing is the usual reason this step fails, and it fails either at once (no pairing agent on the computer) or after
 *  PAIRING_SECONDS (nobody answered), so any failure here, not only a long wait, gets the pairing words. */
const PAIRING_SECONDS = 30;
function failedWhilePairing(lastStep: string | undefined): boolean { return !!lastStep && lastStep.startsWith(NOTIFY_STEP); }
function pairingText(userAgent: string): string {
  return isDesktopLinux(userAgent) ? LINUX_PAIRING_TEXT : PAIRING_TEXT;
}

/** After Disconnect, Chrome on Linux leaves the Bluetooth link up (BlueZ keeps it until told), so the device never sees
 *  the page leave. The page cannot end it; this command does, for the device of that name only. null: a name a shell
 *  command cannot hold exactly (none, or with control characters). */
const LINGER_TEXT = "Linux keeps the Bluetooth link open. To close it:";
function disconnectCommand(name: string | null | undefined): string | null {
  if (!name || /[\u0000-\u001f\u007f]/.test(name)) return null;
  const quoted = "'" + name.replace(/'/g, "'\\''") + "'";
  return `bluetoothctl devices Connected | while read -r _ a n; do if [ "$n" = ${quoted} ]; then bluetoothctl disconnect "$a"; fi; done`;
}

export { LINGER_TEXT, disconnectCommand, LINUX_LINK_TEXT, linkFailed, NOTIFY_STEP, PAIRING_SECONDS, PAIRING_TEXT, failedWhilePairing, pairingText, isDesktopLinux, PAIRING_COMMAND, browserLinks, availabilityNotes, describeError, chromiumVersion, MIN_CHROMIUM };
