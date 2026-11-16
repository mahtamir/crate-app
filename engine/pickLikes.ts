// The small count under the heart on Mahta's pick (home screen). Pure: the number of saves is passed in, so it is tested without a database
// (scripts/picklikestest.ts). The route adds what other devices saved since the pick was set; the app adds this device's own.

export const LIKE_BASE_MIN = 7;
export const LIKE_BASE_MAX = 11;
const SPAN = LIKE_BASE_MAX - LIKE_BASE_MIN + 1;
const DAY_MS = 86_400_000;

/** A small deterministic random-number source (mulberry32): the same seed always gives the same sequence. */
function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ordering number n: a fixed shuffle that depends only on n. */
function rawBag(n: number): number[] {
  const rnd = mulberry32(Math.imul(n + 1, 0x9e3779b1) ^ 0x5bd1e995);
  const a = Array.from({ length: SPAN }, (_, i) => LIKE_BASE_MIN + i);
  for (let i = SPAN - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Ordering number n, adjusted at its start so it joins on to the one before. */
export function bagOf(n: number): number[] {
  const a = rawBag(n);
  if (n > 0 && a[0] === rawBag(n - 1)[SPAN - 1]) [a[0], a[1]] = [a[1], a[0]];
  return a;
}

/** The value for a day (days counted from 1970-01-01, UTC). */
export function dailyBase(dayIndex: number): number {
  const n = Math.floor(dayIndex / SPAN);
  return bagOf(n)[dayIndex - n * SPAN];
}

/** The day a pick was set, as a day number (UTC). */
export const dayIndexOf = (iso: string): number => Math.floor(Date.parse(iso) / DAY_MS);

/**
 * The count to show for a pick: the day's value plus the saves by OTHER devices since it was set. `countSaves` is engine/saved.ts countSavedSince.
 */
export function likeCount(
  setAt: string,
  itemId: string,
  excludeDeviceId: string | null,
  countSaves: (itemId: string, sinceIso: string, excludeDeviceId: string | null) => number,
): number {
  return dailyBase(dayIndexOf(setAt)) + countSaves(itemId, setAt, excludeDeviceId);
}
