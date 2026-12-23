/* A simulated bootloader in legacy DFU update mode, and a made-up legacy DFU package, for the update tests.
 * It keeps to the published sequence: Start (with the sizes on the packet channel, then an erase), the init packet
 * between INIT 0 and INIT 1, a receipt every N packets once asked, Receive, Validate (the CRC from the init packet),
 * Activate. A broken-off upload leaves its session open: Start is then refused as "invalid state" until a reset. */
import { OP, crc16, type LegacyPort } from "../src/lib/legacydfu.ts";
import { zip } from "./make-zip.ts";

const enc = new TextEncoder();
export const appImage = (n: number) => { const d = new Uint8Array(n); for (let i = 0; i < n; i++) d[i] = (i * 13 + 5) & 255; return d; };
export const initPacket = (app: Uint8Array) => { const c = crc16(app); return new Uint8Array([0x52, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 0, 0xfe, 0xff, c & 255, c >> 8]); };
export function legacyZip(app: Uint8Array, opts: { init?: Uint8Array; extra?: Record<string, unknown> } = {}) {
  const manifest = { manifest: { application: { bin_file: "application.bin", dat_file: "application.dat" }, dfu_version: 0.5, ...opts.extra } };
  return zip({ "manifest.json": enc.encode(JSON.stringify(manifest)), "application.bin": app, "application.dat": opts.init ?? initPacket(app) });
}

export function simBootloader(opts: { stale?: boolean; eraseMs?: number; corruptAt?: number; noReceiptAfter?: number } = {}) {
  const dev = {
    state: (opts.stale ? "stale" : "idle") as "idle" | "stale" | "sizes" | "erased" | "init" | "inited" | "receiving" | "received" | "valid" | "activated" | "reset",
    size: 0, image: [] as number[], init: [] as number[], prn: 0, packets: 0, receipts: 0, resets: 0, controls: [] as number[][],
  };
  const notify = (...b: number[]) => queueMicrotask(() => port.onNotify(new Uint8Array(b)));
  const port: LegacyPort = {
    onNotify: () => {},
    async control(bytes) {
      const [op, arg] = bytes; dev.controls.push([...bytes]);
      if (op === OP.RESET) { dev.resets++; dev.state = "reset"; return; }
      if (op === OP.START) {
        if (dev.state === "stale") return notify(OP.RESPONSE, OP.START, 2);
        dev.state = "sizes"; return;
      }
      if (op === OP.INIT && arg === 0) { dev.state = "init"; dev.init = []; return; }
      if (op === OP.INIT && arg === 1) { dev.state = "inited"; return notify(OP.RESPONSE, OP.INIT, 1); }
      if (op === OP.PRN_REQUEST) { dev.prn = bytes[1] | (bytes[2] << 8); return; }
      if (op === OP.RECEIVE) { dev.state = "receiving"; dev.image = []; dev.packets = 0; return; }
      if (op === OP.VALIDATE) {
        const init = new Uint8Array(dev.init), want = init[init.length - 2] | (init[init.length - 1] << 8);
        const ok = crc16(new Uint8Array(dev.image)) === want; if (ok) dev.state = "valid";
        return notify(OP.RESPONSE, OP.VALIDATE, ok ? 1 : 5);
      }
      if (op === OP.ACTIVATE) { dev.state = dev.state === "valid" ? "activated" : dev.state; return; }
    },
    async packet(bytes) {
      if (dev.state === "sizes") {
        dev.size = bytes[8] | (bytes[9] << 8) | (bytes[10] << 16) | (bytes[11] << 24); dev.state = "erased";
        setTimeout(() => port.onNotify(new Uint8Array([OP.RESPONSE, OP.START, 1])), opts.eraseMs ?? 5);
        return;
      }
      if (dev.state === "init") { dev.init.push(...bytes); return; }
      if (dev.state !== "receiving") return;
      const at = dev.image.length;
      dev.image.push(...bytes);
      if (opts.corruptAt !== undefined && at <= opts.corruptAt && opts.corruptAt < dev.image.length) dev.image[opts.corruptAt] ^= 0xff;
      dev.packets++;
      if (dev.image.length >= dev.size) { dev.state = "received"; return notify(OP.RESPONSE, OP.RECEIVE, 1); }
      if (dev.prn && dev.packets % dev.prn === 0 && !(opts.noReceiptAfter !== undefined && dev.image.length > opts.noReceiptAfter)) {
        dev.receipts++; const n = dev.image.length; notify(OP.PRN, n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255);
      }
    },
  };
  return { dev, port };
}
