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
const keyedSeeds = [
  ...db.samplePlayableInBand(0, 115, Math.ceil(SAMPLES / 3)),
  ...db.samplePlayableInBand(115, 136, Math.ceil(SAMPLES / 3)),
  ...db.samplePlayableInBand(136, 400, Math.ceil(SAMPLES / 3)),
].filter((t) => t.pitch !== null);

// Seeds with no key are reported on their own. They are a different machine: key is swapped for
// acousticness and loudness, and whether those two actually separate anything is the whole question.
// Every track a tester searches for that ReccoBeats' catalog does not have ends up in this group.
const keylessSeeds = db.samplePlayableBySource("reccobeats-audio", SAMPLES).filter((t) => t.pitch === null);

const seeds = keyedSeeds;

function report(label: string, group: typeof seeds): void {
  if (group.length === 0) {
    console.log(`\n${label}: none to sample.\n`);
    return;
  }
  const top: Record<string, number[]> = {};
  const tail: Record<string, number[]> = {};
  const weights: Record<string, number> = {};
  const topScores: number[] = [];

  for (const seed of group) {
    const all = findMatches(seed, "score", "balanced", DEPTH);
    if (all.length) topScores.push(all[0].score);
    all.forEach((m, i) => {
      for (const p of m.parts ?? []) {
        weights[p.name] = p.weight;
        (i < PAGE ? (top[p.name] ??= []) : (tail[p.name] ??= [])).push(p.similarity);
      }
    });
  }

  console.log(`\n${label}  ·  ${group.length} seeds, top ${PAGE} vs the tail of ${DEPTH}`);
  console.log(`  average score of the BEST match: ${avg(topScores).toFixed(1)} / 10\n`);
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

  // A dimension that answers the same for everything is not ranking, it is propping the list up.
  const flat = names.filter((n) => avg(top[n] ?? []) - avg(tail[n] ?? []) < 0.05 && avg(tail[n] ?? []) > 0.7);
  const carried = flat.reduce((acc, n) => acc + weights[n], 0);
  const totalW = Object.values(weights).reduce((a, b) => a + b, 0);
  if (flat.length) {
    console.log(
      `\n  ${flat.join(", ")} carry ${((100 * carried) / totalW).toFixed(0)}% of the weight between them` +
        `\n  and separate nothing - that weight is a floor holding every score up.`
    );
  }
}

report("SEEDS WITH A KEY", keyedSeeds);
report("SEEDS WITH NO KEY (acousticness + loudness stand in for it)", keylessSeeds);
console.log(`
  Read the two tables against each other. If acousticness and loudness come back FLAT while key
  "separates well", then a keyless search is ranking on 0.8 of the evidence and handing the other
  0.2 to every candidate alike - which lifts the whole list rather than ordering it.
`);

