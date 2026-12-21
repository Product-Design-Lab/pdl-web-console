import test from "node:test";
import assert from "node:assert";
import { cborEncode, cborDecode, smpFrame, SmpAssembler, SmpClient, SmpError, sameBytes, OP_WRITE, OP_READ, GROUP_IMAGE, GROUP_OS, ID_IMAGE_STATE, ID_IMAGE_UPLOAD, ID_OS_RESET, type SmpPort, type Cbor } from "../src/lib/smp.ts";
import { checkImage, install, finish, upload, sha256 } from "../src/lib/ota.ts";
import { image, simDevice } from "./sim-device.ts";

test("CBOR round trip for the shapes SMP uses", () => {
  const v = { a: 0, b: 23, c: 24, d: 255, e: 256, f: 65536, g: -1, h: -300, s: "héllo", y: new Uint8Array([1, 2, 3]), t: true, f2: false, n: null, l: [1, "x", { k: 2 }] };
  assert.deepEqual(cborDecode(cborEncode(v)), v);
  assert.deepEqual([...cborEncode({ rc: 0 })], [0xa1, 0x62, 0x72, 0x63, 0x00]);
});

test("CBOR with indefinite-length maps and arrays (as Zephyr devices answer)", () => {
  const hex = "bf66696d616765739fbf64736c6f7400677665727369" + "6f6e65312e302e30ffffff";   // {"images":[{"slot":0,"version":"1.0.0"}]}
  assert.deepEqual(cborDecode(Uint8Array.from(hex.match(/../g)!.map(h => parseInt(h, 16)))), { images: [{ slot: 0, version: "1.0.0" }] });
});

test("an SMP frame has the 8-byte header and survives being split over notifications", () => {
  const f = smpFrame(OP_WRITE, GROUP_IMAGE, ID_IMAGE_UPLOAD, 9, { off: 5, data: new Uint8Array(40) });
  assert.deepEqual([...f.slice(0, 8)], [2, 0, 0, f.length - 8, 0, 1, 9, 1]);
  const a = new SmpAssembler();
  assert.equal(a.push(f.slice(0, 5)).length, 0);
  assert.equal(a.push(f.slice(5, 30)).length, 0);
  const out = a.push(f.slice(30));
  assert.equal(out.length, 1);
  assert.equal(out[0].seq, 9); assert.equal(out[0].body.off, 5);
});

test("an image file is recognised by its header and shows its version", () => {
  assert.deepEqual(checkImage(image(100)), { load: null, size: 100, version: "1.2.3+7" });
  assert.equal(checkImage(new Uint8Array(100)), null);
  assert.equal(checkImage(image(100).slice(0, 90)), null);                                // cut off
  assert.equal(checkImage(Uint8Array.from([...image(100), 0, 0])), null);                 // padded
  assert.equal(checkImage(new Uint8Array([1, 2, 3])), null);
});

test("install: uploads in pieces, marks the new image for a test and restarts", async () => {
  const { dev, port } = simDevice();
  const data = image(1000), seen: number[] = [], phases: string[] = [];
  const r = await install(new SmpClient(port, 200), data, { progress: (d, t) => seen.push(Math.round(100 * d / t)), phase: p => phases.push(p), chunk: 256 });
  assert.deepEqual(phases, ["check", "upload", "test", "restart"]);
  assert.ok(sameBytes(dev.buf, data));
  assert.ok(sameBytes(dev.tested!, new Uint8Array(32).fill(2)));
  assert.ok(dev.reset);
  assert.equal(r.version, "2.0.0");
  assert.equal(seen[0], 0); assert.equal(seen.at(-1), 100);
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
});

test("finish confirms an image that runs unconfirmed", async () => {
  const { dev, port } = simDevice();
  const c = new SmpClient(port, 200);
  const r = await install(c, image(500), { progress() {}, chunk: 256 });
  dev.restart();
  assert.deepEqual(await finish(c, r.hash), { state: "confirmed", version: "2.0.0" });
  assert.ok(sameBytes(dev.confirmedHash!, r.hash));
});

test("finish leaves an image alone that confirmed itself", async () => {
  const { dev, port } = simDevice({ confirmedAfter: true });
  const c = new SmpClient(port, 200);
  const r = await install(c, image(500), { progress() {}, chunk: 256 });
  dev.restart();
  assert.deepEqual(await finish(c, r.hash), { state: "already", version: "2.0.0" });
  assert.equal(dev.confirmedHash, null);
});

