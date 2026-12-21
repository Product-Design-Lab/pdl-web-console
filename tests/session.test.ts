import test from "node:test";
import assert from "node:assert";
import { statusView, SAVE_CHOICES, THEME_CHOICES, savedMessage, connectionDetails, deviceRows, formatDuration, terminalReading } from "../src/lib/session.ts";

test("status says what it is in words and with a mark that is not a colour", () => {
  assert.deepEqual(statusView("connected", "ble"), { label: "Connected", mark: "" });
  assert.deepEqual(statusView("connected", "usb"), { label: "Connected", mark: "" });
  assert.equal(statusView("lost", "ble").mark, "");   // red symbol plus the words, no extra "!"
  assert.equal(statusView("idle", null).label, "Not connected");
  const marks = (["idle", "connecting", "connected", "lost", "replay"] as const).map(s => statusView(s, "ble").mark);
  assert.equal(new Set(marks.filter(Boolean)).size, 2);   // idle and connecting have their own mark; connected, lost and replay show a drawn symbol (and lost is in words, in red)
});
test("save choices carry the required names, and both announce success", () => {
  assert.deepEqual(SAVE_CHOICES.map(c => c.label), ["Save recording as .cast", "Save plain-text transcript"]);
  assert.equal(savedMessage("cast"), "Recording saved");
  assert.equal(savedMessage("text"), "Text transcript saved");
});
test("the theme choices are the four expected, once each", () => {
  assert.deepEqual(THEME_CHOICES.map(c => c.id), ["system", "light", "dark", "aubergine"]);
});
test("connection details show only what is known", () => {
  const base = { transport: "ble" as const, name: "Probe 7", signalDbm: null, connectedAt: null, lastActivityAt: null, bytesIn: 0, bytesOut: 0, now: 100_000 };
  assert.deepEqual(connectionDetails(base), [["Connection", "Bluetooth"], ["Device", "Probe 7"]]);
  const full = connectionDetails({ ...base, signalDbm: -65, connectedAt: 40_000, lastActivityAt: 97_000, bytesIn: 2048, bytesOut: 12 });
  assert.deepEqual(full.map(r => r[0]), ["Connection", "Device", "Signal", "Connected for", "Last activity", "Data"]);
  assert.equal(full[3][1], "1 min 0 s");
  assert.equal(full[4][1], "3 s ago");
  assert.match(full[5][1], /↓ 2\.0 KB +↑ 12 B/);
  const usb = connectionDetails({ ...base, transport: "usb" });
  assert.ok(!usb.some(r => r[0] === "Signal"));   // USB has no signal row at all
});
test("durations", () => { assert.equal(formatDuration(5), "5 s"); assert.equal(formatDuration(3725), "1 h 2 min"); assert.equal(formatDuration(-3), "0 s"); });
test("device rows are labelled as the device reports them, and only what it reports", () => {
  assert.deepEqual(deviceRows({ manufacturer: "Product Design Lab", model: "Demo device", firmware: "firmware 1.0.0" }, "Demo device"),
    [["Name", "Demo device"], ["Manufacturer", "Product Design Lab"], ["Model", "Demo device"], ["Firmware", "1.0.0"]]);
  assert.deepEqual(deviceRows({}, "x"), [["Name", "x"]]);
});
test("terminal reading: normal output is read out, the live dashboard is described instead", () => {
  assert.equal(terminalReading(false).screenReaderMode, true);
  const dash = terminalReading(true);
  assert.equal(dash.screenReaderMode, false);
  assert.match(dash.label, /Live dashboard/);
  assert.match(dash.label, /Control C/);
});
