/* Replaying a recording (.cast, asciicast v2) in the terminal, like a video: play, pause, drag to any time.
 * parseCast reads the file; createReplay moves a position through the events and tells a sink what to draw.
 * Both are pure (no browser objects), so they are tested without a browser. */

export type CastEvent = [time: number, kind: string, data: string];
export interface Cast { width: number; height: number; timestamp?: number; title?: string; events: CastEvent[]; duration: number }

/** Read a .cast file. Throws an Error with a plain-words message when it is not a recording. */
export function parseCast(text: string): Cast {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  let head: any;
  try { head = JSON.parse(lines[0] ?? ""); } catch { head = null; }
  if (!head || typeof head !== "object" || head.version !== 2) throw new Error("This file is not a recording made by this console (it must be an asciicast v2 .cast file).");
  const events: CastEvent[] = [];
  for (const line of lines.slice(1)) {
    try {
      const e = JSON.parse(line);
      if (Array.isArray(e) && typeof e[0] === "number" && e[0] >= 0 && typeof e[1] === "string" && typeof e[2] === "string") events.push([e[0], e[1], e[2]]);
    } catch { /* a damaged line is skipped */ }
  }
  events.sort((a, b) => a[0] - b[0]);   // stable: events with the same time keep their order
  const width = Number.isInteger(head.width) && head.width > 0 ? head.width : 80;
  const height = Number.isInteger(head.height) && head.height > 0 ? head.height : 24;
  return { width, height, timestamp: head.timestamp, title: head.title, events, duration: events.length ? events[events.length - 1][0] : 0 };
}

/** 83.4 -> "1:23", 3725 -> "1:02:05". */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

export interface Sink {
  write(text: string): void;
  reset(): void;
  resize(cols: number, rows: number): void;
  marker(text: string): void;   // the latest marker at or before the position ("" when there is none)
}

export function createReplay(cast: Cast, sink: Sink) {
  let position = 0;
  let next = 0;   // index of the first event not drawn yet

  function size(data: string): [number, number] | null {
    const m = /^(\d+)x(\d+)$/.exec(data);
    return m ? [+m[1], +m[2]] : null;
  }

  /** Draw everything up to time t from a blank screen (used for the start and for dragging). */
  function seek(t: number) {
    position = Math.min(Math.max(t, 0), cast.duration);
    sink.reset();
    sink.resize(cast.width, cast.height);
    let out = "", marker = "";
    next = 0;
    while (next < cast.events.length && cast.events[next][0] <= position) {
      const [, kind, data] = cast.events[next++];
      if (kind === "o") out += data;
      else if (kind === "r") { const s = size(data); if (s) { if (out) { sink.write(out); out = ""; } sink.resize(s[0], s[1]); } }
      else if (kind === "m") marker = data;
    }
    if (out) sink.write(out);
    sink.marker(marker);
  }

  /** Move forward by dt seconds of playing time and draw the events passed. Returns true at the end. */
  function advance(dt: number): boolean {
    position = Math.min(position + dt, cast.duration);
    let out = "";
    while (next < cast.events.length && cast.events[next][0] <= position) {
      const [, kind, data] = cast.events[next++];
      if (kind === "o") out += data;
      else if (kind === "r") { const s = size(data); if (s) { if (out) { sink.write(out); out = ""; } sink.resize(s[0], s[1]); } }
      else if (kind === "m") sink.marker(data);
    }
    if (out) sink.write(out);
    return position >= cast.duration;
  }

  return { seek, advance, get position() { return position; }, get duration() { return cast.duration; } };
}
