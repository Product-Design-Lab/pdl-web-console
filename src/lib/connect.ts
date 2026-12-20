/* Wording and decisions for the Bluetooth connect screen, kept pure so they can be tested. */
import { NOTIFY_STEP } from "./help.ts";

/** With no remembered device there is nothing to choose from: the click goes straight to Chrome's own chooser. That call
 *  must happen inside the click (Web Bluetooth needs a user gesture), so nothing asynchronous may come first. */
export function bluetoothClick(knownCount: number): "chooser" | "list" { return knownCount === 0 ? "chooser" : "list"; }

export type Phase = "waiting" | "connecting" | "preparing" | "connected";
/** The phase of an attempt, from the last line of its log. */
export function phaseOf(lastLine: string): Phase {
  if (!lastLine || lastLine.startsWith("Waiting for you")) return "waiting";
  if (lastLine.startsWith(NOTIFY_STEP) || lastLine.startsWith("Console is ready") || lastLine.startsWith("Port is open")) return "preparing";
  if (lastLine.startsWith("Connected")) return "connected";
  return "connecting";
}
export function phaseText(p: Phase, name: string | null): string {
  switch (p) {
    case "waiting": return "Waiting for device selection…";
    case "connecting": return name ? "Connecting to " + name + "…" : "Connecting…";
    case "preparing": return "Preparing the console…";
    default: return "Connected";
  }
}

/** Help shown while waiting. Depends on how long the current step has taken; the words change only at the thresholds. */
export function waitHint(waitedSeconds: number, lastLine: string, attempt: "ble" | "serial"): string {
  if (waitedSeconds >= 4 && lastLine.startsWith(NOTIFY_STEP)) return "The device may be asking to pair. Watch for a pairing request from your computer's Bluetooth (a notification or a small window) and enter the passkey for the device.";
  if (waitedSeconds < 6) return "";
  return attempt === "ble"
    ? "Still waiting. Check that the device is on and close to the computer, and that no other app or computer is connected to it."
    : "Still waiting. Check that no other program or browser tab is using the port.";
}

export function elapsedText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

export function recoveryHeading(name: string | null): string { return name ? "Couldn't Connect to " + name : "Couldn't Connect over Bluetooth"; }
export const RECOVERY_ACTIONS = { primary: "Try Again", secondary: "Choose Another Device" } as const;

/** The one text a screen reader is told about the connect screen. It never contains the running timer, so it changes only
 *  when the phase, the help or the outcome changes. A success is announced by the title bar, not here. */
export function liveMessage(s: { busy: boolean; phase: Phase; name: string | null; hint: string; failure: { name: string | null; text: string } | null }): string {
  if (s.busy) return s.phase === "connected" ? "" : [phaseText(s.phase, s.name), s.hint].filter(Boolean).join(" ");
  if (s.failure) return recoveryHeading(s.failure.name) + ". " + s.failure.text;
  return "";
}
