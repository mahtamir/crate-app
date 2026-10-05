// Why does nearly every match score above 7?
//
//   npm run why          12 sample seeds
//   npm run why -- 30    steadier
//
// The score is a weighted average of six dimensions. If one of them returns roughly the same number
// for every candidate, it cannot help rank them - it just lifts the whole list. This scores real
// seeds against the real pool and reports, per dimension, what it gives the top sixteen versus the
// tail. A dimension with a high score and no gap between the two is dead weight in the ranking.
//
// No network, no writes.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";

const SAMPLES = Number(process.argv[2] || 12);
const DEPTH = 300;
const PAGE = 16;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// A spread of seeds rather than one band, so the answer is about the scoring and not about techno.
const seeds = [
  ...db.samplePlayableInBand(0, 115, Math.ceil(SAMPLES / 3)),
  ...db.samplePlayableInBand(115, 136, Math.ceil(SAMPLES / 3)),
  ...db.samplePlayableInBand(136, 400, Math.ceil(SAMPLES / 3)),
];

const top: Record<string, number[]> = {};
const tail: Record<string, number[]> = {};
const weights: Record<string, number> = {};

for (const seed of seeds) {
  const all = findMatches(seed, "score", "balanced", DEPTH);
  all.forEach((m, i) => {
    for (const p of m.parts ?? []) {
      weights[p.name] = p.weight;
      (i < PAGE ? (top[p.name] ??= []) : (tail[p.name] ??= [])).push(p.similarity);
    }
  });
}

console.log(`\n${seeds.length} seeds across all tempos, top ${PAGE} vs the tail of ${DEPTH}\n`);
console.log(`  ${"dimension".padEnd(18)} ${"weight".padStart(7)} ${"top 16".padStart(7)} ${"tail".padStart(7)} ${"gap".padStart(7)}   verdict`);

const names = Object.keys(weights).sort((a, b) => weights[b] - weights[a]);
for (const name of names) {
  const t = avg(top[name] ?? []);
  const l = avg(tail[name] ?? []);
  const gap = t - l;
  // A dimension earns its weight by telling the good matches from the rest. One that scores high
  // for everything is a floor under the whole list, not a way to order it.
  const verdict =
    gap < 0.05 ? (t > 0.7 ? "FLAT and high - lifts every score, ranks nothing" : "flat")
    : gap < 0.15 ? "weak separator"
    : "separates well";
  console.log(
    `  ${name.padEnd(18)} ${weights[name].toFixed(2).padStart(7)} ${t.toFixed(2).padStart(7)} ${l.toFixed(2).padStart(7)} ${gap.toFixed(2).padStart(7)}   ${verdict}`
  );
}

const floor = names.filter((n) => avg(top[n] ?? []) - avg(tail[n] ?? []) < 0.05 && avg(tail[n] ?? []) > 0.7);
const carried = floor.reduce((s, n) => s + weights[n], 0);
const totalW = Object.values(weights).reduce((a, b) => a + b, 0);
console.log(`
  "gap" is how much higher a dimension scores the first page than the tail. Near zero means it
  gives every candidate the same answer, so it cannot order them.`);
if (floor.length) {
  console.log(
    `  ${floor.join(", ")} carry ${((100 * carried) / totalW).toFixed(0)}% of the weight between them
  and separate nothing - that weight is a floor holding every score up.\n`
  );
}
