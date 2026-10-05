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
const STRONG = 7; // the score at and above which a match is worth a DJ's attention

const BANDS: [string, number, number][] = [
  ["under 100", 0, 100],
  ["100-115", 100, 115],
  ["115-135", 115, 136],
  ["135-150", 136, 151],
  ["over 150", 151, 400],
];

const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

console.log(`\nDigging each tempo band, ${SAMPLES} real seeds per band\n`);
console.log(
  `  ${"band".padEnd(11)} ${"tracks".padStart(7)} ${"matches".padStart(8)} ${"7+".padStart(6)} ${"best".padStart(6)}  ${"can't fill a page"}`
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
  const strong: number[] = [];
  const tops: number[] = [];
  let thin = 0;

  for (const seed of seeds) {
    const all = findMatches(seed, "score", "balanced", 300);
    counts.push(all.length);
    strong.push(all.filter((m) => m.score >= STRONG).length);
    tops.push(all.length ? all[0].score : 0);
    if (all.length < PAGE) thin++;
  }

  const thinPct = ((100 * thin) / seeds.length).toFixed(0);
  console.log(
    `  ${label.padEnd(11)} ${String(total).padStart(7)} ${String(median(counts)).padStart(8)} ` +
      `${String(median(strong)).padStart(6)} ${median(tops).toFixed(1).padStart(6)}  ${thinPct}%`
  );
}

console.log(`
  matches / 7+ / best are MEDIANS across the sampled seeds, not totals.
  "can't fill a page" is the share of seeds returning fewer than ${PAGE} matches - a tester
  searching one of those sees a short, thin list, however many tracks the band holds.
`);
