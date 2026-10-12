// Could MusicBrainz tags tell a scene apart? Measured before anything is built. Read-only.
//
//   npm run tagcheck              the measurement: coverage, and whether tags separate matches
//   npm run tagcheck -- 30        more seeds
//   npm run tagcheck -- pairs     a blind listening set, to judge the same question by ear
//
// WHY THIS EXISTS
// Nothing in matching currently knows what the music IS. Tempo, key and the four soft dimensions
// measure how a record SOUNDS, and two records can measure almost identically and come from
// different worlds - which is why an acid seed returns techno and testers say the results are
// unrelated. The two signals that do know something fire rarely: the label lift changed page 1 on
// 1 search in 12 (`npm run labellift`), and the related-artist lift moved one track on the GRoost
// page (`npm run explain`).
//
// MusicBrainz artist tags - "acid", "minimal", "darkwave" - are already in the database. Today they
// are read only by the genre guard, as a yes/no door policy: is this club music at all. Once a track
// is through the door its tags are never looked at again. They are never used to ask how CLOSE two
// records are.
//
// This measures whether they could be, and it deliberately does so BEFORE any scoring changes.
// Taking energy out of the score looked obviously right on 30 seeds of measurement and then lost a
// blind listening test 4-5. The lesson is to test the signal first, not the patch.
//
// WHAT IT MEASURES (default mode)
//  1. Coverage - what share of playable tracks have at least one tag on any credited artist. If this
//     is low the idea is dead: a lift that cannot fire changes nothing.
//  2. Seed coverage - how many seeds have tags of their OWN. A seed with no tags gets no benefit
//     however well tagged the candidates are, and every track analysed from a preview clip is a
//     candidate for being untagged.
//  3. Separation - do the top sixteen share more tags with the seed than ranks 17-300 do? This is the
//     same test `npm run why` applied to energy, and energy failed it with a gap of 0.04. If tag
//     overlap comes back equally flat, the idea dies here and nothing gets built.
//
// WHAT `pairs` DOES
// For each seed it finds two candidates: the highest-ranked one that shares tags with the seed, and
// the highest-ranked one that shares none. That is exactly the trade a tag lift would make - promote
// the sharer over the stranger - so judging those two by ear tests the idea itself, with no code
// changed. A and B are in random order and the key is at the bottom.
//
// Nothing is written. No network. No scoring is touched: this reads the same tags the guard reads.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";
import { normalize } from "../engine/normalize";
import type { AnalyzedTrack } from "../engine/types";

const PAGE = 16;
const DEPTH = 300;
const COVERAGE_SAMPLE = 3000;

const args = process.argv.slice(2).filter((a) => a !== "--");
const PAIRS = args.some((a) => a.toLowerCase() === "pairs");
const SAMPLES = Number(args.find((a) => !Number.isNaN(Number(a))) || 12);

const tagMap = db.artistTagMap();
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Every tag word on any of a track's credited artists. Split the same way the guard splits them, so
 * a collaboration is read as the people in it rather than as one unknown name.
 */
function tagsOf(artist: string): Set<string> {
  const out = new Set<string>();
  for (const credited of db.creditedNames(artist ?? "")) {
    const tags = tagMap.get(normalize(credited));
    if (!tags) continue;
    for (const word of tags.split("|")) {
      const w = word.trim().toLowerCase();
      if (w) out.add(w);
    }
  }
  return out;
}

const shared = (a: Set<string>, b: Set<string>) => [...a].filter((t) => b.has(t));

if (tagMap.size === 0) {
  console.log(`\nThere are no artist tags in this database at all, so there is nothing to measure.`);
  console.log(`On the server that would mean \`npm run tags\` has never finished. Stopping.\n`);
  process.exit(0);
}

const third = Math.ceil(SAMPLES / 3);
const seeds = [
  ...db.samplePlayableInBand(0, 115, third),
  ...db.samplePlayableInBand(115, 136, third),
  ...db.samplePlayableInBand(136, 400, third),
];

const name = (t: AnalyzedTrack) => `${t.artist} - ${t.title}`;

