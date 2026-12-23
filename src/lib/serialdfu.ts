/* Firmware update over a serial port, the way Nordic's legacy serial DFU does it and the bootloaders built on it take it
 * (nrfutil and adafruit-nrfutil `dfu serial`): each step is an HCI packet in a SLIP frame, with a packet number, a header
 * checksum and a CRC-16, and the bootloader answers each with a short acknowledgement frame. The steps: start (the image
 * sizes; the bootloader then erases), the init packet, the image in 512-byte packets, stop (the bootloader checks the
 * image and starts it). The package is the same legacy DFU zip as over Bluetooth (legacydfu.ts reads it).
 * Pure apart from the port, so it runs against a simulated bootloader in the tests. */
import { crc16, type LegacyPackage } from "./legacydfu.ts";

/** The serial port, as the update sees it: bytes out, and the bytes that come back. */
export interface SerialDfuPort {
  write(bytes: Uint8Array): Promise<void>;
  onData: (bytes: Uint8Array) => void;
}

export const PACKET = { INIT: 1, START: 3, DATA: 4, STOP: 5 } as const;
const MODE_APPLICATION = 4, HCI_PACKET_TYPE = 14, DATA_MAX = 512;
/* The waits the bootloader needs and does not announce (adafruit-nrfutil's figures): erasing takes about 90 ms per 4 KB page
   of the image; writing a page about 100 ms, so the sender pauses that long after every 8 packets (one page). */
export const PAGE = 4096, PAGE_ERASE_MS = 89.7, PAGE_WRITE_MS = 102.4, ACK_TIMEOUT_MS = 2000;
export const eraseMs = (size: number) => Math.max(500, (Math.floor(size / PAGE) + 1) * PAGE_ERASE_MS);

const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

/** One HCI packet in its SLIP frame: header (packet number, next number, integrity check and reliable flags, type, length,
 *  header checksum), the payload, CRC-16 of both, escaped (0xC0 → DB DC, 0xDB → DB DD) between two 0xC0. */
export function hciFrame(seq: number, payload: Uint8Array): Uint8Array {
  const n = payload.length;
  const h0 = seq | (((seq + 1) % 8) << 3) | (1 << 6) | (1 << 7), h1 = HCI_PACKET_TYPE | ((n & 0x0f) << 4), h2 = (n & 0xff0) >> 4;
  const body = new Uint8Array(4 + n + 2);
  body.set([h0, h1, h2, (~(h0 + h1 + h2) + 1) & 0xff]); body.set(payload, 4);
  const c = crc16(body.subarray(0, 4 + n)); body[4 + n] = c & 255; body[5 + n] = c >> 8;
  const out = [0xc0];
  for (const b of body) out.push(...(b === 0xc0 ? [0xdb, 0xdc] : b === 0xdb ? [0xdb, 0xdd] : [b]));
  out.push(0xc0);
  return Uint8Array.from(out);
}

/** The packet numbers start at 1 and wrap at 8. */
export const packets = (pkg: LegacyPackage) => {
  const list: Uint8Array[] = [
    Uint8Array.from([...le32(PACKET.START), ...le32(MODE_APPLICATION), ...le32(0), ...le32(0), ...le32(pkg.app.length)]),
    Uint8Array.from([...le32(PACKET.INIT), ...pkg.init, 0, 0]),
  ];
  for (let i = 0; i < pkg.app.length; i += DATA_MAX) list.push(Uint8Array.from([...le32(PACKET.DATA), ...pkg.app.subarray(i, i + DATA_MAX)]));
  list.push(Uint8Array.from(le32(PACKET.STOP)));
  return list;
};

/** No answer to the first packet: what is on the port is not a bootloader in its update mode (or it is busy). */
export class NoBootloaderError extends Error { constructor() { super("The device did not answer as an update mode. Put it into its update mode, connect to it, then try again."); this.name = "NoBootloaderError"; } }

/** The bootloader waits for another packet number: an earlier update was broken off and it still holds that one. Only a restart clears it. */
export class BrokenOffError extends Error { constructor() { super("An earlier update was broken off on the device."); this.name = "BrokenOffError"; } }

