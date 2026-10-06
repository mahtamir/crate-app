// Is the scene bonus pulling up BETTER matches, or just louder ones?
//
//   npm run labellift            12 random seeds that have a label
//   npm run labellift -- 30      more seeds, slower
//   npm run labellift -- "artist - title"    one specific search
//
// Scoring gives a track a lift when it came out on the same label as the seed. That lift is worth
// about 2.4 points out of 10, which is enough to move a track from halfway down the page to the top
// three - so it has to be earning it. This runs each search twice, once with the lift and once
// without, and prints exactly which tracks the lift PROMOTED onto the first page and which ones it
// PUSHED OFF to make room.
//
// The numbers cannot tell you whether a promotion was deserved. Your ears can. Take a few of the
// pairs below into Crate, play the seed, then play the promoted track and the one it displaced, and
// decide which you would actually have mixed. That is the whole test.
//
// No network, no writes.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";
import type { AnalyzedTrack } from "../engine/types";

const PAGE = 16;
const DEPTH = 300;

// `--` survives when the script is run directly rather than through npm, where npm eats it.
const arg = process.argv.slice(2).filter((a) => a !== "--").join(" ").trim();
const asNumber = Number(arg);
const SAMPLES = arg && !Number.isNaN(asNumber) ? asNumber : 12;

function seedsToCheck(): AnalyzedTrack[] {
  if (arg && Number.isNaN(asNumber)) {
    const one = db.findByQuery(arg);
    if (!one) {
      console.log(`"${arg}" is not in the library.`);
      process.exit(1);
    }
    return [one];
  }
  // Only seeds that HAVE a label can ever hand the lift out, so sampling blind would mostly show
  // searches where nothing happens and say nothing about whether the lift is any good.
  const pool = [
    ...db.samplePlayableInBand(0, 115, SAMPLES * 3),
    ...db.samplePlayableInBand(115, 136, SAMPLES * 3),
    ...db.samplePlayableInBand(136, 400, SAMPLES * 3),
  ].filter((t) => t.label);
  return pool.slice(0, SAMPLES);
}

const run = (seed: AnalyzedTrack, withScene: boolean) => {
  if (withScene) delete process.env.CRATE_NO_SCENE;
  else process.env.CRATE_NO_SCENE = "1";
  const r = findMatches(seed, "score", "balanced", DEPTH);
  delete process.env.CRATE_NO_SCENE;
  return r;
};

const seeds = seedsToCheck();
if (seeds.length === 0) {
  console.log("\nNo seeds with a label to sample yet - the label fill has not reached far enough. Try again after a night or two.\n");
  process.exit(0);
}

const cov = db.poolStats();
console.log(`\nWhat the scene lift is doing  ·  ${seeds.length} seed${seeds.length > 1 ? "s" : ""}`);
console.log(`Library: ${cov.withLabel} of ${cov.total} tracks have a label (${cov.total ? ((100 * cov.withLabel) / cov.total).toFixed(1) : "0.0"}%)\n`);

const byReason = new Map<string, number>();
let pagesChanged = 0;
let totalPromoted = 0;
const shown: string[] = [];

for (const seed of seeds) {
  const withIt = run(seed, true);
  const without = run(seed, false);
  if (withIt.length === 0) continue;

  const pageWith = withIt.slice(0, PAGE);
  const pageWithout = without.slice(0, PAGE);
  const idsWithout = new Set(pageWithout.map((m) => m.track.id));
  const idsWith = new Set(pageWith.map((m) => m.track.id));

  const promoted = pageWith.filter((m) => !idsWithout.has(m.track.id));
  const displaced = pageWithout.filter((m) => !idsWith.has(m.track.id));
  if (promoted.length === 0) continue;

  pagesChanged++;
  totalPromoted += promoted.length;

  const lines: string[] = [];
  lines.push(`SEED  ${seed.artist} - ${seed.title}`);
  lines.push(`      ${Math.round(seed.bpm)} BPM  ·  label: ${seed.label}`);
  lines.push(`      ${promoted.length} track${promoted.length > 1 ? "s" : ""} pulled onto page 1 by the label lift:`);
  for (const m of promoted.slice(0, 4)) {
    // Where the same track sat without the lift, so the size of the jump is visible
    const wasAt = without.findIndex((x) => x.track.id === m.track.id);
    const nowAt = withIt.findIndex((x) => x.track.id === m.track.id) + 1;
    // Which of the two fired matters: a shared label is worth about 2.4 points, a shared genre tag
    // about 0.6, and a genre tag like "Dance" says far less about a record than its imprint does.
    const why = m.compared.includes("same label") ? "SAME LABEL" : m.compared.includes("shared genre") ? "genre tag" : "related artist";
    lines.push(
      `        UP   #${String(nowAt).padStart(2)} (was ${wasAt < 0 ? "off the list" : "#" + (wasAt + 1)})  [${why}]  ${m.track.artist} - ${m.track.title}` +
        `   ${Math.round(m.track.bpm)} BPM  ·  ${m.track.label ?? "no label"}`
    );
    byReason.set(why, (byReason.get(why) ?? 0) + 1);
  }
  for (const m of displaced.slice(0, 4)) {
    const nowAt = withIt.findIndex((x) => x.track.id === m.track.id);
    lines.push(
      `        DOWN ${(nowAt < 0 ? "off page 1" : "#" + (nowAt + 1)).padEnd(26)}  ${m.track.artist} - ${m.track.title}` +
        `   ${Math.round(m.track.bpm)} BPM  ·  ${m.track.label ?? "no label"}`
    );
  }
  shown.push(lines.join("\n"));
}

if (shown.length === 0) {
  console.log("The label lift changed nothing on page 1 for any of these searches.");
  console.log("Either too few tracks share a label yet, or the lift is only reordering tracks that were already there.\n");
  process.exit(0);
}

console.log(shown.join("\n\n"));
console.log(`\n${pagesChanged} of ${seeds.length} searches had their first page changed, ${totalPromoted} tracks promoted in all.`);
console.log("  of those promotions: " + [...byReason].map(([k, n]) => `${n} by ${k}`).join(", "));
console.log(`
HOW TO READ THIS
  UP   is a track the scene lift pulled onto page 1, and which signal did it:
         [SAME LABEL] - same imprint as the seed. Worth about 2.4 points out of 10.
         [genre tag]  - only a shared Deezer tag like "Dance". Worth about 0.6, and far weaker.
  DOWN is the track it pushed off to make room.

  Play the seed in Crate, then play the UP track and the DOWN track underneath it.
  If the UP track is the one you would reach for, the lift is earning its place.
  If the DOWN track was better and the UP track just happens to share a label, say so -
  that is the signal to turn the lift down.
`);
