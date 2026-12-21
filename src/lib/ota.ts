/* Firmware update over SMP (MCUboot, swap or two-slot direct XIP): upload the image to the spare slot, mark it for a test boot, restart; after
 * the device is back, confirm the image if it is running unconfirmed. Pure logic over an SmpClient, so it is tested
 * against a simulated device. The page owns the reconnecting between the two halves. */

import { SmpClient, SmpTimeoutError, sameBytes, OP_READ, OP_WRITE, GROUP_IMAGE, GROUP_OS, ID_IMAGE_STATE, ID_IMAGE_UPLOAD, ID_OS_RESET, type Cbor } from "./smp.ts";

const MIN_CHUNK = 32, DEFAULT_CHUNK = 192;

export interface ImageInfo { slot: number; image: number; version: string; hash: Uint8Array; active: boolean; pending: boolean; confirmed: boolean; permanent: boolean }
export interface FileInfo { size: number; version: string; load: number | null }   // load: the fixed flash address of an image built for one slot (two-slot XIP), else null

const isMap = (x: Cbor | undefined): x is { [k: string]: Cbor } => !!x && typeof x === "object" && !Array.isArray(x) && !(x instanceof Uint8Array);

/** Devices list a version as "1.0.0.42"; image headers and update packages write "1.0.0+42". One spelling on screen: the second. */
export const deviceVersion = (v: string) => v.replace(/^(\d+\.\d+\.\d+)\.(\d+)$/, (_, base, build) => (build === "0" ? base : base + "+" + build));

/** The header of an MCUboot image: magic, then the version. Returns null when the bytes are not an image. */
export function checkImage(data: Uint8Array): FileInfo | null {
  if (data.length < 32 || data[0] !== 0x3d || data[1] !== 0xb8 || data[2] !== 0xf3 || data[3] !== 0x96) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = v.getUint16(8, true) + v.getUint32(12, true);                       // header + image, then the signature (TLV) areas: a cut-off or padded file does not add up
  for (let n = 0; n < 2 && end + 4 <= data.length; n++) {
    const magic = v.getUint16(end, true);
    if (magic !== 0x6908 && magic !== 0x6907) break;
    end += v.getUint16(end + 2, true);
    if (magic === 0x6907) break;
  }
  if (end !== data.length) return null;
  const build = v.getUint32(24, true), romFixed = (v.getUint32(16, true) & 0x100) !== 0;
  return { load: romFixed ? v.getUint32(4, true) : null, size: data.length, version: v.getUint8(20) + "." + v.getUint8(21) + "." + v.getUint16(22, true) + (build ? "+" + build : "") };
}

function parseImages(body: { [k: string]: Cbor }): ImageInfo[] {
  const list = body.images;
  if (!Array.isArray(list)) return [];
  return list.filter(isMap).map(m => ({
    slot: Number(m.slot ?? 0), image: Number(m.image ?? 0), version: deviceVersion(String(m.version ?? "")),
    hash: m.hash instanceof Uint8Array ? m.hash : new Uint8Array(0),
    active: m.active === true, pending: m.pending === true, confirmed: m.confirmed === true, permanent: m.permanent === true,
  }));
}

export async function listImages(c: SmpClient): Promise<ImageInfo[]> { return parseImages(await c.request(OP_READ, GROUP_IMAGE, ID_IMAGE_STATE, {})); }

export async function sha256(data: Uint8Array): Promise<Uint8Array> { return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource)); }

export interface UploadHooks { progress(done: number, total: number): void; signal?: AbortSignal; chunk?: number }

/** Send the image in pieces. The device says where it wants the next piece (so a half-finished upload resumes). A piece that
 *  gets no answer or cannot be written is retried at half the size, because the page cannot see the link's packet size. */
export async function upload(c: SmpClient, data: Uint8Array, hooks: UploadHooks): Promise<void> {
  const total = data.length, sha = (await sha256(data)).slice(0, 32);
  let chunk = hooks.chunk ?? DEFAULT_CHUNK, off = 0, first = true;
  hooks.progress(0, total);
  while (off < total) {
    if (hooks.signal?.aborted) throw new Error("Stopped by you.");
    const piece = data.slice(off, off + chunk);
    const body: { [k: string]: Cbor } = first ? { image: 0, len: total, off, sha, data: piece } : { off, data: piece };
    try {
      const r = await c.request(OP_WRITE, GROUP_IMAGE, ID_IMAGE_UPLOAD, body);
      const next = Number(r.off);
      if (!Number.isFinite(next) || next < 0 || next > total) throw new Error("The device answered with a position outside the image.");
      first = false; off = next; hooks.progress(off, total);
    } catch (e) {
      if (e instanceof SmpTimeoutError && chunk > MIN_CHUNK) { chunk = Math.max(MIN_CHUNK, chunk >> 1); continue; }
      throw e;
    }
  }
}

export interface InstallResult { hash: Uint8Array; version: string; before: string | null }

/** Upload, mark for a test boot, and restart. Resolves once the restart has been requested; the link then drops. */
export async function install(c: SmpClient, data: Uint8Array, hooks: UploadHooks & { phase?(p: "check" | "upload" | "test" | "restart"): void }): Promise<InstallResult> {
  hooks.phase?.("check");
  const before = await listImages(c);
  hooks.phase?.("upload");
  await upload(c, data, hooks);
  hooks.phase?.("test");
  const after = await listImages(c);
  const staged = after.find(i => !i.active && i.image === 0 && !before.some(b => b.slot === i.slot && sameBytes(b.hash, i.hash)))
    ?? after.find(i => !i.active && i.image === 0);
  if (!staged || !staged.hash.length) throw new Error("The device did not keep the image.");
  await c.request(OP_WRITE, GROUP_IMAGE, ID_IMAGE_STATE, { hash: staged.hash, confirm: false });
  hooks.phase?.("restart");
  try { await c.request(OP_WRITE, GROUP_OS, ID_OS_RESET, {}); } catch (e) { if (!(e instanceof SmpTimeoutError)) throw e; }   // it may restart before it answers
  return { hash: staged.hash, version: staged.version, before: before.find(i => i.active)?.version ?? null };
}

export type Outcome = { state: "confirmed" | "already"; version: string } | { state: "reverted"; version: string };

/** After the device is back: if it runs the new image unconfirmed, confirm it; if it runs the old one, say so. */
export async function finish(c: SmpClient, expected: Uint8Array): Promise<Outcome> {
  const images = await listImages(c);
  const active = images.find(i => i.active && i.image === 0) ?? images.find(i => i.active);
  if (!active) throw new Error("The device did not say which image is running.");
  if (!sameBytes(active.hash, expected)) return { state: "reverted", version: active.version };
  if (active.confirmed) return { state: "already", version: active.version };
  await c.request(OP_WRITE, GROUP_IMAGE, ID_IMAGE_STATE, { hash: active.hash, confirm: true });
  return { state: "confirmed", version: active.version };
}
