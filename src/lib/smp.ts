/* MCUmgr SMP (the standard firmware-update protocol of Zephyr and MCUboot devices) over a Bluetooth characteristic.
 * Pure logic: a minimal CBOR codec, the 8-byte SMP header, reassembly of notifications, and a request/response client
 * over a small port { write, onNotify }. Nothing here knows about a product. */

export const SMP_SERVICE = "8d53dc1d-1db7-4cd3-868b-8a527460aa84";
export const SMP_CHARACTERISTIC = "da2e7828-fbce-4e01-ae9e-261174997c48";

export const OP_READ = 0, OP_WRITE = 2;
export const GROUP_OS = 0, GROUP_IMAGE = 1;
export const ID_OS_RESET = 5, ID_IMAGE_STATE = 0, ID_IMAGE_UPLOAD = 1;

/* ---- CBOR: the subset SMP uses (unsigned and negative integers, byte and text strings, arrays, maps, booleans, null) ---- */
export type Cbor = number | bigint | string | boolean | null | Uint8Array | Cbor[] | { [key: string]: Cbor };

export function cborEncode(v: Cbor): Uint8Array {
  const out: number[] = [];
  const head = (major: number, n: number) => {
    const m = major << 5;
    if (n < 24) out.push(m | n);
    else if (n < 0x100) out.push(m | 24, n);
    else if (n < 0x10000) out.push(m | 25, n >> 8, n & 255);
    else out.push(m | 26, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  };
  const put = (x: Cbor) => {
    if (x === null) out.push(0xf6);
    else if (typeof x === "boolean") out.push(x ? 0xf5 : 0xf4);
    else if (typeof x === "number" || typeof x === "bigint") {
      const n = Number(x);
      if (!Number.isInteger(n) || Math.abs(n) > 0xffffffff) throw new Error("integer out of range");
      if (n >= 0) head(0, n); else head(1, -1 - n);
    } else if (typeof x === "string") { const b = new TextEncoder().encode(x); head(3, b.length); out.push(...b); }
    else if (x instanceof Uint8Array) { head(2, x.length); for (const b of x) out.push(b); }
    else if (Array.isArray(x)) { head(4, x.length); x.forEach(put); }
    else { const keys = Object.keys(x); head(5, keys.length); for (const k of keys) { put(k); put(x[k]); } }
  };
  put(v);
  return Uint8Array.from(out);
}

export function cborDecode(bytes: Uint8Array): Cbor {
  let p = 0;
  const need = (n: number) => { if (p + n > bytes.length) throw new Error("truncated CBOR"); };
  const arg = (info: number): number => {
    if (info < 24) return info;
    const size = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : -1;
    if (size < 0) throw new Error("unsupported CBOR length");
    need(size); let n = 0;
    for (let i = 0; i < size; i++) n = n * 256 + bytes[p++];
    return n;
  };
  const get = (): Cbor => {
    need(1);
    const b = bytes[p++], major = b >> 5, info = b & 31;
    if (major === 7) {
      if (info === 20) return false; if (info === 21) return true; if (info === 22 || info === 23) return null;
      throw new Error("unsupported CBOR value");
    }
    if (info === 31 && (major === 4 || major === 5)) {            // indefinite length (Zephyr answers this way): items until a 0xff break
      const items: Cbor[] = [], map: { [k: string]: Cbor } = {};
      for (;;) {
        need(1); if (bytes[p] === 0xff) { p++; break; }
        if (major === 4) items.push(get()); else { const k = get(); map[String(k)] = get(); }
      }
      return major === 4 ? items : map;
    }
    const n = arg(info);
    if (major === 0) return n;
    if (major === 1) return -1 - n;
    if (major === 2) { need(n); const s = bytes.slice(p, p + n); p += n; return s; }
    if (major === 3) { need(n); const s = new TextDecoder().decode(bytes.subarray(p, p + n)); p += n; return s; }
    if (major === 4) { const a: Cbor[] = []; for (let i = 0; i < n; i++) a.push(get()); return a; }
    if (major === 5) { const m: { [k: string]: Cbor } = {}; for (let i = 0; i < n; i++) { const k = get(); m[String(k)] = get(); } return m; }
    throw new Error("unsupported CBOR type");
  };
  return get();
}

/* ---- SMP frames: 8-byte header (op, flags, length, group, sequence, id), then a CBOR map ---- */
export interface SmpFrame { op: number; group: number; id: number; seq: number; body: { [k: string]: Cbor } }

export function smpFrame(op: number, group: number, id: number, seq: number, body: { [k: string]: Cbor }): Uint8Array {
  const data = cborEncode(body), out = new Uint8Array(8 + data.length);
  out[0] = op; out[1] = 0; out[2] = data.length >> 8; out[3] = data.length & 255;
  out[4] = group >> 8; out[5] = group & 255; out[6] = seq; out[7] = id;
  out.set(data, 8);
  return out;
}

/** Collects notifications until a whole frame has arrived (a response may be split over several). */
export class SmpAssembler {
  private buf = new Uint8Array(0);
  push(chunk: Uint8Array): SmpFrame[] {
    const joined = new Uint8Array(this.buf.length + chunk.length); joined.set(this.buf); joined.set(chunk, this.buf.length);
    this.buf = joined;
    const frames: SmpFrame[] = [];
    while (this.buf.length >= 8) {
      const len = (this.buf[2] << 8) | this.buf[3];
      if (this.buf.length < 8 + len) break;
      const raw = this.buf.slice(0, 8 + len); this.buf = this.buf.slice(8 + len);
      const body = cborDecode(raw.subarray(8));
      frames.push({ op: raw[0], group: (raw[4] << 8) | raw[5], seq: raw[6], id: raw[7], body: (body && typeof body === "object" && !Array.isArray(body) && !(body instanceof Uint8Array) ? body : {}) as { [k: string]: Cbor } });
    }
    return frames;
  }
  reset() { this.buf = new Uint8Array(0); }
}

export const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/* ---- the client ---- */
export interface SmpPort { write(bytes: Uint8Array): Promise<void>; onNotify: (bytes: Uint8Array) => void }

/* Plain words for MCUmgr's error codes, numbered as in Zephyr: the general codes come as a top-level rc
   (include/zephyr/mgmt/mcumgr/mgmt/mgmt_defines.h), the image group's as err: { group: 1, rc } (grp/img_mgmt/img_mgmt.h). */
const GENERAL: Record<number, string> = {
  1: "The device reported an unknown error.", 2: "The device ran out of memory.", 3: "The device did not accept the request.",
  4: "The device timed out.", 5: "The device did not find what was asked for.", 6: "The device is not ready for this. Restart it and try again.",
  7: "The message was too large for the device.", 8: "The device does not support this.", 9: "The device found corrupt data.",
  10: "The device is busy. Try again in a moment.", 11: "The device does not allow this.",
};
const IMAGE: Record<number, string> = {
  1: "The device reported an unknown image error.", 2: "The device could not read its flash layout.", 3: "There is no image.",
  4: "The image has no signature area.", 5: "The image's signature area is not valid.", 6: "The image has more than one hash.",
  7: "The image's signature area has a wrong size.", 8: "The image has no hash.", 9: "The device has no free slot for the image.",
  10: "The device could not open its flash.", 11: "The device could not read its flash.", 12: "The device could not write the image.",
  13: "The device could not erase the slot.", 14: "The image slot is not valid.", 15: "The device ran out of memory.",
  16: "Another upload is half-finished on the device. Restart the device and try again.", 17: "The upload was not started. Try again.",
  18: "The device's flash is not available.", 19: "The upload was out of order. Try again.", 20: "The upload was out of order. Try again.",
  21: "The upload had a wrong length.", 22: "The image header is not valid.", 23: "This is not an MCUboot image.", 24: "The image hash does not match.",
  25: "The image is for another flash address (the other slot).", 26: "The device could not read its version.",
  27: "The device runs a newer version and refuses an older one.", 28: "An image is already waiting to be installed. Restart the device first.",
  29: "The image does not start like firmware for this device.", 30: "The image is too large for the slot.", 31: "The image is longer than it says.",
  32: "The device does not allow confirming this image.", 33: "The device does not allow testing the running image.",
  34: "The device does not know which slot is running.",
};
export function describeRc(rc: number, image = false): string {
  return (image ? IMAGE[rc] : GENERAL[rc]) ?? "The device refused the request (code " + rc + ").";
}

/** The device answered with an error code. */
export class SmpError extends Error { rc: number; constructor(rc: number, image: boolean) { super(describeRc(rc, image)); this.name = "SmpError"; this.rc = rc; } }
/** The device did not answer in time. */
export class SmpTimeoutError extends Error { constructor() { super("The device did not answer."); this.name = "SmpTimeoutError"; } }
/** The device answered something that could not be read. */
export class SmpDecodeError extends Error { constructor() { super("The device's answer could not be read."); this.name = "SmpDecodeError"; } }

export class SmpClient {
  private seq = 0; private asm = new SmpAssembler();
  private waiting = new Map<number, (f: SmpFrame | Error) => void>();
  private port: SmpPort; private timeoutMs: number;
  constructor(port: SmpPort, timeoutMs = 5000) {
    this.port = port; this.timeoutMs = timeoutMs;
    port.onNotify = bytes => {
      try { for (const f of this.asm.push(bytes)) this.waiting.get(f.seq)?.(f); }
      catch (_) { this.asm.reset(); for (const w of this.waiting.values()) w(new SmpDecodeError()); }   // an unreadable answer fails the request at once
    };
  }
  async request(op: number, group: number, id: number, body: { [k: string]: Cbor }): Promise<{ [k: string]: Cbor }> {
    const seq = this.seq = (this.seq + 1) & 255;
    const reply = new Promise<SmpFrame>((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(seq); this.asm.reset(); reject(new SmpTimeoutError()); }, this.timeoutMs);   // a half-received answer must not join the next one
      this.waiting.set(seq, f => { clearTimeout(t); this.waiting.delete(seq); if (f instanceof Error) reject(f); else resolve(f); });
    });
    reply.catch(() => {});
    try { await this.port.write(smpFrame(op, group, id, seq, body)); } catch (e) { this.waiting.delete(seq); throw e; }
    const f = await reply;
    const rc = f.body.rc;
    if (typeof rc === "number" && rc !== 0) throw new SmpError(rc, false);
    const err = f.body.err;                                   // newer devices answer { err: { group, rc } }
    if (err && typeof err === "object" && !Array.isArray(err) && !(err instanceof Uint8Array) && typeof err.rc === "number" && err.rc !== 0) throw new SmpError(err.rc, Number(err.group ?? group) === GROUP_IMAGE);
    return f.body;
  }
}