if (!PAIRS) {
  // 1. Coverage, over a random sample rather than the whole table - stated so the number can be read
  // for what it is. 3,000 of ~48,000 is tight enough to trust the share to about a point.
  const pool = db.samplePlayableInBand(0, 400, COVERAGE_SAMPLE);
  const tagged = pool.filter((t) => tagsOf(t.artist).size > 0).length;
  console.log(`\nCOVERAGE  ·  ${pool.length} randomly sampled playable tracks`);
  console.log(`  have at least one tag        ${tagged}   ${((100 * tagged) / Math.max(1, pool.length)).toFixed(0)}%`);
  console.log(`  artists with tags on file    ${tagMap.size}`);

  // 2. A lift is dead on arrival for a seed with no tags of its own, whatever the candidates have.
  const seedsTagged = seeds.filter((t) => tagsOf(t.artist).size > 0);
  console.log(`\nSEEDS  ·  ${seeds.length} sampled`);
  console.log(`  seeds that have tags         ${seedsTagged.length}   ${((100 * seedsTagged.length) / Math.max(1, seeds.length)).toFixed(0)}%`);
  console.log(`  (a seed with no tags gets nothing from this signal, however well tagged its matches are)`);

  if (seedsTagged.length === 0) {
    console.log(`\nNo sampled seed has tags, so separation cannot be measured. Stopping.\n`);
    process.exit(0);
  }

  // 3. The same question `npm run why` asks of every scoring dimension: does it tell the top of the
  // list from the tail, or does it answer the same for everybody?
  const top: number[] = [], tail: number[] = [];
  let topAny = 0, topN = 0, tailAny = 0, tailN = 0;
  for (const seed of seedsTagged) {
    const seedTags = tagsOf(seed.artist);
    const all = findMatches(seed, "score", "balanced", DEPTH);
    all.forEach((m, i) => {
      const n = shared(seedTags, tagsOf(m.track.artist)).length;
      if (i < PAGE) { top.push(n); topN++; if (n > 0) topAny++; }
      else { tail.push(n); tailN++; if (n > 0) tailAny++; }
    });
  }

  const t = avg(top), l = avg(tail);
  const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : "-");
  console.log(`\nSEPARATION  ·  ${seedsTagged.length} tagged seeds, top ${PAGE} vs the tail of ${DEPTH}`);
  console.log(`  ${"".padEnd(26)} ${"top 16".padStart(8)} ${"tail".padStart(8)} ${"gap".padStart(8)}`);
  console.log(`  ${"shared tags, average".padEnd(26)} ${t.toFixed(2).padStart(8)} ${l.toFixed(2).padStart(8)} ${(t - l).toFixed(2).padStart(8)}`);
  console.log(`  ${"share with any shared tag".padEnd(26)} ${pct(topAny, topN).padStart(8)} ${pct(tailAny, tailN).padStart(8)}`);

  // The same thresholds `npm run why` uses, so the two can be read against each other. A thin tail
  // can make any gap look like zero, so it is named rather than dressed up as a verdict - a
  // measurement that can only come back one way is not a measurement.
  const gap = t - l;
  if (tailN < 100) {
    console.log(`\n  NOT ENOUGH DATA - only ${tailN} candidates past rank ${PAGE} across these seeds.`);
    console.log(`  Any gap here is noise. Run it again with more seeds before reading anything into it.`);
  } else {
    const verdict =
      gap < 0.05 ? "FLAT - tags say the same about the top of the list as the tail. This idea is dead."
      : gap < 0.15 ? "weak - a real difference, but small. Probably not worth a scoring change."
      : "separates - worth testing by ear with `npm run tagcheck -- pairs`.";
    console.log(`\n  ${verdict}`);
  }
  console.log(`
  Read this next to \`npm run why\`: energy came back with a gap of 0.04 and lost a blind listening
  test. A gap here is permission to run the listening test, not permission to build anything.
`);
} else {
  // Blind pairs: the sharer the engine ranks lower, against the stranger it ranks higher. No code is
  // changed to produce this - both tracks are already in today's results, in today's order.
  const key: string[] = [];
  let shown = 0;
  console.log(`\nTAGS BY EAR  ·  blind. A and B are in random order, the key is at the bottom.\n`);
  for (const seed of seeds) {
    const seedTags = tagsOf(seed.artist);
    if (seedTags.size === 0) continue;
    const all = findMatches(seed, "score", "balanced", DEPTH);
    let sharer: { m: (typeof all)[number]; i: number; words: string[] } | null = null;
    let stranger: { m: (typeof all)[number]; i: number } | null = null;
    for (let i = 0; i < all.length; i++) {
      const words = shared(seedTags, tagsOf(all[i].track.artist));
      if (words.length > 0 && !sharer) sharer = { m: all[i], i, words };
      if (words.length === 0 && !stranger) stranger = { m: all[i], i };
      if (sharer && stranger) break;
    }
    if (!sharer || !stranger) continue;
    shown++;

    const flip = Math.random() < 0.5;
    const a = flip ? sharer.m : stranger.m;
    const b = flip ? stranger.m : sharer.m;
    console.log(`SEED  ${name(seed)}`);
    console.log(`      ${Math.round(seed.bpm)} BPM  ·  tagged: ${[...seedTags].slice(0, 6).join(", ")}`);
    console.log(`        A   ${name(a.track)}   ${Math.round(a.track.bpm)} BPM`);
    console.log(`        B   ${name(b.track)}   ${Math.round(b.track.bpm)} BPM`);
    console.log(`      which of A or B would you mix with the seed?\n`);
    key.push(
      `${name(seed)}\n      ${flip ? "A" : "B"} = SHARES TAGS (${sharer.words.slice(0, 4).join(", ")}), ranked #${sharer.i + 1} today` +
        `\n      ${flip ? "B" : "A"} = shares none, ranked #${stranger.i + 1} today`
    );
  }

  if (shown === 0) {
    console.log(`No seed produced both a tag-sharing and a tag-free candidate. Nothing to judge.\n`);
    process.exit(0);
  }

  console.log(`
=================================================================================
  THE KEY - don't read this until you have written down your answers.
=================================================================================
`);
  for (const line of key) console.log(`  ${line}\n`);
  console.log(`  Count how many times you chose the tag-sharing track. The pass mark is 70% - the same
  line the energy change was held to, set before the run. Below it, the idea goes in the bin.
`);
}
