import test from "node:test";
import assert from "node:assert";
import { stripToText, createRecorder } from "../src/lib/recording.ts";
const bytes = (s: string) => new TextEncoder().encode(s);

test("text export removes colours and cursor codes", () => {
  assert.equal(stripToText("\x1b[31mred\x1b[0m ok\r\n\x1b[2J\x1b[Hnext\r\n"), "red ok\nnext\n");
  assert.equal(stripToText("\x1b]0;title\x07hello\r\n"), "hello\n");
});
test("text export: carriage return overwrites, backspace erases, tabs pad", () => {
  assert.equal(stripToText("10%\r50%\r100%\r\n"), "100%\n");
  assert.equal(stripToText("abc\b\bX\r\n"), "aXc\n");
  assert.equal(stripToText("a\tb\r\n"), "a       b\n");
});
test("text export ends with a newline only when there is text", () => {
  assert.equal(stripToText(""), "");
  assert.equal(stripToText("no newline"), "no newline\n");
});
test("cast: header, then one event per line with seconds, kind and data", () => {
  let t = 1000; const r = createRecorder(() => t);
  r.start({ title: "T", width: 100, height: 30, timestamp: 5 });
  t = 1250; r.out(bytes("hi\r\n")); t = 2000; r.input("ls\r"); r.resize(120, 40); r.marker("reconnected");
  const lines = r.toCast().trim().split("\n").map(l => JSON.parse(l));
  assert.deepEqual(lines[0], { version: 2, width: 100, height: 30, timestamp: 5, title: "T", env: { TERM: "xterm-256color" } });
  assert.deepEqual(lines.slice(1), [[0.25, "o", "hi\r\n"], [1, "i", "ls\r"], [1, "r", "120x40"], [1, "m", "reconnected"]]);
});
test("a character split across two notifications is not lost", () => {
  const r = createRecorder(() => 0); r.start({});
  const e = bytes("é"); r.out(e.slice(0, 1)); r.out(e.slice(1));
  assert.equal(r.toText(), "é\n");
});
test("text export uses only what the device sent", () => {
  const r = createRecorder(() => 0); r.start({}); r.input("secret\r"); r.out(bytes("ok\r\n"));
  assert.equal(r.toText(), "ok\n");
});
test("start() clears the previous session", () => {
  const r = createRecorder(() => 0); r.start({}); r.out(bytes("a")); r.start({});
  assert.equal(r.count, 0);
});
