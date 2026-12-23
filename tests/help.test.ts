import test from "node:test";
import assert from "node:assert";
import { BLUETOOTH_SETTINGS, NOTIFY_STEP, availabilityNotes, bluetoothOff, bluetoothProblem, describeError, failedWhilePairing, pairingText, isDesktopLinux, PAIRING_COMMAND, linkFailed, LINUX_LINK_TEXT } from "../src/lib/help.ts";
const chrome = (v: string | number) => "Mozilla/5.0 (X11; Linux x86_64) Chrome/" + v + " Safari/537.36";

test("a good Chrome with both APIs has no notes", () => {
  assert.deepEqual(availabilityNotes({ bluetooth: {}, serial: {} }, { ua: chrome(130), platform: "Linux x86_64", secure: true }), []);
});
test("Firefox and Safari are told to use Chrome or Edge", () => {
  const n = availabilityNotes({}, { ua: "Mozilla/5.0 Firefox/120.0", platform: "Linux", secure: true });
  assert.equal(n.length, 1); assert.match(n[0], /Chrome or Edge/);
});
test("an old Chrome is told to update", () => {
  assert.match(availabilityNotes({ bluetooth: {}, serial: {} }, { ua: chrome(100), platform: "MacIntel", secure: true })[0], /out of date.*110/);
});
test("Chrome on Linux without Web Bluetooth gets the setting and its clip, not the words", () => {
  assert.ok(bluetoothOff({}, { ua: chrome(130), secure: true }));
  assert.deepEqual(bluetoothProblem({}, { ua: chrome(130), secure: true }), { title: "Bluetooth is off in Chrome", text: "Open this address, choose Enabled, then Relaunch at the bottom:", setting: "chrome" });
});
test("Edge on Linux gets its own setting: it has none named for Bluetooth, and its button says Restart", () => {
  const edge = chrome("130.0.0.0") + " Edg/130.0.0.0";
  assert.deepEqual(bluetoothProblem({}, { ua: edge, secure: true }), { title: "Bluetooth is off in Edge", text: "Open this address, choose Enabled, then Restart at the bottom:", setting: "edge" });
  assert.equal(BLUETOOTH_SETTINGS.edge.address, "edge://flags/#enable-experimental-web-platform-features");
  assert.equal(bluetoothProblem({}, { ua: "Mozilla/5.0 (Windows NT 10.0) Chrome/130 Edg/130.0.0.0", secure: true })!.setting, null);   // on by default there
});
test("the setting is not offered where it would not help", () => {
  assert.ok(!bluetoothOff({ bluetooth: {} }, { ua: chrome(130), secure: true }));   // already on
  assert.ok(!bluetoothOff({}, { ua: chrome(130), secure: false }));                 // hidden because the page is not secure
  assert.ok(!bluetoothOff({}, { ua: chrome(100), secure: true }));                  // too old: update first
  for (const ua of ["Mozilla/5.0 (Windows NT 10.0) Chrome/130", "Mozilla/5.0 (Linux; Android 14) Chrome/130", "Mozilla/5.0 (X11; CrOS x86_64) Chrome/130", "Mozilla/5.0 (X11; Linux x86_64) Firefox/120.0"]) assert.ok(!bluetoothOff({}, { ua, secure: true }), ua);
});
test("no Bluetooth is said when it is clicked, not on the first screen, and only where nothing else says why", () => {
  const windows = "Mozilla/5.0 (Windows NT 10.0) Chrome/130";
  for (const ua of [windows, chrome(130)]) assert.deepEqual(availabilityNotes({ serial: {} }, { ua, secure: true }), []);
  const p = bluetoothProblem({}, { ua: windows, secure: true })!; assert.match(p.title, /not available/); assert.equal(p.setting, null);
  assert.equal(bluetoothProblem({ bluetooth: {} }, { ua: windows, secure: true }), null);
  assert.equal(bluetoothProblem({}, { ua: windows, secure: false }), null);
  assert.equal(bluetoothProblem({}, { ua: "Mozilla/5.0 (Windows NT 10.0) Chrome/100", secure: true }), null);
  assert.equal(bluetoothProblem({}, { ua: "Mozilla/5.0 Firefox/120.0", secure: true }), null);
});
test("cancelling a picker is quiet", () => {
  assert.equal(describeError({ name: "NotFoundError", message: "User cancelled the requestDevice() chooser." }, "ble").quiet, true);
  assert.equal(describeError({ name: "NotFoundError", message: "No port selected by the user." }, "serial").quiet, true);
});
test("a device without a console service says so", () => {
  assert.match(describeError({ name: "NotFoundError", message: "No Services matching UUID 6e40 found in Device." }, "ble").text, /does not offer a console/);
});
test("Bluetooth switched off says so", () => {
  assert.match(describeError({ name: "NotFoundError", message: "Bluetooth adapter not available." }, "ble").text, /switched off/);
});
test("a busy serial port says what to close", () => {
  assert.match(describeError({ name: "NetworkError", message: "Failed to open serial port." }, "serial").text, /in use/);
});

