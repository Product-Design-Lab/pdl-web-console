/* Firmware update through Nordic's legacy DFU service, the one older Nordic bootloaders offer while in their update mode
 * (and the bootloaders built on them). Off-the-shelf only: the package is the legacy DFU zip that nrfutil and
 * adafruit-nrfutil make (manifest.json naming an application .bin and its .dat init packet, dfu_version 0.5 or later with a
 * CRC-16 init packet), and the steps are the published ones: start (the bootloader erases first), init packet, packet
 * receipts every few packets, the image, validate, activate and reset. Pure apart from the port, so it runs against a
 * simulated bootloader in the tests. */
import { readZip, isZip } from "./zip.ts";

export const LEGACY_DFU_SERVICE = "00001530-1212-efde-1523-785feabcd123";
export const LEGACY_DFU_CONTROL = "00001531-1212-efde-1523-785feabcd123";   // write, notify
export const LEGACY_DFU_PACKET = "00001532-1212-efde-1523-785feabcd123";    // write without response

export const OP = { START: 1, INIT: 2, RECEIVE: 3, VALIDATE: 4, ACTIVATE: 5, RESET: 6, PRN_REQUEST: 8, RESPONSE: 16, PRN: 17 } as const;
const IMAGE_APPLICATION = 4, SUCCESS = 1, INVALID_STATE = 2;
const STATUS: Record<number, string> = { 2: "it was not ready for this step", 3: "it does not support this step", 4: "the firmware is too big for it", 5: "the firmware arrived damaged (CRC error)", 6: "the step failed on the device" };

/* The bootloader erases the whole application area before it answers Start: seconds, not milliseconds. */
export const START_TIMEOUT_MS = 60_000, STEP_TIMEOUT_MS = 10_000, RECEIVED_TIMEOUT_MS = 30_000;
/** 20 bytes fits every link; Chrome does not report the negotiated size. Receipts every 8 packets keep the bootloader's buffers from overflowing. */
export const CHUNK = 20, PRN = 8;

export interface LegacyPackage { name: string; app: Uint8Array; init: Uint8Array }

/** CRC-16 as the legacy init packet carries it (CRC-16/CCITT-FALSE: initial 0xFFFF). */
export function crc16(data: Uint8Array, crc = 0xffff): number {
  for (const b of data) {
    crc = ((crc >> 8) & 0xff) | ((crc << 8) & 0xff00);
    crc ^= b;
    crc ^= (crc & 0xff) >> 4;
    crc ^= (crc << 12) & 0xffff;
    crc ^= ((crc & 0xff) << 5) & 0xffff;
  }
  return crc & 0xffff;
}

/** A legacy DFU zip: manifest.json lists manifest.application { bin_file, dat_file }. null when the file is not one
 *  (another kind of package, which the other update path reads). Throws with plain words when it is one but cannot be sent. */
export async function readLegacyPackage(file: { name: string; bytes: Uint8Array }): Promise<LegacyPackage | null> {
  if (!isZip(file.bytes)) return null;
  const entries = await readZip(file.bytes);
  const byName = new Map(entries.map(e => [e.name.split("/").pop()!, e.bytes]));
  const mf = byName.get("manifest.json");
  if (!mf) return null;
  let manifest: Record<string, { bin_file?: string; dat_file?: string } | undefined>;
  try { manifest = JSON.parse(new TextDecoder().decode(mf)).manifest; } catch { throw new Error("This package's list of files can't be read."); }
  if (!manifest || typeof manifest !== "object") return null;
  if (manifest.softdevice || manifest.bootloader || manifest.softdevice_bootloader) throw new Error("This package also updates another part of the device. Only the main firmware is supported.");
  const a = manifest.application;
  if (!a?.bin_file || !a.dat_file) return null;
  const app = byName.get(a.bin_file), init = byName.get(a.dat_file);
  if (!app || !init) throw new Error("This package is missing " + (!app ? a.bin_file : a.dat_file) + ".");
  if (!app.length) throw new Error("There is no firmware image in this file.");
  if (init.length < 2 || (init[init.length - 2] | (init[init.length - 1] << 8)) !== crc16(app)) throw new Error("This package is damaged: its firmware does not match its checksum.");
  return { name: file.name, app, init };
}

/** The bootloader's two channels. onNotify is set by the client; the link calls it with each control-point notification. */
export interface LegacyPort {
  control(bytes: Uint8Array): Promise<void>;
  packet(bytes: Uint8Array): Promise<void>;
  onNotify: (bytes: Uint8Array) => void;
}

