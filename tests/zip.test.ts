import test from "node:test";
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readZip, isZip } from "../src/lib/zip.ts";

const zipWith = (method: "stored" | "deflated") => {
  const dir = mkdtempSync(join(tmpdir(), "zip-"));
  writeFileSync(join(dir, "a.bin"), Buffer.alloc(3000, 7)); writeFileSync(join(dir, "b.bin"), Buffer.from("hello firmware"));
  const out = join(dir, "x.zip");
  execFileSync("python3", ["-c", `import zipfile,sys;z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_${method === "stored" ? "STORED" : "DEFLATED"});z.write(sys.argv[2]+'/a.bin','a.bin');z.write(sys.argv[2]+'/b.bin','sub/b.bin');z.close()`, out, dir]);
  return new Uint8Array(readFileSync(out));
};

for (const m of ["stored", "deflated"] as const) test(`reads a ${m} zip`, async () => {
  const z = zipWith(m);
  assert.ok(isZip(z));
  const e = await readZip(z);
  assert.deepEqual(e.map(x => x.name), ["a.bin", "sub/b.bin"]);
  assert.equal(e[0].bytes.length, 3000); assert.equal(e[0].bytes[2999], 7);
  assert.equal(new TextDecoder().decode(e[1].bytes), "hello firmware");
});

test("a file that is not a zip is refused in plain words", async () => {
  assert.equal(isZip(new Uint8Array([1, 2, 3, 4, 5])), false);
  await assert.rejects(readZip(new Uint8Array(100)), /not a valid zip/);
});

test("a damaged entry is caught by its checksum", async () => {
  const z = zipWith("stored");
  assert.equal(z[100], 7); z[100] ^= 1;   // a bit inside a.bin's stored data (the first 7 can be in the header's time of day)
  await assert.rejects(readZip(z), /damaged/);
});
