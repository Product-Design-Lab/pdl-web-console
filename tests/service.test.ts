import test from "node:test";
import assert from "node:assert";
import { parseUuid, servicesFromAddress, loadServices, saveService, consoleChannels, serviceAdvice, NoConsoleError } from "../src/lib/service.ts";

const FFE0 = "0000ffe0-0000-1000-8000-00805f9b34fb", OWN = "3f1c0010-7a52-4c1e-8d3b-5b0e6a9d2c41";
test("a UUID is taken in the usual ways to write one, and nothing else is", () => {
  for (const t of ["ffe0", " 0xFFE0 ", "0000ffe0", FFE0, FFE0.toUpperCase(), "{" + FFE0 + "}", FFE0.replaceAll("-", "")]) assert.equal(parseUuid(t), FFE0, t);
  assert.equal(parseUuid(OWN), OWN);
  for (const t of ["", "hello", "ffe", "ffe00", OWN + "0", OWN.slice(1), "g" + OWN.slice(1)]) assert.equal(parseUuid(t), null, t);
});
test("the embedding website names services in the address", () => {
  assert.deepEqual(servicesFromAddress("?service=ffe0&service=" + OWN), { services: [FFE0, OWN], invalid: false });
  assert.deepEqual(servicesFromAddress("?service=nope&service=ffe0"), { services: [FFE0], invalid: true });
  assert.deepEqual(servicesFromAddress(""), { services: [], invalid: false });
});
test("services that worked are kept, newest first, once each; damaged storage reads as empty", () => {
  const data: Record<string, string> = {}, s = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
  saveService(s, FFE0); saveService(s, OWN); saveService(s, FFE0);
  assert.deepEqual(loadServices(s), [FFE0, OWN]);
  data.bleServices = "{"; assert.deepEqual(loadServices(s), []);
  data.bleServices = JSON.stringify([1, "x", "ffe0"]); assert.deepEqual(loadServices(s), [FFE0]);
});
test("the two channels are told apart by what they can do", () => {
  const c = (id: string, ...p: string[]) => ({ id, properties: Object.fromEntries(p.map(k => [k, true])) });
  const ids = (r: ReturnType<typeof consoleChannels<ReturnType<typeof c>>>) => r && [r.rx.id, r.tx.id];
  assert.deepEqual(ids(consoleChannels([c("in", "write", "writeWithoutResponse"), c("out", "notify")])), ["in", "out"]);
  assert.deepEqual(ids(consoleChannels([c("both", "notify", "writeWithoutResponse")])), ["both", "both"], "one characteristic for both ways");
  assert.deepEqual(ids(consoleChannels([c("both", "notify", "write"), c("in", "write")])), ["in", "both"]);
  assert.deepEqual(ids(consoleChannels([c("out", "indicate"), c("in", "write")])), ["in", "out"]);
  assert.equal(consoleChannels([c("out", "notify"), c("read", "read")]), null);
});
test("what the failure card says fits why there was no console", () => {
  assert.match(serviceAdvice(new NoConsoleError([], []), null).text, /Enter the UUID/);
  assert.match(serviceAdvice(new NoConsoleError([], []), FFE0).text, /no service with this UUID/);
  assert.match(serviceAdvice(new NoConsoleError([], [FFE0]), FFE0).text, /cannot both send and receive/);
  assert.deepEqual(serviceAdvice(new NoConsoleError([OWN], []), null), { text: "Chrome needs you to choose the device once more to use this service.", value: OWN });
});
