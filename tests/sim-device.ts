/* A simulated MCUmgr device for the update tests, and a made-up MCUboot image. */
import assert from "node:assert";
import { smpFrame, SmpAssembler, OP_WRITE, OP_READ, GROUP_IMAGE, GROUP_OS, ID_IMAGE_STATE, ID_IMAGE_UPLOAD, ID_OS_RESET, type SmpPort, type Cbor } from "../src/lib/smp.ts";

export const image = (n: number, version = [1, 2, 3], build = 7) => {   // header 32 bytes, body, then a 4-byte TLV area (as MCUboot lays out a signed image)
  const d = new Uint8Array(n); d.set([0x3d, 0xb8, 0xf3, 0x96]); d[8] = 32; d[20] = version[0]; d[21] = version[1]; d[22] = version[2]; d[24] = build;
  const body = n - 32 - 4; new DataView(d.buffer).setUint32(12, body, true);
  for (let i = 32; i < 32 + body; i++) d[i] = (i * 7) & 255;
  d.set([0x07, 0x69, 4, 0], n - 4);
  return d;
};

/** A device that speaks SMP the way an MCUboot swap device does. */
export function simDevice(opts: { drop?: (len: number) => boolean; revert?: boolean; rcOnUpload?: number; confirmedAfter?: boolean } = {}) {
  const dev = {
    slots: [
      { slot: 0, image: 0, version: "1.0.0", hash: new Uint8Array(32).fill(1), active: true, confirmed: true, pending: false, permanent: false, bootable: true },
    ] as { slot: number; image: number; version: string; hash: Uint8Array; active: boolean; confirmed: boolean; pending: boolean; permanent: boolean; bootable: boolean }[],
    buf: new Uint8Array(0), received: 0, reset: false, tested: null as Uint8Array | null, confirmedHash: null as Uint8Array | null, sizes: [] as number[], total: 0, restart: () => {},
  };
  const asm = new SmpAssembler();
  const port: SmpPort = {
    onNotify: () => {},
    async write(bytes) {
      dev.sizes.push(bytes.length);
      if (opts.drop?.(bytes.length)) return;               // lost: no answer
      for (const f of asm.push(bytes)) {
        const reply = (body: { [k: string]: Cbor }) => queueMicrotask(() => port.onNotify(smpFrame(f.op + 1, f.group, f.id, f.seq, body)));
        if (f.group === GROUP_IMAGE && f.id === ID_IMAGE_STATE && f.op === OP_READ) {
          reply({ images: dev.slots.map(s => ({ ...s })) });
        } else if (f.group === GROUP_IMAGE && f.id === ID_IMAGE_UPLOAD) {
          if (opts.rcOnUpload) return reply({ err: { group: GROUP_IMAGE, rc: opts.rcOnUpload } });
          const off = Number(f.body.off), data = f.body.data as Uint8Array;
          if (f.body.len !== undefined) { dev.total = Number(f.body.len); dev.buf = new Uint8Array(dev.total); dev.received = 0; assert.equal((f.body.sha as Uint8Array).length, 32); }
          if (off !== dev.received) return reply({ rc: 0, off: dev.received });
          dev.buf.set(data, off); dev.received += data.length;
          if (dev.received === dev.total) dev.slots.push({ slot: 1, image: 0, version: "2.0.0", hash: new Uint8Array(32).fill(2), active: false, confirmed: false, pending: false, permanent: false, bootable: true });
          reply({ rc: 0, off: dev.received });
        } else if (f.group === GROUP_IMAGE && f.id === ID_IMAGE_STATE && f.op === OP_WRITE) {
          const h = f.body.hash as Uint8Array;
          if (f.body.confirm === true) { dev.confirmedHash = h; dev.slots.forEach(s => { if (s.active) s.confirmed = true; }); }
          else { dev.tested = h; dev.slots.find(s => !s.active)!.pending = true; }
          reply({ images: dev.slots });
        } else if (f.group === GROUP_OS && f.id === ID_OS_RESET) {
          dev.reset = true; reply({ rc: 0 });
        }
      }
    },
  };
  /** what the device looks like after it restarted */
  dev.restart = () => {
    if (opts.revert) { dev.slots = [dev.slots[0]]; return; }
    const [a, b] = dev.slots; a.active = false; b.active = true; b.pending = false; b.confirmed = opts.confirmedAfter === true;
    dev.slots = [b, a];
  };
  return { dev, port };
}

