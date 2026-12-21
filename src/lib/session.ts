/* Small pure helpers for the title bar: status wording, saving, connection details, subtitle. */
import { describeSignal } from "./signal.ts";

export type Status = "idle" | "connecting" | "connected" | "lost" | "replay";
export type Transport = "ble" | "usb" | null;

const NAME = { ble: "Bluetooth", usb: "USB" } as const;

/** The status as words and a mark that does not depend on colour. */
export function statusView(status: Status, transport: Transport): { label: string; mark: string } {
  switch (status) {
    case "connected": return { label: "Connected", mark: "" };   // the Bluetooth or USB symbol next to it says how
    case "connecting": return { label: "Connecting…", mark: "…" };
    case "lost": return { label: "Connection lost", mark: "" };   // the red symbol and the words say it; a "!" would only repeat them
    case "replay": return { label: "Replay", mark: "" };   // a drawn play symbol stands in for the mark
    default: return { label: "Not connected", mark: "–" };
  }
}

export const SAVE_CHOICES = [
  { kind: "cast", label: "Save recording as .cast", done: "Recording saved" },       // the visible text is the accessible name
  { kind: "text", label: "Save plain-text transcript", done: "Text transcript saved" },
] as const;

export const THEME_CHOICES = [
  { id: "system", label: "System" }, { id: "light", label: "Light" }, { id: "dark", label: "Dark" }, { id: "aubergine", label: "Aubergine" },
] as const;

export function savedMessage(kind: "cast" | "text"): string { return SAVE_CHOICES.find(c => c.kind === kind)!.done; }

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h} h ${m} min` : m ? `${m} min ${sec} s` : `${sec} s`;
}
export function formatBytes(n: number): string { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB"; }

export interface DetailInput {
  transport: Transport; name: string; signalDbm: number | null;
  connectedAt: number | null; lastActivityAt: number | null; bytesIn: number; bytesOut: number; now: number;
}
/** Rows for the connection popover. A value that is not known is left out, never invented. */
export function connectionDetails(d: DetailInput): [string, string][] {
  const rows: [string, string][] = [];
  if (d.transport) rows.push(["Connection", NAME[d.transport]]);
  if (d.name) rows.push(["Device", d.name]);
  if (d.transport === "ble" && d.signalDbm !== null) rows.push(["Signal", describeSignal(d.signalDbm)]);
  if (d.connectedAt !== null) rows.push(["Connected for", formatDuration((d.now - d.connectedAt) / 1000)]);
  if (d.lastActivityAt !== null) rows.push(["Last activity", formatDuration((d.now - d.lastActivityAt) / 1000) + " ago"]);
  if (d.bytesIn || d.bytesOut) rows.push(["Data", "↓ " + formatBytes(d.bytesIn) + "   ↑ " + formatBytes(d.bytesOut)]);
  return rows;
}

/** What the device itself reports (Device Information service), one labelled row each, so it is clear none of it is
 *  built into the page. The name comes from Bluetooth or the port, the rest from the device. */
export function deviceRows(info: { manufacturer?: string; model?: string; serial?: string; firmware?: string }, name: string): [string, string][] {
  const rows: [string, string][] = [];
  if (name) rows.push(["Name", name]);
  if (info.manufacturer) rows.push(["Manufacturer", info.manufacturer]);
  if (info.model) rows.push(["Model", info.model]);
  if (info.serial) rows.push(["Serial number", info.serial]);
  if (info.firmware) rows.push(["Firmware", info.firmware.replace(/^firmware\s+/i, "")]);
  return rows;
}

/* Terminal accessibility: a screen reader gets everything a normal session prints, but a full-screen dashboard (the
 * alternate screen, used by top) is redrawn every second, so it is not read out; it gets a description instead. */
export function terminalReading(alternateScreen: boolean): { screenReaderMode: boolean; label: string } {
  return alternateScreen
    ? { screenReaderMode: false, label: "Live dashboard. It updates every second and is not read out. Press Q or Control C to leave it." }
    : { screenReaderMode: true, label: "Console output and input" };
}
