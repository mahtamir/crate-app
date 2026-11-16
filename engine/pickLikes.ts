// The small like count under the heart on Mahta's pick (home screen).
//
// What it shows: a base number for the day, plus the saves other people made of this pick since it was set, plus the viewer's own. The base
// is the same for everyone and moves every day: it is always a whole number from 7 to 11, and it never repeats the day before. Days are dealt
// out in bags of five - each bag is a shuffle of 7, 8, 9, 10, 11 - so any five days in a row use each number once, and the first number of a
// new bag is never the last of the one before. It is worked out from the date alone (no storage, nothing to keep in step), so the same day
// always gives the same number on every device. The first real save of the pick makes it one more, the next one more again, and so on.
//
// This file is pure: the count of saves is passed in, so it can be tested without a database (scripts/picklikestest.ts).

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

/** Bag number n, before the "not the same as yesterday" fix: a shuffle of 7..11 that depends only on n. */
function rawBag(n: number): number[] {
  const rnd = mulberry32(Math.imul(n + 1, 0x9e3779b1) ^ 0x5bd1e995);
  const a = Array.from({ length: SPAN }, (_, i) => LIKE_BASE_MIN + i);
  for (let i = SPAN - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Bag number n: the shuffle, with its first number swapped for its second if it would repeat the last number of the bag before. */
export function bagOf(n: number): number[] {
  const a = rawBag(n);
  if (n > 0 && a[0] === rawBag(n - 1)[SPAN - 1]) [a[0], a[1]] = [a[1], a[0]];   // the swap never touches the last place, so the next bag's check stays true
  return a;
}

/** The base number for a day, counting days from 1970-01-01 (UTC): always 7 to 11, never the same two days running. */
export function dailyBase(dayIndex: number): number {
  const n = Math.floor(dayIndex / SPAN);
  return bagOf(n)[dayIndex - n * SPAN];
}

/** The day a pick was set, as a day number (UTC). */
export const dayIndexOf = (iso: string): number => Math.floor(Date.parse(iso) / DAY_MS);

/**
 * The count to show for a pick: the day's base (the day it was set) plus the saves by OTHER devices since it was set. The viewer's own save is
 * added by the app, so it changes the moment they tap. `countSaves(itemId, sinceIso, excludeDeviceId)` is engine/saved.ts countSavedSince.
 */
export function likeCount(
  setAt: string,
  itemId: string,
  excludeDeviceId: string | null,
  countSaves: (itemId: string, sinceIso: string, excludeDeviceId: string | null) => number,
): number {
  return dailyBase(dayIndexOf(setAt)) + countSaves(itemId, setAt, excludeDeviceId);
}
