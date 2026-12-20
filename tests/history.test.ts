import test from "node:test";
import assert from "node:assert";
import { loadHistory, remember, forgetEntry, mergeKnown, type Store } from "../src/lib/history.ts";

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
