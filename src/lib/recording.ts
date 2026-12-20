/* Session recording.
 *
 * The file layout is asciinema's "asciicast v2": a header line, then one JSON array per event,
 * [seconds since start, kind, data]. Kinds: "o" = bytes the device sent (as text), "i" = what the user typed,
 * "r" = terminal resized ("COLSxROWS"), "m" = a marker (reconnected, limit reached...). A full-screen program such as
 * `top` replays exactly as it ran, because every redraw is an event with its time. New kinds can be added later
 * (a chart sample, a value) and a reader that does not know a kind skips it.
 *
 * toText() is the second, lossy view: the device's output as plain text, with colours and cursor codes removed.
 */

/** Plain text of raw terminal output: escape codes removed, \r overwrites, \b erases, tabs padded. */
function stripToText(raw: string): string {
  const s = raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")      // OSC (window title...)
    .replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "")               // CSI (colours, cursor moves)
    .replace(/\x1b[()*+][0-9A-Za-z]/g, "")                   // character set selection
    .replace(/\x1b[@-Z\\-_=>78]/g, "");                      // other two-byte escapes
  const lines: string[] = [];
  let line: string[] = [], col = 0;
  const flush = () => { lines.push(line.join("").replace(/\s+$/, "")); line = []; col = 0; };
  for (const ch of s) {
    if (ch === "\n") flush();
    else if (ch === "\r") col = 0;
    else if (ch === "\b") { if (col > 0) col--; }
    else if (ch === "\t") { for (let n = 8 - (col % 8); n > 0; n--) { if (line[col] === undefined) line[col] = " "; col++; } }
    else if (ch < " " || ch === "\x7f") { /* other control characters: dropped */ }
    else line[col++] = ch;
  }
  if (line.length) flush();
  return lines.length ? lines.join("\n") + "\n" : "";
}

const RECORDING_LIMIT_CHARS = 20e6;   // about 20 MB of text; the recorder stops there and says so

type Meta = { title?: string; width?: number; height?: number; timestamp?: number };
type RecEvent = [number, "o" | "i" | "r" | "m", string];

function createRecorder(clockFn?: () => number) {
  const clock = clockFn || (() => performance.now());
  const events: RecEvent[] = [];
  let t0 = clock(), meta: Meta = {}, chars = 0, full = false, decoder = new TextDecoder("utf-8");
  const now = () => Math.round(clock() - t0) / 1000;
  function push(kind: RecEvent[1], data: string) {
    if (full) return;
    if (chars + data.length > RECORDING_LIMIT_CHARS) { full = true; events.push([now(), "m", "recording limit reached: later output is not saved"]); return; }
    chars += data.length;
    events.push([now(), kind, data]);
  }
  return {
    start(m: Meta) { meta = { ...m }; t0 = clock(); events.length = 0; chars = 0; full = false; decoder = new TextDecoder("utf-8"); },
    out(bytes: Uint8Array) { const s = decoder.decode(bytes, { stream: true }); if (s) push("o", s); },
    input(text: string) { push("i", text); },
    resize(cols: number, rows: number) { push("r", cols + "x" + rows); },
    marker(text: string) { push("m", text); },
    get count() { return events.length; },
    get full() { return full; },
    events() { return events.slice(); },
    toCast() {
      const head = { version: 2, width: meta.width || 80, height: meta.height || 24,
        timestamp: meta.timestamp || Math.floor(Date.now() / 1000), title: meta.title || "Console session",
        env: { TERM: "xterm-256color" } };
      return [JSON.stringify(head)].concat(events.map(e => JSON.stringify(e))).join("\n") + "\n";
    },
    toText() { return stripToText(events.filter(e => e[1] === "o").map(e => e[2]).join("")); },
  };
}

export { stripToText, createRecorder, RECORDING_LIMIT_CHARS };
