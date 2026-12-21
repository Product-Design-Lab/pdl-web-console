/* Devices this page has connected to before. The browser's own list of remembered devices is not always available
 * (it depends on the browser version and settings), so the page keeps a short list of its own: name, id and when it
 * was last used. A device the browser still remembers connects directly; one only in this list is found again through
 * the browser's device list, narrowed to its name. */

export interface Remembered { id: string; name: string; at: number; serial?: string }
export interface KnownEntry { id: string; name: string; at: number; direct: boolean; serial?: string }
export type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "bleHistory";
const MAX = 8;
const STALE_MS = 90 * 864e5;   // a row only this page remembers, unused for 90 days, is dropped

export function loadHistory(store: Store): Remembered[] {
  try {
    const v = JSON.parse(store.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter(e => e && typeof e.id === "string" && typeof e.name === "string" && e.name && typeof e.at === "number")
      .map(e => (typeof e.serial === "string" && e.serial ? { id: e.id, name: e.name, at: e.at, serial: e.serial } : { id: e.id, name: e.name, at: e.at })) : [];
  } catch { return []; }
}

function save(store: Store, list: Remembered[]) { try { store.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage full or blocked */ } }

/** The same physical device: same name and serial number. The browser can give one device a new id (after it was forgotten and
 *  chosen again), so the id alone is not enough; without a serial number two devices of one name cannot be told apart. */
const sameDevice = (a: { name: string; serial?: string }, b: { name: string; serial?: string }) => !!a.serial && a.serial === b.serial && a.name === b.name;

/** Note a successful connection (and, once read, the serial number): the newest first, one entry per device, a renamed device
 *  replaces its old entry, an older entry of the same device under another id is dropped, and so are long-unused rows. */
export function remember(store: Store, device: { id: string; name: string; serial?: string }, now = Date.now()) {
  if (!device.name) return;
  const list = loadHistory(store), prev = list.find(e => e.id === device.id);
  const serial = device.serial || prev?.serial;
  const entry: Remembered = serial ? { id: device.id, name: device.name, at: now, serial } : { id: device.id, name: device.name, at: now };
  const rest = list.filter(e => e.id !== device.id && !sameDevice(entry, e) && now - e.at < STALE_MS);
  save(store, [entry, ...rest]);
}

export function forgetEntry(store: Store, id: string) { save(store, loadHistory(store).filter(e => e.id !== id)); }

/** History plus the devices the browser still remembers; named ones only, one per id, the most recent first. */
export function mergeKnown(history: Remembered[], granted: { id: string; name: string }[]): KnownEntry[] {
  const out = new Map<string, KnownEntry>();
  for (const h of history) out.set(h.id, { ...h, direct: false });
  for (const g of granted) {
    if (!g.name) continue;
    const prev = out.get(g.id);
    out.set(g.id, { ...prev, id: g.id, name: g.name, at: prev?.at ?? 0, direct: true });
  }
  /* one row per physical device: of several ids with the same name and serial number, keep one the browser can reach directly, else the newest */
  const rows: KnownEntry[] = [];
  for (const e of [...out.values()].sort((a, b) => Number(b.direct) - Number(a.direct) || b.at - a.at)) {
    const twin = rows.find(r => sameDevice(r, e));
    if (twin) twin.at = Math.max(twin.at, e.at); else rows.push({ ...e });
  }
  return rows.sort((a, b) => b.at - a.at);
}

/** "SN 0042 · today 14:02": what tells two rows of the same name apart. Empty when there is nothing to say. */
export function rowDetail(e: { serial?: string; at: number }, now = Date.now()): string {
  const parts: string[] = [];
  if (e.serial) parts.push("SN " + e.serial);
  if (e.at > 0) {
    const d = new Date(e.at), today = new Date(now); today.setHours(0, 0, 0, 0);
    const days = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    parts.push(days <= 0 ? "today " + time : days === 1 ? "yesterday " + time : days < 7 ? days + " days ago" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  }
  return parts.join(" · ");
}
