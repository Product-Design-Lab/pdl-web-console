import test from "node:test";
import assert from "node:assert";
import { crc16, readLegacyPackage, legacyInstall, legacyReset, StaleSessionError, LegacyRefusedError, OP } from "../src/lib/legacydfu.ts";
import { simBootloader, appImage, initPacket, legacyZip } from "./sim-legacy-dfu.ts";
import { zip } from "./make-zip.ts";

const pkgOf = async (bytes: Uint8Array) => (await readLegacyPackage({ name: "update.zip", bytes }))!;

test("CRC-16 is the one the legacy init packet carries (CRC-16/CCITT-FALSE)", () => {
  assert.equal(crc16(new TextEncoder().encode("123456789")), 0x29b1);
});

test("a legacy package gives its application image and init packet", async () => {
  const app = appImage(5000), p = await pkgOf(legacyZip(app));
  assert.deepEqual(p.app, app); assert.deepEqual(p.init, initPacket(app)); assert.equal(p.name, "update.zip");
});

test("not a legacy package: another zip, an image file", async () => {
  assert.equal(await readLegacyPackage({ name: "a.bin", bytes: appImage(100) }), null);
  assert.equal(await readLegacyPackage({ name: "a.zip", bytes: zip({ "manifest.json": new TextEncoder().encode(JSON.stringify({ files: [{ file: "app.bin" }] })), "app.bin": appImage(10) }) }), null);
  assert.equal(await readLegacyPackage({ name: "a.zip", bytes: zip({ "app.bin": appImage(10) }) }), null);
});

test("a damaged legacy package, or one for another part of the device, is refused in plain words", async () => {
  const app = appImage(3000), bad = initPacket(app); bad[bad.length - 1] ^= 1;
  await assert.rejects(readLegacyPackage({ name: "u.zip", bytes: legacyZip(app, { init: bad }) }), /damaged/);
  await assert.rejects(readLegacyPackage({ name: "u.zip", bytes: legacyZip(app, { extra: { softdevice: { bin_file: "sd.bin", dat_file: "sd.dat" } } }) }), /another part of the device/);
});

test("an update goes through every step in order, with receipts, and the device gets the image exactly", async () => {
  const app = appImage(10_000), { dev, port } = simBootloader();
  const phases: string[] = [], seen: number[] = [];
  await legacyInstall(port, await pkgOf(legacyZip(app)), { progress: d => seen.push(d), phase: p => phases.push(p) });
  assert.equal(dev.state, "activated");
  assert.deepEqual(new Uint8Array(dev.image), app);
  assert.equal(dev.size, app.length);
  assert.deepEqual(phases, ["erase", "send", "check"]);
  assert.equal(dev.prn, 8);
  assert.equal(dev.receipts, Math.floor((app.length / 20 - 1) / 8));   // one per 8 packets, none after the last
  assert.deepEqual(dev.controls.map(c => c[0]), [OP.START, OP.INIT, OP.INIT, OP.PRN_REQUEST, OP.RECEIVE, OP.VALIDATE, OP.ACTIVATE]);
  assert.equal(seen.at(-1), app.length);
  assert.ok(seen.every((x, i) => i === 0 || x >= seen[i - 1]), "progress never goes back");
});

test("an image that is not a whole number of packets still arrives whole", async () => {
  const app = appImage(1234), { dev, port } = simBootloader();
  await legacyInstall(port, await pkgOf(legacyZip(app)), { progress: () => {} });
  assert.deepEqual(new Uint8Array(dev.image), app);
});

test("a session left open by a broken-off upload is reported, and a reset clears it", async () => {
  const app = appImage(2000), sim = simBootloader({ stale: true });
  await assert.rejects(legacyInstall(sim.port, await pkgOf(legacyZip(app)), { progress: () => {} }), StaleSessionError);
  await legacyReset(sim.port);
  assert.equal(sim.dev.resets, 1);
});

test("damage on the way is caught by the device's check, and nothing starts", async () => {
  const app = appImage(4000), { dev, port } = simBootloader({ corruptAt: 1500 });
  await assert.rejects(legacyInstall(port, await pkgOf(legacyZip(app)), { progress: () => {} }), (e: Error) => e instanceof LegacyRefusedError && /damaged/.test(e.message));
  assert.notEqual(dev.state, "activated");
});

test("a device that stops sending receipts ends the update with words, not a hang", async () => {
  const app = appImage(4000), { port } = simBootloader({ noReceiptAfter: 800 });
  const t = Date.now();
  await assert.rejects(legacyInstall(port, await pkgOf(legacyZip(app)), { progress: () => {} }), /stopped answering/);
  assert.ok(Date.now() - t < 15_000);
});

test("Stop ends the update between blocks, and nothing starts", async () => {
  const app = appImage(20_000), { dev, port } = simBootloader(), ab = new AbortController();
  await assert.rejects(legacyInstall(port, await pkgOf(legacyZip(app)), { progress: d => { if (d > 3000) ab.abort(); }, signal: ab.signal }), (e: Error) => e.name === "AbortError");
  assert.notEqual(dev.state, "activated");
  assert.ok(dev.image.length < app.length);
});

test("Stop during the erase does not wait for the erase to end", async () => {
  const app = appImage(2000), { port } = simBootloader({ eraseMs: 5000 }), ab = new AbortController();
  const t = Date.now(); setTimeout(() => ab.abort(), 50);
  await assert.rejects(legacyInstall(port, await pkgOf(legacyZip(app)), { progress: () => {}, signal: ab.signal }), (e: Error) => e.name === "AbortError");
  assert.ok(Date.now() - t < 1000);
});