test("an unsupported or old browser gets the Chrome and Edge download pages", async () => {
  const { browserLinks } = await import("../src/lib/help.ts");
  const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0";
  const links = browserLinks(firefox);
  assert.deepEqual(links.map(l => l.label), ["Chrome", "Edge"]);
  assert.ok(links.every(l => l.href.startsWith("https://")));
  assert.equal(browserLinks("Mozilla/5.0 Chrome/90.0 Safari/537.36").length, 2);   // too old
  assert.equal(browserLinks("Mozilla/5.0 Chrome/126.0 Safari/537.36").length, 0);  // fine
  assert.equal(browserLinks(undefined).length, 2);
});
test("any failure while turning on notifications is a pairing problem, at once or after a wait", () => {
  assert.equal(failedWhilePairing(NOTIFY_STEP + " so the device can send text…"), true);
  assert.equal(failedWhilePairing("Looking for the console service…"), false);
  assert.equal(failedWhilePairing(undefined), false);
});
test("the pairing words say what to do, and Linux gets the helper", () => {
  assert.match(pairingText("Mozilla/5.0 (X11; Linux x86_64) Chrome/130"), /pairing script/);
  assert.doesNotMatch(pairingText("Mozilla/5.0 (Windows NT 10.0) Chrome/130"), /Linux/);
  assert.doesNotMatch(pairingText("Mozilla/5.0 (Linux; Android 14) Chrome/130"), /pairing script/);
  assert.equal(isDesktopLinux("Mozilla/5.0 (X11; Linux x86_64) Chrome/130"), true);
  assert.equal(isDesktopLinux("Mozilla/5.0 (X11; CrOS x86_64) Chrome/130"), false);
  assert.equal(PAIRING_COMMAND, "bash ~/Downloads/pair-linux.sh");   // bash, so the download needs no chmod
  assert.equal(pairingText("Mozilla/5.0 (X11; Linux x86_64) Chrome/130").match(/No prompt\?/g)?.length, 1);   // the Linux words replace the general advice, not add to it
});
test("on Linux a link that will not open also offers the pairing script: an old pairing on one side looks like this", () => {
  assert.equal(linkFailed({ name: "NetworkError", message: "Connection attempt failed." }), true);
  assert.equal(linkFailed({ name: "NetworkError", message: "GATT Server is disconnected. Cannot retrieve services." }), true);
  assert.equal(linkFailed({ name: "NotFoundError", message: "Bluetooth adapter not available." }), false);
  assert.equal(linkFailed({ name: "NotFoundError", message: "User cancelled the requestDevice() chooser." }), false);
  assert.match(LINUX_LINK_TEXT, /pairing script:$/);
});

/* The command shown after Disconnect on Linux, run in bash against a stand-in bluetoothctl that lists three connected
 * devices and records what it is asked to disconnect: only the device of exactly that name goes. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disconnectCommand } from "../src/lib/help.ts";
function runDisconnect(name: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), "disc-")), log = join(dir, "log");
  writeFileSync(join(dir, "bluetoothctl"), `#!/bin/sh
if [ "$1 $2" = "devices Connected" ]; then
  printf 'Device AA:AA:AA:AA:AA:01 Test device\\nDevice AA:AA:AA:AA:AA:02 Test device 2\\nDevice AA:AA:AA:AA:AA:03 It'"'"'s "odd" $x\\n'
else echo "$@" >> "${log}"; fi
`);
  chmodSync(join(dir, "bluetoothctl"), 0o755);
  try {
    execFileSync("bash", ["-c", disconnectCommand(name)!], { env: { ...process.env, PATH: dir + ":" + process.env.PATH } });
    return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
test("the disconnect command ends the link of that name only, whatever the name holds", { skip: process.platform === "win32" }, () => {
  assert.deepEqual(runDisconnect("Test device"), ["disconnect AA:AA:AA:AA:AA:01"]);
  assert.deepEqual(runDisconnect("Test device 2"), ["disconnect AA:AA:AA:AA:AA:02"]);
  assert.deepEqual(runDisconnect(`It's "odd" $x`), ["disconnect AA:AA:AA:AA:AA:03"]);
  assert.deepEqual(runDisconnect("Test"), []);
  assert.deepEqual(runDisconnect("Other device"), []);
});
test("no disconnect command for a device with no name or a name a command cannot hold", () => {
  assert.equal(disconnectCommand(null), null);
  assert.equal(disconnectCommand(""), null);
  assert.equal(disconnectCommand("bad\nname"), null);
  assert.match(disconnectCommand("Test device")!, /^bluetoothctl devices Connected \| /);
});
