import test from "node:test";
import assert from "node:assert";
import { loadHistory, remember, forgetEntry, mergeKnown, rowDetail, type Store } from "../src/lib/history.ts";

const memory = (): Store & { data: Record<string, string> } => {
  const data: Record<string, string> = {};
  return { data, getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};

test("a connection is remembered, newest first, once per device", () => {
  const s = memory();
  remember(s, { id: "a", name: "Alpha" }, 1);
  remember(s, { id: "b", name: "Beta" }, 2);
  remember(s, { id: "a", name: "Alpha 2" }, 3);
  assert.deepEqual(loadHistory(s).map(e => [e.id, e.name]), [["a", "Alpha 2"], ["b", "Beta"]]);
});
test("a nameless device is not remembered; the list is capped", () => {
  const s = memory();
  remember(s, { id: "x", name: "" });
  assert.equal(loadHistory(s).length, 0);
  for (let i = 0; i < 12; i++) remember(s, { id: "d" + i, name: "D" + i }, i);
  assert.equal(loadHistory(s).length, 8);
  assert.equal(loadHistory(s)[0].id, "d11");
});
test("damaged storage reads as empty", () => {
  const s = memory(); s.data.bleHistory = "{not json"; assert.deepEqual(loadHistory(s), []);
  s.data.bleHistory = JSON.stringify([{ id: 1 }, { id: "ok", name: "N", at: 5 }]); assert.equal(loadHistory(s).length, 1);
});
test("forgetting removes one device", () => {
  const s = memory(); remember(s, { id: "a", name: "A" }, 1); remember(s, { id: "b", name: "B" }, 2);
  forgetEntry(s, "a"); assert.deepEqual(loadHistory(s).map(e => e.id), ["b"]);
});
test("merge: remembered by the browser means direct; history only means through the list; nameless dropped", () => {
  const m = mergeKnown([{ id: "a", name: "A", at: 5 }, { id: "b", name: "B", at: 9 }], [{ id: "a", name: "A" }, { id: "c", name: "C" }, { id: "d", name: "" }]);
  assert.deepEqual(m.map(e => [e.id, e.direct]), [["b", false], ["a", true], ["c", true]]);
});

test("one device that came back under a new browser id is one row, once its serial number is known", () => {
  const s = memory();
  remember(s, { id: "old", name: "Board", serial: "SN1" }, 1);
  remember(s, { id: "new", name: "Board", serial: "SN1" }, 2);
  assert.deepEqual(loadHistory(s).map(e => e.id), ["new"]);
});
test("two devices of one name stay apart when their serial numbers differ, and without a serial nothing is merged", () => {
  const s = memory();
  remember(s, { id: "a", name: "Board", serial: "SN1" }, 1);
  remember(s, { id: "b", name: "Board", serial: "SN2" }, 2);
  remember(s, { id: "c", name: "Board" }, 3);
  assert.deepEqual(loadHistory(s).map(e => e.id), ["c", "b", "a"]);
});
test("a reconnect without the serial keeps the one already known", () => {
  const s = memory();
  remember(s, { id: "a", name: "Board", serial: "SN1" }, 1);
  remember(s, { id: "a", name: "Board" }, 2);
  assert.equal(loadHistory(s)[0].serial, "SN1");
});
test("rows only this page remembers are dropped after 90 days unused", () => {
  const s = memory(), day = 864e5;
  remember(s, { id: "old", name: "Old" }, 0);
  remember(s, { id: "new", name: "New" }, 91 * day);
  assert.deepEqual(loadHistory(s).map(e => e.id), ["new"]);
});
test("the merged list keeps the row the browser can reach when one device has two ids", () => {
  const rows = mergeKnown([{ id: "new", name: "Board", at: 5, serial: "SN1" }, { id: "old", name: "Board", at: 2, serial: "SN1" }], [{ id: "old", name: "Board" }]);
  assert.deepEqual(rows.map(r => [r.id, r.direct, r.at]), [["old", true, 5]]);
});
test("a row says its serial number and when it was last used", () => {
  const now = new Date(2026, 5, 10, 15, 0).getTime();
  assert.match(rowDetail({ serial: "0042", at: new Date(2026, 5, 10, 14, 2).getTime() }, now), /^SN 0042 · today \d/);
  assert.match(rowDetail({ at: new Date(2026, 5, 9, 9, 0).getTime() }, now), /^yesterday /);
  assert.equal(rowDetail({ at: new Date(2026, 5, 6).getTime() }, now), "4 days ago");
  assert.equal(rowDetail({ at: 0 }, now), "");
});
