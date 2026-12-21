import test from "node:test";
import assert from "node:assert";
import { restartHint, errorState, revertedState, isBusy, takesFile, ProgressMeter } from "../src/lib/updatecard.ts";
import { NotBackError, NoRestartError } from "../src/lib/update.ts";

test("the restart hint appears after 45 seconds", () => {
  assert.equal(restartHint(44), ""); assert.match(restartHint(45), /Still waiting/); assert.doesNotMatch(restartHint(45), /switch/i);   // nothing that assumes how a device powers on
});
test("a dropped link says nothing was installed and offers to retry", () => {
  const e = errorState(new Error("GATT Server is disconnected. Cannot perform GATT operations."), false);
  assert.deepEqual([e.title, e.action], ["Update stopped", "retry"]); assert.match(e.text, /Nothing was installed/);
});
test("a refusal offers another file, with the device's own words", () => {
  const e = errorState(new Error("The image does not match this device."), true);
  assert.deepEqual([e.title, e.action, e.text], ["Update refused", "choose", "The image does not match this device."]);
});
test("a device that is not back, or did not restart, offers to try again; the words do not decide it", () => {
  assert.deepEqual([errorState(new NotBackError(), false).title, errorState(new NotBackError(), false).action], ["Device not back", "retry"]);
  assert.equal(errorState(new NoRestartError(), false).title, "Device did not restart");
  assert.equal(errorState(new Error("The device has not come back yet."), false).title, "Update stopped");   // same words, not the error kind
});
test("went back names the old version", () => assert.equal(revertedState("1.2.0").title, "Went back to 1.2.0"));
test("only sending and restarting are busy", () => {
  assert.equal(isBusy({ kind: "choose" }), false); assert.equal(isBusy(null), false);
  assert.equal(isBusy({ kind: "restarting", seconds: 1, step: "waiting" }), true);
});
test("a dropped file goes to the card only while it asks for one", () => {
  assert.equal(takesFile({ kind: "choose" }), true);
  assert.equal(takesFile({ kind: "ready", name: "a", version: "1", size: "1 KB", mixed: false }), true);
  assert.equal(takesFile({ kind: "error", title: "x", text: "y", action: "choose" }), true);
  assert.equal(takesFile({ kind: "error", title: "x", text: "y", action: "retry" }), false);
  assert.equal(takesFile({ kind: "sending", name: "a", pct: 1, sent: "", total: "", left: "" }), false);
  assert.equal(takesFile(null), false);
});
test("progress redraws at most every 250 ms, and always at the end", () => {
  const m = new ProgressMeter(0); let draws = 0;
  for (let t = 0; t <= 2000; t += 55) if (m.next(t * 3.4, 100000, t)) draws++;   // a chunk every 55 ms, as on a real board
  assert.ok(draws <= 9 && draws >= 7, "draws " + draws);
  assert.deepEqual(m.next(100000, 100000, 2010), { pct: 100, left: "" });
});
test("time left uses the recent speed and changes at most once a second", () => {
  const m = new ProgressMeter(0), seen = new Set<string>(); let changes = 0, last = "";
  for (let t = 0; t <= 20000; t += 55) { const r = m.next(t * 3.4, 300000, t); if (r && r.left !== last) { changes++; last = r.left; seen.add(r.left); } }
  assert.ok(changes <= 20, "changes " + changes);
  assert.ok(seen.has("about 1 min left"), [...seen].join(" / "));   // 232 KB left at 3.4 KB/s
  const slow = new ProgressMeter(0);   // the speed halves: within the 10 s window the estimate follows it
  let r; for (let t = 0; t <= 30000; t += 55) r = slow.next(t < 10000 ? t * 3.4 : 34000 + (t - 10000) * 1.7, 300000, t) ?? r;
  assert.equal(r!.left, "about 2 min left");   // 232 KB left at 1.7 KB/s
});

test("the ready card notes a version that is not newer than the device's", async () => {
  const { versionNote, compareVersions } = await import("../src/lib/updatecard.ts");
  assert.equal(versionNote("1.0.1+20", "1.0.0+99"), "");
  assert.equal(versionNote("1.0.0+5", "1.0.0+5"), "The device already runs this version");
  assert.equal(versionNote("1.0.0+4", "1.0.0+5"), "This is older than the version on the device");
  assert.equal(versionNote("1.2.0", null), "");
  assert.equal(compareVersions("1.10.0", "1.9.0"), 1);
});
