// What the rescale does to real matches, before anyone deploys it.
//
//   npm run scores                 a random seed
//   npm run scores -- "artist - title"
//
// Shows the old number beside the new one for the first sixteen matches. The order is identical in
// both columns by construction - stretching a range cannot reorder it - so the only question is
// whether the new numbers are easier to read.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";

const QUERY = process.argv.slice(2).join(" ");
const seed = QUERY ? db.findByQuery(QUERY) : db.samplePlayableInBand(115, 136, 1)[0];

if (!seed) {
  console.log(QUERY ? `"${QUERY}" is not in the library.` : "No playable tracks to sample.");
  process.exit(1);
}

const matches = findMatches(seed, "score", "balanced", 300);
console.log(`\nSEED  ${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM)\n`);
console.log(`  ${"#".padStart(3)}  ${"before".padStart(6)}  ${"after".padStart(6)}   track`);

const show = (i: number) => {
  const m = matches[i];
  if (!m) return;
  const name = `${m.track.artist} - ${m.track.title}`.slice(0, 46);
  console.log(`  ${String(i + 1).padStart(3)}  ${(m.rawScore ?? 0).toFixed(1).padStart(6)}  ${m.score.toFixed(1).padStart(6)}   ${name}`);
};

for (let i = 0; i < Math.min(16, matches.length); i++) show(i);
if (matches.length > 16) {
  console.log(`  ${"...".padStart(3)}`);
  for (const i of [49, 99, 199, matches.length - 1]) if (i >= 16 && i < matches.length) show(i);
}

const firstOld = matches[0]?.rawScore ?? 0;
const lastOld = matches[matches.length - 1]?.rawScore ?? 0;
const firstNew = matches[0]?.score ?? 0;
const lastNew = matches[matches.length - 1]?.score ?? 0;
console.log(`
  top to bottom:  before ${firstOld.toFixed(1)} -> ${lastOld.toFixed(1)}  (${(firstOld - lastOld).toFixed(1)} apart)
                   after ${firstNew.toFixed(1)} -> ${lastNew.toFixed(1)}  (${(firstNew - lastNew).toFixed(1)} apart)

  Same tracks, same order. Only the numbers moved.
`);
