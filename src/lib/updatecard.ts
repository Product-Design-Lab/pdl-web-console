/* What the firmware update card shows. Pure: the page decides the state, the card draws it, tests cover the wording. */

import { NotBackError, NoRestartError } from "./update.ts";

export type UpdateState =
  | { kind: "choose" }
  | { kind: "ready"; name: string; version: string; size: string; mixed: boolean; from?: string | null }
  | { kind: "sending"; name: string; pct: number; sent: string; total: string; left: string }
  | { kind: "restarting"; seconds: number; step: "preparing" | "waiting" | "checking" }
  | { kind: "done"; version: string; before: string | null }
  | { kind: "error"; title: string; text: string; action: "retry" | "choose" | "none" };

/** The states that are asking for a file: a file dropped on the page goes to the card only then. */
export const takesFile = (s: UpdateState | null) => s?.kind === "choose" || s?.kind === "ready" || (s?.kind === "error" && s.action === "choose");

/** The card is busy while data moves or the device restarts: it cannot be closed then, only stopped. */
export const isBusy = (s: UpdateState | null) => s?.kind === "sending" || s?.kind === "restarting";

const RESTART_HINT_AFTER_S = 45;
export const restartHint = (s: number) => (s >= RESTART_HINT_AFTER_S ? "Still waiting for the device to come back." : "");

function leftWords(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 10) return "a few seconds left";
  if (s < 60) return "about " + Math.round(s / 5) * 5 + " s left";
  return "about " + Math.round(s / 60) + " min left";
}

const REDRAW_MS = 250, LEFT_EVERY_MS = 1000, SPEED_WINDOW_MS = 10000;
/** Upload progress for the screen. The upload reports every chunk (about 18 a second); the card is redrawn at most every 250 ms,
 *  without slowing the upload. Time left comes from the speed over the last 10 s, and its words change at most once a second,
 *  so it does not jitter. The last report (everything sent) always draws. */
export class ProgressMeter {
  start: number; samples: [number, number][] = []; drawnAt = -Infinity; leftAt = -Infinity; left = "";
  constructor(start: number) { this.start = start; }
  /** What to draw now, or null when the card was redrawn less than 250 ms ago. */
  next(sent: number, total: number, now: number): { pct: number; left: string } | null {
    this.samples.push([now, sent]);
    while (this.samples.length > 2 && now - this.samples[1][0] >= SPEED_WINDOW_MS) this.samples.shift();
    const done = sent >= total;
    if (!done && now - this.drawnAt < REDRAW_MS) return null;
    this.drawnAt = now;
    if (done) this.left = "";
    else if (now - this.leftAt >= LEFT_EVERY_MS) {
      this.leftAt = now;
      const [t0, s0] = this.samples[0], speed = (sent - s0) / ((now - t0) / 1000);
      this.left = now - this.start >= 3000 && speed > 0 ? leftWords((total - sent) / speed) : "";
    }
    return { pct: Math.floor(100 * sent / total), left: this.left };
  }
}

const isLinkDrop = (message: string) => /GATT|disconnect|Network|not connected/i.test(message);

/** Words for a failure, in the card's terms. `refused` is a refusal by the device itself (its own plain-words reason). */
export function errorState(e: unknown, refused: boolean): Extract<UpdateState, { kind: "error" }> {
  const m = e instanceof Error ? e.message : String(e);
  if (isLinkDrop(m)) return { kind: "error", title: "Update stopped", text: "The Bluetooth link dropped. Nothing was installed.", action: "retry" };
  if (refused) return { kind: "error", title: "Update refused", text: m, action: "choose" };
  if (e instanceof NotBackError) return { kind: "error", title: "Device not back", text: m, action: "retry" };
  if (e instanceof NoRestartError) return { kind: "error", title: "Device did not restart", text: m, action: "retry" };
  return { kind: "error", title: "Update stopped", text: m, action: "retry" };
}

export const revertedState = (version: string): Extract<UpdateState, { kind: "error" }> =>
  ({ kind: "error", title: "Went back to " + version, text: "The device restarted but did not keep the new version.", action: "retry" });

/** -1, 0 or 1: compares "1.2.3+45" style versions (major, minor, revision, then build number). */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => { const m = /^(\d+)\.(\d+)\.(\d+)(?:\+(\d+))?$/.exec(v.trim()); return m ? m.slice(1).map(x => Number(x ?? 0)) : null; };
  const x = parts(a), y = parts(b); if (!x || !y) return a === b ? 0 : NaN;
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** A note for the ready card when the file is not newer than what the device runs; a device that boots the newest image keeps its own then. */
export function versionNote(file: string, running: string | null | undefined): string {
  if (!running) return "";
  const c = compareVersions(file, running);
  return c === 0 ? "The device already runs this version" : c < 0 ? "This is older than the version on the device" : "";
}
