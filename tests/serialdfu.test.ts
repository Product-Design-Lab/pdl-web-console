import test from "node:test";
import assert from "node:assert";
import { hciFrame, packets, serialInstall, eraseMs, readAcks, NoBootloaderError, BrokenOffError, PACKET } from "../src/lib/serialdfu.ts";
import { readLegacyPackage } from "../src/lib/legacydfu.ts";
import { simSerialBootloader } from "./sim-serial-dfu.ts";
import { appImage, legacyZip } from "./sim-legacy-dfu.ts";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const pkgOf = async (app: Uint8Array) => (await readLegacyPackage({ name: "update.zip", bytes: legacyZip(app) }))!;
const fast = { sleep: async () => {}, ackTimeoutMs: 200 };

/* made with adafruit-nrfutil's own helper functions (slip_parts_to_four_bytes, calc_crc16, slip_encode_esc_chars) */
const REF = { start: "c0d14e01e003000000040000000000000000000000149c0500908cc0", data: "c0c74e20cb04000000dbdce50a2f54799ec3e80d32577ca1c6eb10355a7fa4c9ee13385d82a7ccf1163b6085aacff4193e6388add2f71c41668bb0d5fa1f44698eb3d8fd22476c91b6dbdd00254a6f94b9de03284d7297bce1062b50759abfe4092e53789dc2e70c31567ba0c5ea0f34597ea3c8ed12375c81a6cbf0153a5f84a9cef3183d6287acd1f61b40658aafd4f91e43688db2d7fc21466b90b5daff24496e93b8dd02274c7196bbe0052a4f7499bee3082d52779cc1e60b30557a9fc4e90e33587da2c7ec11365b80a5caef14395e83a8cdf2173c6186abd0f51a3f6489aed3f81d42678cb1d6fb20456a8fb4d9fe23486d92b7dc01264b7095badf04294e7398bde2072c51769bdbdce50a2f54799ec3e80d32577ca1c6eb10355a7fa4c9ee13385d82a7ccf1163b6085aacff4193e6388add2f71c41668bb0d5fa1f44698eb3d8fd22476c91b6dbdd00254a6f94b9de03284d7297bce1062b50759abfe4092e53789dc2e70c31567ba0c5ea0f34597ea3c8ed12375c81a6cbf0153a5f84a9cef3183d6287acd1f61b40658aafd4f91e43688db2d7fc21466b90b5daff24496e93b8dd02274c7196bbe0052a4f7499bee3082d52779cc1e60b30557a9fc4e90e33587da2c7ec11365b80a5caef14395e83a8cdf2173c6186abd0f51a3f6489aed3f81d42678cb1d6fb20456a8fb4d9fe23486d92b7dc01264b7095badf04294e7398bde2072c51769b9e68c0", stop: "c0c84e00ea05000000360ac0" };

test("frames are byte for byte what adafruit-nrfutil sends (header, CRC-16, escapes)", () => {
  assert.equal(hex(hciFrame(1, Uint8Array.from([3, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x14, 0x9c, 0x05, 0]))), REF.start);
  assert.equal(hex(hciFrame(7, Uint8Array.from([4, 0, 0, 0, ...Array.from({ length: 512 }, (_, i) => (i * 37 + 0xc0) & 255)]))), REF.data);
  assert.equal(hex(hciFrame(0, Uint8Array.from([5, 0, 0, 0]))), REF.stop);
});

test("the packets: start with the application size, the init packet padded, 512-byte data, stop", async () => {
  const app = appImage(1300), list = packets(await pkgOf(app));
  assert.equal(list.length, 2 + 3 + 1);
  assert.deepEqual([...list[0]], [3, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1300 & 255, 1300 >> 8, 0, 0]);
  assert.equal(list[1][0], PACKET.INIT); assert.deepEqual([...list[1].slice(-2)], [0, 0]);
  assert.deepEqual(list.slice(2, 5).map(p => p.length - 4), [512, 512, 276]);
  assert.deepEqual([...list[5]], [5, 0, 0, 0]);
});

