import test from "node:test";
import assert from "node:assert";
import { parseCast, formatTime, createReplay, type Sink } from "../src/lib/replay.ts";

const cast = (events: unknown[], head: object = { version: 2, width: 100, height: 30 }) =>
  [JSON.stringify(head), ...events.map(e => JSON.stringify(e))].join("\n") + "\n";

function fakeSink() {
  const log: string[] = [];
  const sink: Sink = {
    write: t => log.push("w:" + t), reset: () => log.push("reset"),
    resize: (c, r) => log.push(`size:${c}x${r}`), marker: t => log.push("m:" + t),
  };
  return { sink, log };
}

test("parseCast reads the header, the events and the duration", () => {
  const c = parseCast(cast([[0.5, "o", "a"], [2, "i", "x"], [1, "o", "b"]]));
  assert.equal(c.width, 100); assert.equal(c.height, 30);
  assert.deepEqual(c.events.map(e => e[0]), [0.5, 1, 2]);   // sorted by time
  assert.equal(c.duration, 2);
});

test("parseCast refuses a file that is not a recording, in plain words", () => {
  assert.throws(() => parseCast("hello world"), /not a recording/);
  assert.throws(() => parseCast(cast([], { version: 1 })), /not a recording/);
  assert.throws(() => parseCast(""), /not a recording/);
});

test("parseCast skips damaged lines and takes defaults for a missing size", () => {
  const c = parseCast('{"version":2}\n[1,"o","ok"]\nnot json\n[2,"o",5]\n[-1,"o","neg"]\n');
  assert.equal(c.width, 80); assert.equal(c.height, 24);
  assert.equal(c.events.length, 1);
});

test("an empty recording has zero length", () => { assert.equal(parseCast(cast([])).duration, 0); });

test("formatTime: minutes and seconds, hours when needed", () => {
  assert.equal(formatTime(0), "0:00"); assert.equal(formatTime(83.9), "1:23"); assert.equal(formatTime(3725), "1:02:05"); assert.equal(formatTime(-4), "0:00");
});

test("seek redraws from a blank screen up to the time, in one write", () => {
  const { sink, log } = fakeSink();
  const r = createReplay(parseCast(cast([[1, "o", "a"], [2, "o", "b"], [3, "o", "c"]])), sink);
  r.seek(2);
  assert.deepEqual(log, ["reset", "size:100x30", "w:ab", "m:"]);
  assert.equal(r.position, 2);
});

test("advance draws only the events passed, then reports the end", () => {
  const { sink, log } = fakeSink();
  const r = createReplay(parseCast(cast([[1, "o", "a"], [2, "o", "b"]])), sink);
  r.seek(0); log.length = 0;
  assert.equal(r.advance(0.5), false); assert.deepEqual(log, []);
  assert.equal(r.advance(0.6), false); assert.deepEqual(log, ["w:a"]);
  assert.equal(r.advance(5), true); assert.deepEqual(log, ["w:a", "w:b"]);
  assert.equal(r.position, 2);
});

test("seeking backwards then playing does not draw events twice", () => {
  const { sink, log } = fakeSink();
  const r = createReplay(parseCast(cast([[1, "o", "a"], [2, "o", "b"]])), sink);
  r.seek(2); r.seek(1); log.length = 0;
  r.advance(0.5); assert.deepEqual(log, []);
  r.advance(0.6); assert.deepEqual(log, ["w:b"]);
});

test("resize events change the size at their place, markers show the latest one", () => {
  const { sink, log } = fakeSink();
  const r = createReplay(parseCast(cast([[1, "o", "a"], [2, "r", "50x10"], [3, "o", "b"], [4, "m", "connection lost"]])), sink);
  r.seek(4);
  assert.deepEqual(log, ["reset", "size:100x30", "w:a", "size:50x10", "w:b", "m:connection lost"]);
});

test("seek is clamped to the recording", () => {
  const { sink } = fakeSink();
  const r = createReplay(parseCast(cast([[1, "o", "a"]])), sink);
  r.seek(99); assert.equal(r.position, 1); r.seek(-5); assert.equal(r.position, 0);
});
