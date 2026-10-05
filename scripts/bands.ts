// Is each tempo band actually usable, or just populated?
//
//   npm run bands          15 sample seeds per band
//   npm run bands -- 40    more samples, slower, steadier numbers
//
// Counting tracks in a band says nothing about whether digging there works. Matching is tempo-gated
// - a 128 BPM seed only reaches about 120-136 - so a band with plenty of tracks can still be useless
// if those tracks are spread thin across tempos and keys. This takes real tracks out of each band,
// runs the real engine on them, and reports what a tester would actually get back.
//
// No network and no writes: it scores what is already stored, so it is free to run as often as you
// like and tells you where to point the seed list next.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";

const SAMPLES = Number(process.argv[2] || 15);
const PAGE = 16; // what one page of results holds - a seed below this cannot even fill the screen
const DEPTH = 300; // how deep to rank before reading the curve off it

const BANDS: [string, number, number][] = [
  ["under 100", 0, 100],
  ["100-115", 100, 115],
  ["115-135", 115, 136],
  ["135-150", 136, 151],
  ["over 150", 151, 400],
];

/** Median kept to one decimal, for scores rather than counts. */
const median1 = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

console.log(`\nDigging each tempo band, ${SAMPLES} real seeds per band\n`);
console.log(
  `  ${"band".padEnd(11)} ${"tracks".padStart(7)} ${"matches".padStart(8)} ${"thin".padStart(5)}` +
    `  ${"#1".padStart(5)} ${"#16".padStart(5)} ${"#100".padStart(5)} ${"last".padStart(5)} ${"spread".padStart(7)}`
);

for (const [label, lo, hi] of BANDS) {
  // Random so a band is not judged by whichever tracks happen to be stored first - those arrived
  // together, from the same artists, and would look far better connected than the band really is.
  const seeds = db.samplePlayableInBand(lo, hi, SAMPLES);
  const total = db.countPlayableInBand(lo, hi);
  if (seeds.length === 0) {
    console.log(`  ${label.padEnd(11)} ${String(total).padStart(7)}   nothing playable to sample`);
    continue;
  }

  const counts: number[] = [];
  // The score at a few fixed depths, not just the best one. If rank 1 and rank 300 score the same,
  // the number on the card is decoration: it cannot tell a tester which match to try first.
  const at1: number[] = [];
  const at16: number[] = [];
  const at100: number[] = [];
  const atLast: number[] = [];
  let thin = 0;

  for (const seed of seeds) {
    const all = findMatches(seed, "score", "balanced", DEPTH);
    counts.push(all.length);
    if (all.length) {
      at1.push(all[0].score);
      at16.push(all[Math.min(PAGE - 1, all.length - 1)].score);
      at100.push(all[Math.min(99, all.length - 1)].score);
      atLast.push(all[all.length - 1].score);
    }
    if (all.length < PAGE) thin++;
  }

  const thinPct = ((100 * thin) / seeds.length).toFixed(0);
  const spread = median1(at1) - median1(atLast);
  console.log(
    `  ${label.padEnd(11)} ${String(total).padStart(7)} ${String(median(counts)).padStart(8)} ${(thinPct + "%").padStart(5)}` +
      `  ${median1(at1).toFixed(1).padStart(5)} ${median1(at16).toFixed(1).padStart(5)} ${median1(at100).toFixed(1).padStart(5)} ` +
      `${median1(atLast).toFixed(1).padStart(5)} ${spread.toFixed(1).padStart(7)}`
  );
}

console.log(`
  All MEDIANS across the sampled seeds. "thin" is the share returning under ${PAGE} matches.
  #1 / #16 / #100 / last are the score at that rank, and "spread" is #1 minus last.

  Spread is the one to watch. A small spread means the top match and the three-hundredth
  score nearly the same - so the number on the card cannot tell a tester which to try first,
  and ordering the list by it is close to ordering it at random.
`);
