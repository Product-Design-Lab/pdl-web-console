/* Signal strength shown as bars. dBm is negative: closer to 0 is stronger. */

/** 0 to 4 bars: -60 or better 4, -70 3, -80 2, -90 1, weaker 0. */
export function barsFor(dbm: number): number {
  return dbm >= -60 ? 4 : dbm >= -70 ? 3 : dbm >= -80 ? 2 : dbm >= -90 ? 1 : 0;
}

export function describeSignal(dbm: number): string {
  const word = ["very weak", "weak", "fair", "good", "excellent"][barsFor(dbm)];
  return word + " (" + Math.round(dbm) + " dBm)";
}

/** A reading older than this is not shown as current (seconds). */
export const SIGNAL_MAX_AGE_S = 20;
