// Page 1 with energy in the score, and page 1 without it. Read-only.
//
//   npm run energytest              12 seeds, both orders side by side
//   npm run energytest -- 30        more seeds
//   npm run energytest -- blind     hides which side is which until the key at the end
//   npm run energytest -- blind 30  both
//
// WHY THIS EXISTS
// `npm run why` measured energy over 30 seeds and ~9,000 comparisons: it gives the top sixteen 0.89
// and the tail of three hundred 0.84. A gap of 0.04 cannot order a list. Danceability is worse at
// 0.02. Between them that is a quarter of the scoring weight that lifts every score and ranks
// nothing - and on one real page energy did worse than nothing, taking the top slot for a track the
// listener rejected off one she preferred.
//
// That the four soft dimensions are flat is measured. That taking energy out makes pages BETTER is
// not - it is a judgment, and the only instrument that can settle it is a DJ's ears. So this prints
// what would change and leaves the verdict to a person.
//
// HOW TO JUDGE IT
// Run with `blind` so the output does not tell you which order the engine preferred. For each seed
// you get two tracks, A and B. Play the seed in Crate, then play A and B, and write down which one
// you would actually have mixed. The key at the very bottom says which was which - don't read it
// until you have decided all of them.
//
// Set the pass mark BEFORE looking: the new order has to win at least 7 of 10 to be worth shipping.
// 6 or fewer and it goes in the bin. Picking that line after seeing the results is how a wrong call
// gets made (see CLAUDE.md).
//
// Nothing is written. No network. The app is untouched: this flips the switch inside its own process
// only, so testers see exactly what they saw before.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";
import type { AnalyzedTrack } from "../engine/types";

const PAGE = 16;
const DEPTH = 300;

const args = process.argv.slice(2).filter((a) => a !== "--");
const BLIND = args.some((a) => a.toLowerCase() === "blind");
const SAMPLES = Number(args.find((a) => !Number.isNaN(Number(a))) || 12);

/** The same search, with energy scored as it is today or left out of the score entirely. */
function run(seed: AnalyzedTrack, withEnergy: boolean) {
  if (withEnergy) delete process.env.CRATE_NO_ENERGY_SCORE;
  else process.env.CRATE_NO_ENERGY_SCORE = "1";
  const r = findMatches(seed, "score", "balanced", DEPTH);
  delete process.env.CRATE_NO_ENERGY_SCORE;
  return r;
}

const third = Math.ceil(SAMPLES / 3);
const seeds = [
  ...db.samplePlayableInBand(0, 115, third),
  ...db.samplePlayableInBand(115, 136, third),
  ...db.samplePlayableInBand(136, 400, third),
];

if (seeds.length === 0) {
  console.log("\nNo playable tracks to sample.\n");
  process.exit(0);
}

const name = (t: AnalyzedTrack) => `${t.artist} - ${t.title}`;
const key: string[] = [];
let changed = 0;
let topChanged = 0;

console.log(`\nWhat taking energy out of the score would do  ·  ${seeds.length} seeds`);
console.log(BLIND ? `Blind: A and B are in random order. The key is at the bottom.\n` : `Side by side: NOW is today's order, NEW is without energy.\n`);

for (const seed of seeds) {
  const now = run(seed, true);
  const next = run(seed, false);
  if (now.length === 0 || next.length === 0) continue;

  const pageNow = now.slice(0, PAGE);
  const pageNext = next.slice(0, PAGE);
  const idsNow = new Set(pageNow.map((m) => m.track.id));
  const idsNext = new Set(pageNext.map((m) => m.track.id));
  const promoted = pageNext.filter((m) => !idsNow.has(m.track.id));
  const dropped = pageNow.filter((m) => !idsNext.has(m.track.id));
  const sameTop = pageNow[0].track.id === pageNext[0].track.id;

  if (promoted.length === 0 && sameTop) continue;
  changed++;
  if (!sameTop) topChanged++;

  console.log(`SEED  ${name(seed)}`);
  console.log(`      ${Math.round(seed.bpm)} BPM  ·  energy ${seed.energy === null ? "-" : seed.energy.toFixed(2)}`);

  if (BLIND) {
    // Only the #1 slot, because that is the comparison a person can actually hold in their head:
    // "of these two, which would I have mixed?" Randomised so the layout gives nothing away.
    if (sameTop) {
      console.log(`      top match unchanged; ${promoted.length} other track${promoted.length > 1 ? "s" : ""} moved onto page 1\n`);
      continue;
    }
    const flip = Math.random() < 0.5;
    const a = flip ? pageNext[0] : pageNow[0];
    const b = flip ? pageNow[0] : pageNext[0];
    console.log(`        A   ${name(a.track)}   ${Math.round(a.track.bpm)} BPM`);
    console.log(`        B   ${name(b.track)}   ${Math.round(b.track.bpm)} BPM`);
    console.log(`      which of A or B would you mix with the seed?\n`);
    key.push(`${name(seed)}  ->  A is ${flip ? "NEW" : "NOW"}, B is ${flip ? "NOW" : "NEW"}`);
  } else {
    console.log(`        NOW #1   ${name(pageNow[0].track)}   ${pageNow[0].score.toFixed(1)}`);
    console.log(`        NEW #1   ${name(pageNext[0].track)}   ${pageNext[0].score.toFixed(1)}${sameTop ? "   (same track)" : ""}`);
    for (const m of promoted.slice(0, 3)) {
      const was = now.findIndex((x) => x.track.id === m.track.id);
      console.log(`        UP       ${name(m.track)}   (was ${was < 0 ? "off the list" : "#" + (was + 1)})`);
    }
    for (const m of dropped.slice(0, 3)) {
      const to = next.findIndex((x) => x.track.id === m.track.id);
      console.log(`        DOWN     ${name(m.track)}   (now ${to < 0 ? "off the list" : "#" + (to + 1)})`);
    }
    console.log("");
  }
}

console.log(`${changed} of ${seeds.length} first pages would change. The top match changes on ${topChanged}.`);
if (changed === 0) {
  console.log(`
  Energy is carrying 0.15 of the weight and changing nothing on any of these pages. That is worth
  knowing on its own: taking it out would be free, and leaving it in buys nothing.
`);
}

if (BLIND && key.length) {
  console.log(`
=================================================================================
  THE KEY - don't read this until you have written down your answers.
=================================================================================
`);
  for (const line of key) console.log(`  ${line}`);
  console.log(`
  Count how many times you chose NEW. 7 or more out of 10 and it is worth shipping as a control
  testers can see. 6 or fewer and it goes in the bin - that line was set before the run.
`);
}