/** The packet numbers named by the acknowledgements in the bytes so far, and the bytes after the last whole one. An
 *  acknowledgement is a header alone (packet type 0) in a SLIP frame; anything else on the port is skipped. */
export function readAcks(bytes: number[]): { acks: number[]; rest: number[] } {
  const acks: number[] = [];
  let start = bytes.indexOf(0xc0);
  while (start >= 0) {
    const end = bytes.indexOf(0xc0, start + 1);
    if (end < 0) break;
    const h: number[] = [];
    for (let i = start + 1; i < end; i++) h.push(bytes[i] === 0xdb ? (bytes[++i] === 0xdc ? 0xc0 : 0xdb) : bytes[i]);
    const ok = h.length === 4 && (h[1] & 15) === 0 && ((h[0] + h[1] + h[2] + h[3]) & 255) === 0;
    if (ok) acks.push((h[0] >> 3) & 7);
    start = ok ? bytes.indexOf(0xc0, end + 1) : end;   // not one: its closing 0xC0 may open the next
  }
  return { acks, rest: start < 0 ? [] : bytes.slice(start) };
}

export interface SerialDfuHooks {
  progress(done: number, total: number): void;
  phase?(p: "erase" | "send" | "check"): void;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  ackTimeoutMs?: number;
}

const stopped = () => Object.assign(new Error("Stopped."), { name: "AbortError" });

/** Sends the package. When this returns the bootloader has taken every packet; it acknowledges the last one before it checks
 *  the image, so whether the image passed is not known here (the port goes away when it starts). A bootloader also
 *  acknowledges a packet it throws away, naming the number it still waits for, so each answer must name the next packet. */
export async function serialInstall(port: SerialDfuPort, pkg: LegacyPackage, hooks: SerialDfuHooks): Promise<void> {
  const sleep = hooks.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const ackMs = hooks.ackTimeoutMs ?? ACK_TIMEOUT_MS;
  let buf: number[] = [], answers: number[] = [], wake: (() => void) | null = null;
  port.onData = bytes => { const r = readAcks([...buf, ...bytes]); buf = r.rest; answers.push(...r.acks); wake?.(); };
  const ack = () => new Promise<number>((ok, no) => {
    const done = () => { clearTimeout(timer); hooks.signal?.removeEventListener("abort", abort); wake = null; };
    const check = () => { if (answers.length) { done(); ok(answers.shift()!); } };
    const timer = setTimeout(() => { done(); no(new Error("timeout")); }, ackMs);
    const abort = () => { done(); no(stopped()); };
    hooks.signal?.addEventListener("abort", abort, { once: true });
    wake = check; check();
  });
  const list = packets(pkg), total = pkg.app.length, dataCount = list.length - 3;
  let seq = 0;
  const send = async (payload: Uint8Array, first = false) => {
    if (hooks.signal?.aborted) throw stopped();
    seq = (seq + 1) % 8;
    buf = []; answers = [];
    await port.write(hciFrame(seq, payload));
    let next: number;
    try { next = await ack(); }
    catch (e) {
      if ((e as Error).name === "AbortError") throw e;
      throw first ? new NoBootloaderError() : new Error("The device stopped answering.");
    }
    if (next !== (seq + 1) % 8) throw first ? new BrokenOffError() : new Error("The device did not take a part of the firmware.");
  };

  hooks.phase?.("erase"); hooks.progress(0, total);
  await send(list[0], true);
  await sleep(eraseMs(total));
  if (hooks.signal?.aborted) throw stopped();
  await send(list[1]);
  hooks.phase?.("send");
  for (let i = 0; i < dataCount; i++) {
    await send(list[2 + i]);
    hooks.progress(Math.min(total, (i + 1) * DATA_MAX), total);
    if (i % 8 === 0) await sleep(PAGE_WRITE_MS);   // one flash page per 8 packets
  }
  await sleep(PAGE_WRITE_MS);
  hooks.phase?.("check");
  await send(list[list.length - 1]);
}
