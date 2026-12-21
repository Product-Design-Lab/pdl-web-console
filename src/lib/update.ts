/* The firmware update as a flow over a few page hooks, so it is tested without a browser: send the image for the slot that
 * is not running, wait for the device to restart and come back, then check which image runs and confirm it.
 * Each step is its own function, so "Try again" after the restart only reconnects and checks, without sending again. */

import { SmpClient, SmpError, type SmpPort } from "./smp.ts";
import { install, finish, listImages, type InstallResult, type Outcome } from "./ota.ts";
import { forDevice, type UpdateImage } from "./updatepkg.ts";

export const DROP_WAIT_MS = 30_000;        // the link drops soon after the restart is asked for; no drop by then means no restart
export const RETURN_LIMIT_MS = 180_000;    // how long to wait for the device to come back
export const RECONNECT_EVERY_MS = 3_000;   // between attempts to connect again
export const CHECK_TRIES = 6, CHECK_EVERY_MS = 2_000, CHECK_TIMEOUT_MS = 4_000;   // right after a reconnect the link may not be encrypted yet and the device stays silent
const POLL_MS = 300;

/** What the flow needs from the page. */
export interface UpdateHooks {
  port(): Promise<SmpPort>;          // the update channel of the current link
  linkLost(): boolean;               // the link has dropped
  connect(): Promise<boolean>;       // one attempt to open the link again: true once connected
  abandonConnect(): void;            // give up an attempt that is still running
  sleep(ms: number): Promise<void>;
  now(): number;
}

export type Progress =
  | { step: "sending"; name: string; sent: number; total: number }
  | { step: "preparing" | "waiting" | "checking"; since: number };

export interface Sent extends InstallResult { name: string }

/** The device refused every image before taking any data; `cause` holds its own reason. */
export class RefusedError extends Error { cause: SmpError; constructor(cause: SmpError) { super(cause.message); this.name = "RefusedError"; this.cause = cause; } }
/** The link never dropped after the restart was asked for. */
export class NoRestartError extends Error { constructor() { super("The device did not restart, so the new version is not running yet. It starts at the device's next restart."); this.name = "NoRestartError"; } }
/** The device did not come back in time. */
export class NotBackError extends Error { constructor() { super("The device has not come back yet. When it is on and in range, try again to check which version it runs."); this.name = "NotBackError"; } }
/** The person stopped waiting for the device. */
export class StoppedWaitingError extends Error { constructor() { super("Stopped waiting. Try again later to check which version the device runs."); this.name = "StoppedWaitingError"; } }

/** Send the image for the slot that is not running (asking the device which one runs). If the device refuses an image before
 *  taking any data, the next one is tried: an image built for one slot is refused by the other. */
export async function send(h: UpdateHooks, images: UpdateImage[], show: (p: Progress) => void, signal: AbortSignal): Promise<Sent> {
  const client = new SmpClient(await h.port());
  let running: number | null = null;
  try { running = (await listImages(client)).find(i => i.active && i.image === 0)?.slot ?? null; } catch (_) { /* not known: forDevice then offers every image */ }
  let refusal: SmpError | null = null;
  for (const f of forDevice(images, running)) {
    let sent = 0;
    try {
      const r = await install(client, f.bytes, {
        signal,
        progress: (d, t) => { sent = d; show({ step: "sending", name: f.name, sent: d, total: t }); },
        phase: p => { if (p === "test") show({ step: "preparing", since: h.now() }); },
      });
      return { ...r, name: f.name };
    } catch (e) { if (sent > 0 || !(e instanceof SmpError)) throw e; refusal = e; }
  }
  throw refusal ? new RefusedError(refusal) : new Error("There is no image to send.");
}

/** Wait for the link to drop at the restart, then connect again until the device is back. */
export async function awaitReturn(h: UpdateHooks, show: (p: Progress) => void, signal: AbortSignal): Promise<number> {
  const since = h.now();
  while (!h.linkLost()) {
    if (signal.aborted) throw new StoppedWaitingError();
    if (h.now() - since >= DROP_WAIT_MS) throw new NoRestartError();
    show({ step: "waiting", since }); await h.sleep(POLL_MS);
  }
  return reconnect(h, show, signal, since);
}

/** Connect again until the device answers, within the time limit; Stop and the limit also end an attempt that hangs. */
export async function reconnect(h: UpdateHooks, show: (p: Progress) => void, signal: AbortSignal, since = h.now()): Promise<number> {
  const deadline = h.sleep(Math.max(0, RETURN_LIMIT_MS - (h.now() - since)));   // one timer for the whole wait
  for (;;) {
    if (signal.aborted) throw new StoppedWaitingError();
    const left = RETURN_LIMIT_MS - (h.now() - since);
    if (left <= 0) throw new NotBackError();
    show({ step: "waiting", since });
    if (await first(h.sleep(Math.min(RECONNECT_EVERY_MS, left)), signal) === STOPPED) continue;
    const r = await first(h.connect().catch(() => false), signal, deadline);
    if (r === true) return since;
    if (r === STOPPED || r === LATE) h.abandonConnect();
  }
}

/** Ask which image runs: confirm the new one, or report that the device went back. */
export async function check(h: UpdateHooks, expected: Uint8Array, show: (p: Progress) => void, signal: AbortSignal, since = h.now()): Promise<Outcome> {
  show({ step: "checking", since });
  for (let tries = 1; ; tries++) {
    try { return await finish(new SmpClient(await h.port(), CHECK_TIMEOUT_MS), expected); }
    catch (e) { if (tries >= CHECK_TRIES || signal.aborted) throw e; await h.sleep(CHECK_EVERY_MS); }
  }
}

const STOPPED = Symbol("stopped"), LATE = Symbol("late");
/** Whichever comes first: the promise, Stop, or (when given) the deadline. */
function first<T>(p: Promise<T>, signal: AbortSignal, deadline?: Promise<void>): Promise<T | typeof STOPPED | typeof LATE> {
  if (signal.aborted) return Promise.resolve(STOPPED);
  return new Promise(resolve => {
    const stop = () => resolve(STOPPED);
    signal.addEventListener("abort", stop, { once: true });
    const done = (v: T | typeof STOPPED | typeof LATE) => { signal.removeEventListener("abort", stop); resolve(v); };
    p.then(done);
    deadline?.then(() => done(LATE));
  });
}
