import test from "node:test";
import assert from "node:assert";
import { readUpdate, forDevice } from "../src/lib/updatepkg.ts";
import { zip } from "./make-zip.ts";

/* a minimal valid MCUboot image: header, body, signature TLV; `load` makes it fixed to one slot */
function image(ver: number[], load?: number, n = 256) {
  const d = new Uint8Array(n), v = new DataView(d.buffer);
  v.setUint32(0, 0x96f3b83d, true); if (load !== undefined) { v.setUint32(4, load, true); v.setUint32(16, 0x100, true); }
  v.setUint16(8, 32, true); v.setUint32(12, n - 36, true); d[20] = ver[0]; d[21] = ver[1];
  d.set([7, 0x69, 4, 0], n - 4); return d;
}
/* a stored (uncompressed) zip */
const json = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));

test("an nRF Connect SDK package for two-slot XIP names each image's slot", async () => {
  const z = zip({ "app.signed.bin": image([1, 3], 0xc000), "app_slot1_variant.signed.bin": image([1, 3], 0x82000),
    "manifest.json": json({ "format-version": 1, files: [{ file: "app.signed.bin", image_index: "0", slot: "0" }, { file: "app_slot1_variant.signed.bin", image_index: "0", slot: "1" }] }) });
  const imgs = await readUpdate([{ name: "dfu_application.zip", bytes: z }]);
  assert.deepEqual(imgs.map(i => [i.name, i.slot, i.info.version]), [["app.signed.bin", 0, "1.3.0"], ["app_slot1_variant.signed.bin", 1, "1.3.0"]]);
  assert.deepEqual(forDevice(imgs, 0).map(i => i.slot), [1]);
  assert.deepEqual(forDevice(imgs, 1).map(i => i.slot), [0]);
});
test("a swap-mode package has one image and no slot", async () => {
  const z = zip({ "app_update.bin": image([2, 0]), "manifest.json": json({ files: [{ file: "app_update.bin", image_index: "0", slot_index_primary: "1", slot_index_secondary: "2" }] }) });
  const imgs = await readUpdate([{ name: "dfu_application.zip", bytes: z }]);
  assert.deepEqual(imgs.map(i => i.slot), [null]); assert.equal(forDevice(imgs, 0).length, 1);
});
test("a package that also updates another part of the device is refused", async () => {
  const z = zip({ "a.bin": image([1, 0]), "net.bin": image([1, 0]), "manifest.json": json({ files: [{ file: "a.bin", image_index: "0" }, { file: "net.bin", image_index: "1" }] }) });
  await assert.rejects(readUpdate([{ name: "p.zip", bytes: z }]), /another part of the device/);
});
test("two loose slot images are told apart by their fixed address", async () => {
  const imgs = await readUpdate([{ name: "b.bin", bytes: image([1, 3], 0x82000) }, { name: "a.bin", bytes: image([1, 3], 0xc000) }]);
  assert.deepEqual(imgs.map(i => [i.name, i.slot]), [["b.bin", 1], ["a.bin", 0]]);
});
test("a zip without a manifest offers its images, untagged", async () => {
  const imgs = await readUpdate([{ name: "x.zip", bytes: zip({ "fw.bin": image([1, 0]), "notes.txt": new Uint8Array(3) }) }]);
  assert.deepEqual(imgs.map(i => [i.name, i.slot]), [["fw.bin", null]]);
});
test("something that is not an image is named", async () => {
  await assert.rejects(readUpdate([{ name: "readme.bin", bytes: new Uint8Array(64) }]), /readme.bin is not a firmware image/);
});
