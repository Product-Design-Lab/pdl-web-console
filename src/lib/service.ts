/* The Bluetooth service that carries the console. Most devices use the Nordic UART Service; for the others the UUID comes from
 * the website that embeds the console (?service=UUID in the page's address) or from the person (the failure card).
 * Chrome lets a page use only the services it named when the device was chosen, so a new UUID always means choosing once more. */
import type { Store } from "./history.ts";

const BASE = "-0000-1000-8000-00805f9b34fb";
/** A UUID as Web Bluetooth wants it (128 bits, lower case), from the usual ways to write one: also short (ffe0, 0xFFE0),
 *  without dashes, or in braces. null when it is not a UUID. */
export function parseUuid(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/^\{(.*)\}$/, "$1").replace(/^0x/, "");
  if (/^([0-9a-f]{4}|[0-9a-f]{8})$/.test(t)) return t.padStart(8, "0") + BASE;
  const m = /^([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})$/.exec(t);
  return m ? m.slice(1).join("-") : null;
}

/** The services the embedding website names: ?service=UUID, more than once if its devices differ. invalid: one was not a UUID. */
export function servicesFromAddress(search: string): { services: string[]; invalid: boolean } {
  const given = new URLSearchParams(search).getAll("service"), services = given.map(parseUuid);
  return { services: services.filter(s => s !== null), invalid: services.includes(null) };
}

/* services that worked, entered by the person: tried again next time */
const KEY = "bleServices", MAX = 8;
export function loadServices(store: Store): string[] {
  try { const v = JSON.parse(store.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.map(s => (typeof s === "string" ? parseUuid(s) : null)).filter(s => s !== null).slice(0, MAX) : []; }
  catch { return []; }
}
export function saveService(store: Store, uuid: string) {
  try { store.setItem(KEY, JSON.stringify([uuid, ...loadServices(store).filter(s => s !== uuid)].slice(0, MAX))); } catch { /* storage full or blocked */ }
}

type Props = { notify?: boolean; indicate?: boolean; write?: boolean; writeWithoutResponse?: boolean };
/** Which characteristic sends to the device (rx) and which receives from it (tx), told by what each can do. One that does both
 *  serves as both, unless another is there only for writing. null when the service cannot carry a console. */
export function consoleChannels<C extends { properties: Props }>(all: C[]): { rx: C; tx: C } | null {
  const receives = (c: C) => !!(c.properties.notify || c.properties.indicate), sends = (c: C) => !!(c.properties.write || c.properties.writeWithoutResponse);
  const tx = all.find(c => receives(c) && !sends(c)) ?? all.find(receives);
  const rx = all.find(c => sends(c) && !receives(c)) ?? all.find(sends);
  return rx && tx ? { rx, tx } : null;
}

/** The link works but none of the services tried is a console. denied: Chrome was not asked for these when the device was chosen;
 *  unusable: the device has these, but they cannot both send and receive. */
export class NoConsoleError extends Error {
  denied: string[]; unusable: string[];
  constructor(denied: string[], unusable: string[]) { super("No console service found on the device"); this.name = "NoConsoleError"; this.denied = denied; this.unusable = unusable; }
}
/** What the failure card says and puts in its field. entered: the UUID the person gave for this attempt, if any. */
export function serviceAdvice(e: NoConsoleError, entered: string | null): { text: string; value: string } {
  if (entered && e.unusable.includes(entered)) return { text: "This service cannot both send and receive, so it cannot be a console. Try another UUID.", value: entered };
  if (entered && !e.denied.includes(entered)) return { text: "The device has no service with this UUID.", value: entered };
  if (e.denied.length) return { text: "Chrome needs you to choose the device once more to use this service.", value: e.denied[0] };
  return { text: "The device does not offer the usual console service. Enter the UUID of the one it uses.", value: "" };
}
