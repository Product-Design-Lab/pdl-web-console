/* A simulated bootloader that takes Nordic's legacy serial DFU (HCI packets in SLIP frames), for the serial update tests.
 * It checks each frame (escapes, header checksum, CRC-16, packet number), acknowledges it as the real bootloader does (a
 * header-only frame naming the packet number it waits for next; a packet with another number is thrown away and acknowledged too), and keeps what it was sent. A port with no bootloader on it never answers. */
import { crc16 } from "../src/lib/legacydfu.ts";
import { PACKET, type SerialDfuPort } from "../src/lib/serialdfu.ts";

export function simSerialBootloader(opts: { silent?: boolean; stopAnsweringAfter?: number; staleAnswerAt?: number; chunks?: number } = {}) {
  const dev = { packets: [] as { seq: number; type: number; payload: Uint8Array }[], bad: [] as string[], size: 0, image: [] as number[], init: [] as number[], started: false, stopped: false, writes: 0, expected: 1, discarded: 0 };
  let buf: number[] = [], inFrame = false, esc = false;
  const port: SerialDfuPort = {
    onData: () => {},
    async write(bytes) {
      dev.writes++;
      for (const b of bytes) {
        if (b === 0xc0) { if (inFrame && buf.length) take(Uint8Array.from(buf)); buf = []; inFrame = true; continue; }
        if (!inFrame) continue;
        if (esc) { buf.push(b === 0xdc ? 0xc0 : b === 0xdd ? 0xdb : -1); esc = false; continue; }
        if (b === 0xdb) { esc = true; continue; }
        buf.push(b);
      }
    },
  };
  const answer = (next: number) => {
    const h0 = (next << 3) | (0 << 6), h1 = 0, h2 = 0, h3 = (~(h0 + h1 + h2) + 1) & 0xff, frame = [0xc0, h0, h1, h2, h3, 0xc0];
    const parts = opts.chunks ?? 1, cut = Math.ceil(frame.length / parts);   // a real port may hand the answer over in pieces
    for (let i = 0; i < frame.length; i += cut) { const piece = Uint8Array.from(frame.slice(i, i + cut)); queueMicrotask(() => port.onData(piece)); }
  };
  function take(f: Uint8Array) {
    if (f.includes(-1 as never)) { dev.bad.push("bad escape"); return; }
    const [h0, h1, h2, h3] = f, len = (h1 >> 4) | (h2 << 4), seq = h0 & 7;
    if (((h0 + h1 + h2 + h3) & 0xff) !== 0) { dev.bad.push("header checksum"); return; }
    if ((h1 & 15) !== 14 || !(h0 & 0x80) || !(h0 & 0x40)) { dev.bad.push("header flags"); return; }
    if (f.length !== 4 + len + 2) { dev.bad.push("length " + f.length + " for " + len); return; }
    const c = crc16(f.subarray(0, 4 + len)); if (f[4 + len] !== (c & 255) || f[5 + len] !== c >> 8) { dev.bad.push("crc"); return; }
    if (((h0 >> 3) & 7) !== (seq + 1) % 8) { dev.bad.push("next number"); return; }
    if (seq !== dev.expected) { dev.discarded++; answer(dev.expected); return; }
    dev.expected = (seq + 1) % 8;
    const p = f.subarray(4, 4 + len), type = p[0] | (p[1] << 8);
    dev.packets.push({ seq, type, payload: p.slice(4) });
    if (type === PACKET.START) { dev.size = p[16] | (p[17] << 8) | (p[18] << 16) | (p[19] << 24); dev.started = true; }
    if (type === PACKET.INIT) dev.init.push(...p.slice(4, p.length - 2));
    if (type === PACKET.DATA) dev.image.push(...p.slice(4));
    if (type === PACKET.STOP) dev.stopped = true;
    if (opts.silent || (opts.stopAnsweringAfter !== undefined && dev.packets.length > opts.stopAnsweringAfter)) return;
    answer(opts.staleAnswerAt === dev.packets.length ? seq : dev.expected);
  }
  return { dev, port };
}