test("an update reaches the bootloader whole, every frame checks out, packet numbers wrap at 8", async () => {
  const app = appImage(9000), { dev, port } = simSerialBootloader(), phases: string[] = [], seen: number[] = [];
  await serialInstall(port, await pkgOf(app), { ...fast, progress: d => seen.push(d), phase: p => phases.push(p) });
  assert.deepEqual(dev.bad, []);
  assert.equal(dev.size, app.length);
  assert.deepEqual(new Uint8Array(dev.image), app);
  assert.ok(dev.stopped);
  assert.deepEqual(dev.packets.slice(0, 10).map(p => p.seq), [1, 2, 3, 4, 5, 6, 7, 0, 1, 2]);
  assert.deepEqual(phases, ["erase", "send", "check"]);
  assert.equal(seen.at(-1), app.length);
});

test("an answer that arrives in pieces still counts as one", async () => {
  const app = appImage(3000), { dev, port } = simSerialBootloader({ chunks: 3 });
  await serialInstall(port, await pkgOf(app), { ...fast, progress: () => {} });
  assert.ok(dev.stopped); assert.deepEqual(new Uint8Array(dev.image), app);
});

test("the waits: an erase for the image size before the init packet, a page write after every 8 packets", async () => {
  const app = appImage(20 * 512), { port } = simSerialBootloader(), waits: number[] = [];
  await serialInstall(port, await pkgOf(app), { ackTimeoutMs: 200, sleep: async ms => { waits.push(ms); }, progress: () => {} });
  assert.equal(waits[0], eraseMs(app.length));
  assert.equal(waits.length, 1 + 3 + 1);   // erase, after packets 1, 9 and 17, before stop
  assert.ok(eraseMs(367_636) > 8000 && eraseMs(367_636) < 8300, "about 8 s for a 360 KB image");
  assert.equal(eraseMs(100), 500);
});

test("a port with no bootloader on it: one packet, then plain words, nothing more sent", async () => {
  const { dev, port } = simSerialBootloader({ silent: true });
  await assert.rejects(serialInstall(port, await pkgOf(appImage(2000)), { ...fast, progress: () => {} }), NoBootloaderError);
  assert.equal(dev.writes, 1);
});

test("a bootloader that stops answering mid-way ends the update with words", async () => {
  const { dev, port } = simSerialBootloader({ stopAnsweringAfter: 4 });
  await assert.rejects(serialInstall(port, await pkgOf(appImage(5000)), { ...fast, progress: () => {} }), /stopped answering/);
  assert.ok(!dev.stopped);
});

test("Stop ends the update before the next packet", async () => {
  const { dev, port } = simSerialBootloader(), ab = new AbortController();
  await assert.rejects(serialInstall(port, await pkgOf(appImage(20_000)), { ...fast, signal: ab.signal, progress: d => { if (d >= 2048) ab.abort(); } }), (e: Error) => e.name === "AbortError");
  assert.ok(!dev.stopped); assert.ok(dev.image.length < 20_000);
});

test("sending again after Stop: the bootloader still holds the broken-off update, so it is refused, never reported as sent", async () => {
  const { dev, port } = simSerialBootloader(), ab = new AbortController(), pkg = await pkgOf(appImage(20_000));
  await assert.rejects(serialInstall(port, pkg, { ...fast, signal: ab.signal, progress: d => { if (d >= 5120) ab.abort(); } }), (e: Error) => e.name === "AbortError");
  const held = dev.image.length;
  await assert.rejects(serialInstall(port, pkg, { ...fast, progress: () => {} }), BrokenOffError);
  assert.equal(dev.discarded, 1); assert.equal(dev.image.length, held); assert.ok(!dev.stopped);
});

test("an acknowledgement that names another packet mid-way ends the update", async () => {
  const { dev, port } = simSerialBootloader({ staleAnswerAt: 6 });
  await assert.rejects(serialInstall(port, await pkgOf(appImage(9000)), { ...fast, progress: () => {} }), /did not take a part/);
  assert.equal(dev.packets.length, 6); assert.ok(!dev.stopped);
});

test("acknowledgements are read out of whatever else is on the port", () => {
  const ack = (n: number) => [0xc0, n << 3, 0, 0, (~(n << 3) + 1) & 255, 0xc0];
  assert.deepEqual(readAcks([...ack(2), ...ack(3)]), { acks: [2, 3], rest: [] });
  assert.deepEqual(readAcks([0x41, 0xc0, 0x42, ...ack(0)]), { acks: [0], rest: [] });
  assert.deepEqual(readAcks([...ack(5), 0xc0, 0x08]), { acks: [5], rest: [0xc0, 0x08] });
  assert.deepEqual(readAcks([0xc0, 0x10, 0, 0, 0, 0xc0]).acks, []);   // wrong checksum
});