test("finish says so when the device went back to the old image", async () => {
  const { dev, port } = simDevice({ revert: true });
  const c = new SmpClient(port, 200);
  const r = await install(c, image(500), { progress() {}, chunk: 256 });
  dev.restart();
  assert.deepEqual(await finish(c, r.hash), { state: "reverted", version: "1.0.0" });
});

test("a piece that gets no answer is retried at half the size", async () => {
  const { dev, port } = simDevice({ drop: len => len > 150 });
  const data = image(900);
  await upload(new SmpClient(port, 30), data, { progress() {}, chunk: 256 });
  assert.ok(sameBytes(dev.buf, data));
  assert.ok(Math.max(...dev.sizes.slice(-3)) <= 150);
});

test("an upload resumes where the device says it is", async () => {
  const { dev, port } = simDevice();
  const data = image(600), c = new SmpClient(port, 200);
  dev.received = 0;
  await upload(c, data, { progress() {}, chunk: 200 });
  // second run: the device already has everything it was sent; it answers with its own offset and the loop ends
  assert.equal(dev.received, 600);
});

test("a refusal is explained in plain words and stops the upload", async () => {
  const { port } = simDevice({ rcOnUpload: 16 });   // answered as err: { group: 1, rc: 16 }, as Zephyr's image group does
  await assert.rejects(upload(new SmpClient(port, 200), image(300), { progress() {} }), (e: unknown) => e instanceof SmpError && /Restart the device/.test(e.message));
});

test("stopping aborts between pieces", async () => {
  const { port } = simDevice(); const ac = new AbortController();
  await assert.rejects(upload(new SmpClient(port, 200), image(2000), { progress: d => { if (d > 0) ac.abort(); }, signal: ac.signal, chunk: 64 }), /Stopped by you/);
});

test("sha256 matches the known value", async () => {
  assert.equal(Array.from(await sha256(new TextEncoder().encode("abc")), x => x.toString(16).padStart(2, "0")).join(""), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("a device's version is spelled like the file's", async () => {
  const { deviceVersion } = await import("../src/lib/ota.ts");
  assert.equal(deviceVersion("1.0.0.1797839034"), "1.0.0+1797839034");
  assert.equal(deviceVersion("1.2.3.0"), "1.2.3");
  assert.equal(deviceVersion("1.2.3"), "1.2.3");
});

test("error codes use Zephyr's numbering: a general code at the top, the image group's in err", async () => {
  const { describeRc } = await import("../src/lib/smp.ts");
  assert.match(describeRc(6), /not ready/);                 // MGMT_ERR_EBADSTATE
  assert.match(describeRc(10), /busy/);                     // MGMT_ERR_EBUSY
  assert.match(describeRc(12, true), /could not write/);    // IMG_MGMT_ERR_FLASH_WRITE_FAILED
  assert.match(describeRc(25, true), /other slot/);         // IMG_MGMT_ERR_INVALID_FLASH_ADDRESS
  assert.match(describeRc(99), /code 99/);
});
test("a half answer before a timeout does not spoil the next answer, and an unreadable one fails at once", async () => {
  const { SmpTimeoutError, SmpDecodeError } = await import("../src/lib/smp.ts");
  let n = 0;
  const port: SmpPort = { onNotify: () => {}, async write(b) {
    n++; const whole = smpFrame(b[0] + 1, (b[4] << 8) | b[5], b[7], b[6], { rc: 0, n });
    const bad = whole.slice(0, 9); bad[2] = 0; bad[3] = 1; bad[8] = 0x1f;   // a one-byte body that is not valid CBOR
    queueMicrotask(() => port.onNotify(n === 1 ? whole.slice(0, 5) : n === 2 ? whole : bad));
  } };
  const c = new SmpClient(port, 50);
  await assert.rejects(c.request(OP_READ, GROUP_OS, 0, {}), (e: unknown) => e instanceof SmpTimeoutError);
  assert.equal((await c.request(OP_READ, GROUP_OS, 0, {})).n, 2);
  await assert.rejects(c.request(OP_READ, GROUP_OS, 0, {}), (e: unknown) => e instanceof SmpDecodeError);
});
