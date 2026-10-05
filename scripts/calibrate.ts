// Where does the live score curve actually sit? Read before setting the score range.
//
//   npm run calibrate          40 seeds across all tempos
//   npm run calibrate -- 80    steadier
//
// The score range in engine/match.ts (SCORE_FLOOR / SCORE_CEIL) has to be set from the pool it will
// run on. It was first set from a dev copy that scored lower than the live pool, so on the live
// server seven matches read 10.0 and the first page piled against the ceiling. This prints the real
// curve - the raw score at rank 1, 16, 100 and last, per seed, then the spread of those across
// seeds - and what floor and ceiling they imply. Read-only, no network.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches, SCORE_FLOOR, SCORE_CEIL } from "../engine/match";

const SAMPLES = Number(process.argv[2] || 40);
const third = Math.ceil(SAMPLES / 3);
const seeds = [
  ...db.samplePlayableInBand(0, 115, third),
  ...db.samplePlayableInBand(115, 136, third),
  ...db.samplePlayableInBand(136, 400, third),
];

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))] : 0;
};

const rank1: number[] = [], rank16: number[] = [], rank100: number[] = [], rankLast: number[] = [];
for (const seed of seeds) {
  const all = findMatches(seed, "score", "balanced", 300);
  if (all.length < 16) continue;
  // As a share of what the seed could reach, which is what the score range is applied to
  const raw = (i: number) => (all[Math.min(i, all.length - 1)].rawScore ?? 0) / 10 / (all[0].reach ?? 1);
  rank1.push(raw(0));
  rank16.push(raw(15));
  rank100.push(raw(99));
  rankLast.push(raw(all.length - 1));
}

const row = (label: string, xs: number[]) =>
  console.log(
    `  ${label.padEnd(10)} low ${q(xs, 0.05).toFixed(2)}   typical ${q(xs, 0.5).toFixed(2)}   high ${q(xs, 0.95).toFixed(2)}`
  );

console.log(`\nRaw similarity (0-1) at each rank, across ${rank1.length} seeds. low/high are the 5th/95th percentile.\n`);
row("rank 1", rank1);
row("rank 16", rank16);
row("rank 100", rank100);
row("last (300)", rankLast);

// Floor under the weakest typical tail, ceiling over all but the very best top matches - so a 10
// means something and a 0 is reserved for something genuinely off, not for an ordinary deep match.
const floor = Math.max(0, q(rankLast, 0.05) - 0.03);
const ceil = Math.min(1, q(rank1, 0.95) + 0.01);
const toScore = (v: number) => Math.round(Math.min(1, Math.max(0, (v - floor) / (ceil - floor))) * 100) / 10;

console.log(`\n  Range in use:     SCORE_FLOOR = ${SCORE_FLOOR.toFixed(2)}   SCORE_CEIL = ${SCORE_CEIL.toFixed(2)}`);
console.log(`  Suggested range:  SCORE_FLOOR = ${floor.toFixed(2)}   SCORE_CEIL = ${ceil.toFixed(2)}`);
const drift = Math.max(Math.abs(floor - SCORE_FLOOR), Math.abs(ceil - SCORE_CEIL));
console.log(drift > 0.03 ? `  -> differs by ${drift.toFixed(2)}: worth updating.` : `  -> within 0.03 of what is in use: leave it.`);
console.log(`\n  A typical seed would then read:`);
console.log(`    first match      ${toScore(q(rank1, 0.5)).toFixed(1)}`);
console.log(`    16th (page 1)    ${toScore(q(rank16, 0.5)).toFixed(1)}`);
console.log(`    100th            ${toScore(q(rank100, 0.5)).toFixed(1)}`);
console.log(`    300th            ${toScore(q(rankLast, 0.5)).toFixed(1)}`);
console.log(`
  Nothing here is applied. It prints; engine/match.ts keeps whatever it already has.
`);