/** Start was refused as "invalid state": an earlier upload broke off and the bootloader still holds it. A reset clears it. */
export class StaleSessionError extends Error { constructor() { super("An earlier update was broken off on the device."); this.name = "StaleSessionError"; } }
/** The bootloader answered a step with an error of its own. */
export class LegacyRefusedError extends Error { constructor(text: string) { super("The device refused the update: " + text + "."); this.name = "LegacyRefusedError"; } }

export interface LegacyHooks {
  progress(done: number, total: number): void;
  phase?(p: "erase" | "send" | "check"): void;
  signal?: AbortSignal;
  chunk?: number; prn?: number;
}

const le32 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const stopped = () => Object.assign(new Error("Stopped."), { name: "AbortError" });

/** Sends the package and starts it. When this returns, the device has checked the image and is restarting into it (the link drops). */
export async function legacyInstall(port: LegacyPort, pkg: LegacyPackage, hooks: LegacyHooks): Promise<void> {
  const chunk = hooks.chunk ?? CHUNK, prn = hooks.prn ?? PRN, total = pkg.app.length;
  const notes: Uint8Array[] = []; let wake: (() => void) | null = null;
  port.onNotify = b => { notes.push(b); wake?.(); };
  const next = (ms: number) => new Promise<Uint8Array>((ok, no) => {
    const take = () => { if (notes.length) { clearTimeout(timer); hooks.signal?.removeEventListener("abort", abort); wake = null; ok(notes.shift()!); } };
    const timer = setTimeout(() => { wake = null; no(new Error("The device stopped answering.")); }, ms);
    const abort = () => { clearTimeout(timer); wake = null; no(stopped()); };
    hooks.signal?.addEventListener("abort", abort, { once: true });
    wake = take; take();
  });
  const response = async (op: number, ms: number) => {
    for (;;) {
      const n = await next(ms);
      if (n[0] !== OP.RESPONSE || n[1] !== op) continue;
      if (n[2] === SUCCESS) return;
      if (op === OP.START && n[2] === INVALID_STATE) throw new StaleSessionError();
      throw new LegacyRefusedError(STATUS[n[2]] ?? "error " + n[2]);
    }
  };
  const send = async (data: Uint8Array) => { for (let i = 0; i < data.length; i += chunk) await port.packet(data.slice(i, i + chunk)); };
  const check = () => { if (hooks.signal?.aborted) throw stopped(); };

  hooks.phase?.("erase"); hooks.progress(0, total);
  await port.control(new Uint8Array([OP.START, IMAGE_APPLICATION]));
  await send(new Uint8Array([...le32(0), ...le32(0), ...le32(total)]));   // sizes: soft device, bootloader, application
  await response(OP.START, START_TIMEOUT_MS);
  check();
  await port.control(new Uint8Array([OP.INIT, 0]));
  await send(pkg.init);
  await port.control(new Uint8Array([OP.INIT, 1]));
  await response(OP.INIT, STEP_TIMEOUT_MS);
  await port.control(new Uint8Array([OP.PRN_REQUEST, prn & 255, prn >> 8]));
  await port.control(new Uint8Array([OP.RECEIVE]));
  hooks.phase?.("send");
  for (let sent = 0; sent < total;) {
    check();
    const block = pkg.app.slice(sent, sent + chunk * prn);
    await send(block);
    sent += block.length;
    hooks.progress(sent, total);
    if (sent < total) for (;;) {   // a receipt every prn packets: the bootloader's flow control
      const n = await next(STEP_TIMEOUT_MS);
      if (n[0] === OP.PRN) break;
      if (n[0] === OP.RESPONSE && n[2] !== SUCCESS) throw new LegacyRefusedError(STATUS[n[2]] ?? "error " + n[2]);
    }
  }
  await response(OP.RECEIVE, RECEIVED_TIMEOUT_MS);
  hooks.phase?.("check");
  await port.control(new Uint8Array([OP.VALIDATE]));
  await response(OP.VALIDATE, STEP_TIMEOUT_MS);
  try { await port.control(new Uint8Array([OP.ACTIVATE])); } catch (_) { /* it resets at once and the write may not be acknowledged */ }
}

/** Resets the bootloader: it drops the link and starts again (still in update mode when no complete image is on it). */
export async function legacyReset(port: LegacyPort): Promise<void> {
  try { await port.control(new Uint8Array([OP.RESET])); } catch (_) { /* it resets and drops the link */ }
}
