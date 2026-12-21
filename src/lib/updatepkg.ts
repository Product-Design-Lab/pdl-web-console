/* What to send, from what the person chose. Off-the-shelf formats only:
 *  - the nRF Connect SDK's dfu_application.zip: manifest.json names each image and, for two-slot XIP, its slot;
 *  - any other zip of MCUboot images, or the image files themselves (one, or one per slot).
 * Images built for one slot carry their fixed flash address in the header; with two of them the lower address is slot 0. */
import { readZip, isZip } from "./zip.ts";
import { checkImage, type FileInfo } from "./ota.ts";

export interface UpdateImage { name: string; bytes: Uint8Array; info: FileInfo; slot: number | null }

interface ManifestFile { file?: string; image_index?: string | number; slot?: string | number }

const num = (x: unknown) => (x === undefined || x === null || x === "" ? null : Number(x));

async function expand(file: { name: string; bytes: Uint8Array }): Promise<{ name: string; bytes: Uint8Array; slot: number | null }[]> {
  if (!isZip(file.bytes)) return [{ ...file, slot: null }];
  const entries = await readZip(file.bytes);
  const byName = new Map(entries.map(e => [e.name.split("/").pop()!, e.bytes]));
  const mf = byName.get("manifest.json");
  if (!mf) return entries.filter(e => /\.(bin|img)$/i.test(e.name)).map(e => ({ name: e.name.split("/").pop()!, bytes: e.bytes, slot: null }));
  let files: ManifestFile[];
  try { files = JSON.parse(new TextDecoder().decode(mf)).files ?? []; } catch { throw new Error("This package's list of files can't be read."); }
  const other = files.find(f => (num(f.image_index) ?? 0) !== 0);
  if (other) throw new Error("This package also updates another part of the device. Only the main firmware is supported.");
  return files.filter(f => f.file && /\.(bin|img)$/i.test(f.file)).map(f => {
    const bytes = byName.get(f.file!);
    if (!bytes) throw new Error("This package is missing " + f.file + ".");
    return { name: f.file!, bytes, slot: num(f.slot) };
  });
}

/** Every image to offer the device, checked. Throws with plain words when something is not a firmware image. */
export async function readUpdate(files: { name: string; bytes: Uint8Array }[]): Promise<UpdateImage[]> {
  const raw = (await Promise.all(files.map(expand))).flat();
  if (!raw.length) throw new Error("There is no firmware image in this file.");
  const out = raw.map(r => { const info = checkImage(r.bytes); if (!info) throw new Error(r.name + " is not a firmware image."); return { ...r, info }; });
  const fixed = out.filter(i => i.slot === null && i.info.load !== null);
  if (fixed.length === 2 && fixed[0].info.load !== fixed[1].info.load) fixed.sort((a, b) => a.info.load! - b.info.load!).forEach((i, n) => { i.slot = n; });
  return out;
}

/** The order to try them in: an image for the slot not running first; one for the running slot is dropped. */
export function forDevice(images: UpdateImage[], running: number | null): UpdateImage[] {
  if (running === null) return images;
  const rest = images.filter(i => i.slot !== running);
  return rest.length ? [...rest.filter(i => i.slot !== null), ...rest.filter(i => i.slot === null)] : images;
}
