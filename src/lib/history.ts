/* Devices this page has connected to before. The browser's own list of remembered devices is not always available
 * (it depends on the browser version and settings), so the page keeps a short list of its own: name, id and when it
 * was last used. A device the browser still remembers connects directly; one only in this list is found again through
 * the browser's device list, narrowed to its name. */

export interface Remembered { id: string; name: string; at: number }
export interface KnownEntry { id: string; name: string; at: number; direct: boolean }
export type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "bleHistory";
const MAX = 8;

export function loadHistory(store: Store): Remembered[] {
  try {
    const v = JSON.parse(store.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter(e => e && typeof e.id === "string" && typeof e.name === "string" && e.name && typeof e.at === "number") : [];
  } catch { return []; }
}

function save(store: Store, list: Remembered[]) { try { store.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* storage full or blocked */ } }

/** Note a successful connection: the newest first, one entry per device, a renamed device replaces its old entry. */
export function remember(store: Store, device: { id: string; name: string }, now = Date.now()) {
  if (!device.name) return;
  const rest = loadHistory(store).filter(e => e.id !== device.id);
  save(store, [{ id: device.id, name: device.name, at: now }, ...rest]);
}

export function forgetEntry(store: Store, id: string) { save(store, loadHistory(store).filter(e => e.id !== id)); }

/** History plus the devices the browser still remembers; named ones only, one per id, the most recent first. */
export function mergeKnown(history: Remembered[], granted: { id: string; name: string }[]): KnownEntry[] {
  const out = new Map<string, KnownEntry>();
  for (const h of history) out.set(h.id, { ...h, direct: false });
  for (const g of granted) {
    if (!g.name) continue;
    const prev = out.get(g.id);
    out.set(g.id, { id: g.id, name: g.name, at: prev?.at ?? 0, direct: true });
  }
  return [...out.values()].sort((a, b) => b.at - a.at);
}
