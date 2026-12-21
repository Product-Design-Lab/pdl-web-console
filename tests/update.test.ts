import test from "node:test";
import assert from "node:assert";
import { send, awaitReturn, reconnect, check, RefusedError, NoRestartError, NotBackError, StoppedWaitingError, RETURN_LIMIT_MS, type UpdateHooks, type Progress } from "../src/lib/update.ts";
import { checkImage } from "../src/lib/ota.ts";
import type { UpdateImage } from "../src/lib/updatepkg.ts";
import { image, simDevice } from "./sim-device.ts";

/** Page hooks over the simulated device, on a clock that moves only when the flow sleeps. */
function hooks(port: Awaited<ReturnType<UpdateHooks["port"]>>, over: Partial<UpdateHooks> = {}) {
  let t = 0, pumping = false; const log: string[] = [], timers: { at: number; r: () => void }[] = [];
  const pump = () => {   // once the flow is idle, the earliest timer fires and the clock jumps to it
    if (pumping) return; pumping = true;
    setImmediate(() => { pumping = false; timers.sort((a, b) => a.at - b.at); const x = timers.shift(); if (x) { t = Math.max(t, x.at); x.r(); if (timers.length) pump(); } });
  };
  const h: UpdateHooks = {
    port: async () => port, linkLost: () => true, connect: async () => true, abandonConnect: () => { log.push("abandon"); },
    sleep: ms => new Promise<void>(r => { timers.push({ at: t + ms, r }); pump(); }), now: () => t, ...over,
  };
  return { h, log, steps: [] as Progress["step"][] };
}
const img = (name: string, slot: number | null): UpdateImage => { const bytes = image(600); return { name, bytes, info: checkImage(bytes)!, slot }; };

test("send: the image for the slot that is not running goes, named on the card", async () => {
  const { dev, port } = simDevice(), { h, steps } = hooks(port); const names: string[] = [];
  const r = await send(h, [img("for-slot-0.bin", 0), img("for-slot-1.bin", 1)], p => { steps.push(p.step); if (p.step === "sending") names.push(p.name); }, new AbortController().signal);
  assert.equal(r.name, "for-slot-1.bin"); assert.ok(dev.reset); assert.deepEqual([...new Set(names)], ["for-slot-1.bin"]);
  assert.ok(steps.includes("preparing"));
});
test("send: when the device refuses every image before any data, its own reason comes back", async () => {
  const { port } = simDevice({ rcOnUpload: 25 }), { h } = hooks(port);
  await assert.rejects(send(h, [img("a.bin", null)], () => {}, new AbortController().signal), (e: unknown) => e instanceof RefusedError && /other slot/.test(e.message));
});
test("awaitReturn: no link drop means the device did not restart", async () => {
  const { port } = simDevice(), { h } = hooks(port, { linkLost: () => false });
  await assert.rejects(awaitReturn(h, () => {}, new AbortController().signal), (e: unknown) => e instanceof NoRestartError);
});
test("awaitReturn: connects again once the link has dropped", async () => {
  let tries = 0; const { port } = simDevice(), { h } = hooks(port, { connect: async () => ++tries >= 3 });
  await awaitReturn(h, () => {}, new AbortController().signal); assert.equal(tries, 3);
});
test("Stop ends a connect attempt that hangs, and abandons it", async () => {
  const stop = new AbortController(); const { port } = simDevice();
  const { h, log } = hooks(port, { connect: () => { stop.abort(); return new Promise<boolean>(() => {}); } });
  await assert.rejects(reconnect(h, () => {}, stop.signal), (e: unknown) => e instanceof StoppedWaitingError);
  assert.deepEqual(log, ["abandon"]);
});
test("the time limit also ends a connect attempt that hangs", async () => {
  const { port } = simDevice(), { h, log } = hooks(port, { connect: () => new Promise<boolean>(() => {}) });
  await assert.rejects(reconnect(h, () => {}, new AbortController().signal), (e: unknown) => e instanceof NotBackError);
  assert.ok(log.length >= 1); assert.ok(h.now() >= RETURN_LIMIT_MS);
});
test("check: confirms the new image, retrying while the device stays silent", async () => {
  let silent = 2; const { dev, port } = simDevice({ drop: () => silent-- > 0 }), { h } = hooks(port);
  dev.slots.push({ slot: 1, image: 0, version: "2.0.0", hash: new Uint8Array(32).fill(2), active: false, confirmed: false, pending: true, permanent: false, bootable: true });
  dev.restart();
  const out = await check(h, new Uint8Array(32).fill(2), () => {}, new AbortController().signal);
  assert.deepEqual(out, { state: "confirmed", version: "2.0.0" });
});
test("the page starts the flow without passing the click on to it", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../src/routes/+page.svelte", import.meta.url), "utf8");
  assert.match(page, /oninstall=\{\(\) => runUpdate\(\)\}/);   // runUpdate's argument is the step to start from, not an event
});
