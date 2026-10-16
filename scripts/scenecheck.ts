// Is the scene lift finding the same scene, or only the same metadata? Read-only.
//
//   npm run scenecheck              20 random seeds (slow: each one is ranked five times)
//   npm run scenecheck -- 40        more seeds, steadier numbers
//   npm run scenecheck -- 40 3      ... and try a label cap of 3 instead of 2
//
// WHY THIS EXISTS
// Two lifts are live: same label (+0.08, 2.35 points on the card) and shared Deezer genre (+0.02, 0.59
// points). Measured live 2026-10-16, label coverage reached 93% and genre 91%, and the scene lift now
// reorders 22 of 30 first pages - 31 of its 38 promotions made by the genre tag. On 10-12 a third scene
// signal, MusicBrainz artist tags, was tested before it was built and killed for not being selective
// (`tagcheck`: 38% of the top sixteen shared a tag, 33% of the tail). The genre lift has never been
// given that test. This gives it, and gives it to the label lift too, and then shows what the two
// switches in engine/match.ts would change: CRATE_NO_GENRE_BONUS and CRATE_MAX_PER_LABEL.
//
// PART 1 - SELECTIVITY. The same question tagcheck asked, with one difference that matters: the list is
// ranked on SOUND ONLY, scene and related lifts switched off. tagcheck could use the live ranking because
// tags were not in the score. These two lifts are - left on, they push their own sharers into the top
// sixteen and the test passes by construction. A measurement that can only come back one way is not one.
// Then: do the top sixteen share the seed's label / genre more often than ranks 17-300? The bar is
// tagcheck's, set on 10-12 and not moved: a gap under 0.05 is flat, under 0.15 is weak, 0.15 or more
// earns a listening test. For a yes/no signal the average IS the share, so the bar reads directly.
// "fires on" is the base rate: a lift that fires on most of the list cannot pick a few records out of it.
//
// Two controls with known answers come first, because a check with nothing known inside it is not a
// check (CLAUDE.md, 2026-10-12): same key is part of the sound score, so it MUST come out separating;
// an even track id means nothing, so it MUST come out flat. If either fails, the tool is broken - stop.
//
// A pass here is permission to listen, not permission to build. And a flat signal is not proven
// useless - it could know something sound cannot - but a lift that fires on most of the list cannot be
// what tells a scene from a coincidence.
//
// PART 2 - WHAT THE SWITCHES WOULD CHANGE. Page one as the server ranks it today, then with each switch
// and with both: how many pages change (which tracks, and their order), and how many different labels
// and artists page one holds - the measurable form of "no diversity". Then a few changed pages, as
// tracks to listen to.
//
// No network, no writes. Switches already set in .env stay as they are, except the two being tested,
// which are cleared for the "today" column so it really is today.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches, toCamelot, type ScoredMatch } from "../engine/match";
import { artistsOverlap, normalize } from "../engine/normalize";
import type { AnalyzedTrack } from "../engine/types";

const PAGE = 16;
const DEPTH = 300;
const nums = process.argv.slice(2).filter((a) => a !== "--").map(Number);
const SAMPLES = nums[0] >= 3 ? Math.floor(nums[0]) : 20;
const CAP = nums[1] >= 1 ? Math.floor(nums[1]) : 2;

const SWITCHES = ["CRATE_NO_SCENE", "CRATE_NO_RELATED", "CRATE_NO_GENRE_BONUS", "CRATE_MAX_PER_LABEL", "CRATE_RECIPE"];
const configured: Record<string, string | undefined> = Object.fromEntries(SWITCHES.map((k) => [k, process.env[k]]));
const setEnv = (values: Record<string, string | undefined>) => {
  for (const k of SWITCHES) {
    const v = k in values ? values[k] : configured[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
};

/** The engine's list with exactly these switches on top of the server's own settings. */
function rank(seed: AnalyzedTrack, depth: number, values: Record<string, string | undefined>): ScoredMatch[] {
  setEnv(values);
  try {
    return findMatches(seed, "score", "balanced", depth);
  } finally {
    setEnv({});
  }
}

const TODAY = { CRATE_NO_GENRE_BONUS: undefined, CRATE_MAX_PER_LABEL: undefined, CRATE_RECIPE: undefined };
const SOUND_ONLY = { ...TODAY, CRATE_NO_SCENE: "1", CRATE_NO_RELATED: "1" };
const NO_GENRE = { ...TODAY, CRATE_NO_GENRE_BONUS: "1" };
const CAPPED = { ...TODAY, CRATE_MAX_PER_LABEL: String(CAP) };
const BOTH = { ...TODAY, CRATE_NO_GENRE_BONUS: "1", CRATE_MAX_PER_LABEL: String(CAP) };

// Random seeds across the tempo range, as `why` and `labellift` take them. Only seeds with a label: a
// seed without one can never hand out the label lift, so it says nothing about it.
const third = Math.ceil(SAMPLES / 3);
const seeds = ([[0, 115], [115, 136], [136, 400]] as const).flatMap(([lo, hi]) =>
  db.samplePlayableInBand(lo, hi, third * 2).filter((t) => t.label).slice(0, third),
);
if (seeds.length === 0) {
  console.log("\nNo playable seeds with a label to sample. Nothing to measure.\n");
  process.exit(0);
}

// ---- PART 1: selectivity, on a list ranked by sound alone ----

type Signal = { name: string; applies: (s: AnalyzedTrack) => boolean; hit: (s: AnalyzedTrack, t: AnalyzedTrack) => boolean };
const genresOf = (t: AnalyzedTrack) => new Set(t.genres.map(normalize).filter(Boolean));
const relatedCache = new Map<number, Set<number>>();
const relatedOf = (s: AnalyzedTrack) => {
  if (s.deezerArtistId === null) return new Set<number>();
  if (!relatedCache.has(s.deezerArtistId)) relatedCache.set(s.deezerArtistId, db.relatedArtistIds(s.deezerArtistId));
  return relatedCache.get(s.deezerArtistId)!;
};
const signals: Signal[] = [
  { name: "control: same key", applies: (s) => toCamelot(s.pitch, s.mode) !== null,
    hit: (s, t) => toCamelot(s.pitch, s.mode) === toCamelot(t.pitch, t.mode) },
  { name: "control: even track id", applies: () => true, hit: (_s, t) => t.id % 2 === 0 },
  { name: "same label   (2.35 pts)", applies: (s) => !!s.label,
    hit: (s, t) => !!t.label && normalize(s.label!) === normalize(t.label) },
  { name: "shared genre (0.59 pts)", applies: (s) => genresOf(s).size > 0,
    hit: (s, t) => { const g = genresOf(s); return t.genres.some((x) => g.has(normalize(x))); } },
  { name: "related artist (1.18 pts)", applies: (s) => relatedOf(s).size > 0,
    hit: (s, t) => t.deezerArtistId !== null && relatedOf(s).has(t.deezerArtistId) },
];
const tally = signals.map(() => ({ topHit: 0, topN: 0, tailHit: 0, tailN: 0, seeds: 0 }));

process.stdout.write(`\nRanking ${seeds.length} seeds five ways each. This takes a few minutes`);
for (const seed of seeds) {
  // The lifts never fire between a track and the seed's own artist, so those are left out of every row:
  // a self-release shares its own "label" and its own sound, and would flatter the label row for free.
  const list = rank(seed, DEPTH, SOUND_ONLY).filter((m) => !artistsOverlap(seed.artist, m.track.artist));
  signals.forEach((sig, i) => {
    if (!sig.applies(seed)) return;
    tally[i].seeds++;
    list.forEach((m, rankIdx) => {
      const hit = sig.hit(seed, m.track) ? 1 : 0;
      if (rankIdx < PAGE) { tally[i].topHit += hit; tally[i].topN++; }
      else { tally[i].tailHit += hit; tally[i].tailN++; }
    });
  });
  process.stdout.write(".");
}
console.log("\n");

const share = (h: number, n: number) => (n ? h / n : 0);
const pct = (x: number) => `${Math.round(100 * x)}%`;
console.log(`PART 1 - SELECTIVITY  ·  ranked on sound only, top ${PAGE} vs ranks ${PAGE + 1}-${DEPTH}`);
console.log(`  ${"".padEnd(26)} ${"seeds".padStart(5)} ${"top 16".padStart(7)} ${"tail".padStart(6)} ${"gap".padStart(6)} ${"fires on".padStart(9)}   verdict`);
const gaps: number[] = [];
// How far a meaningless signal can drift by chance: three standard errors of a top-16 share.
const noise = 3 * Math.sqrt(0.25 / Math.max(1, tally[1].topN));
signals.forEach((sig, i) => {
  const t = tally[i];
  const top = share(t.topHit, t.topN), tail = share(t.tailHit, t.tailN);
  const gap = top - tail;
  gaps.push(gap);
  const fires = share(t.topHit + t.tailHit, t.topN + t.tailN);
  let verdict: string;
  if (i === 0) verdict = gap >= 0.05 ? "ok - separates, as it must" : "TOOL BROKEN - this has to separate";
  else if (i === 1) verdict = Math.abs(gap) < noise ? "ok - flat, as it must" : "TOOL BROKEN - this has to be flat";
  else if (t.tailN < 100) verdict = "not enough data - run more seeds";
  // Too few matches share it to say anything: a near-zero rate reads as "flat" without being measured.
  else if (t.topHit + t.tailHit < 20) verdict = `too rare to measure - ${t.topHit + t.tailHit} matches share it`;
  else verdict = gap < 0.05 ? "FLAT - no more common at the top than in the tail"
    : gap < 0.15 ? "weak - under the 0.15 bar"
    : "separates - earns a listening test";
  console.log(`  ${sig.name.padEnd(26)} ${String(t.seeds).padStart(5)} ${pct(top).padStart(7)} ${pct(tail).padStart(6)} ${gap.toFixed(2).padStart(6)} ${pct(fires).padStart(9)}   ${verdict}`);
});
const toolOk = gaps[0] >= 0.05 && Math.abs(gaps[1]) < noise;
console.log(toolOk
  ? `\n  Both controls came out as they must, so the two rows under them can be read.`
  : `\n  A CONTROL FAILED. The rows under it cannot be trusted - stop here and report this output.`);
console.log(`  The bar is the one that killed MusicBrainz tags on 10-12 (gap 0.12 against 0.15). It is not moved.
  At ${seeds.length} seeds the top-16 share is good to about ${Math.round(100 * Math.sqrt(0.25 / Math.max(1, PAGE * seeds.length)))} points either way.
`);

// ---- PART 2: what each switch would change on page one ----

const key = (m: ScoredMatch) => m.track.id;
const labelsOn = (p: ScoredMatch[]) => new Set(p.filter((m) => m.track.label).map((m) => normalize(m.track.label!)));
const artistsOn = (p: ScoredMatch[]) => new Set(p.map((m) => normalize(m.track.artist)));
const mostFromOneLabel = (p: ScoredMatch[]) => {
  const n = new Map<string, number>();
  for (const m of p) if (m.track.label) n.set(normalize(m.track.label), (n.get(normalize(m.track.label)) ?? 0) + 1);
  return Math.max(0, ...n.values());
};

const columns = [
  { name: "today", env: TODAY },
  { name: "no genre lift", env: NO_GENRE },
  { name: `label cap ${CAP}`, env: CAPPED },
  { name: "both", env: BOTH },
];
const stats = columns.map(() => ({ members: 0, order: 0, labels: 0, artists: 0, worst: 0 }));
const examples: string[] = [];

for (const seed of seeds) {
  const pages = columns.map((c) => rank(seed, PAGE, c.env));
  const today = pages[0];
  pages.forEach((p, i) => {
    const sameMembers = p.length === today.length && p.every((m) => today.some((x) => key(x) === key(m)));
    const sameOrder = sameMembers && p.every((m, j) => key(m) === key(today[j]));
    if (!sameMembers) stats[i].members++;
    if (!sameOrder) stats[i].order++;
    stats[i].labels += labelsOn(p).size;
    stats[i].artists += artistsOn(p).size;
    stats[i].worst = Math.max(stats[i].worst, mostFromOneLabel(p));
  });

  const both = pages[3];
  const leaves = today.filter((m) => !both.some((x) => key(x) === key(m)));
  const enters = both.filter((m) => !today.some((x) => key(x) === key(m)));
  if (examples.length < 4 && leaves.length > 0) {
    const line = (m: ScoredMatch) => `${m.track.artist} - ${m.track.title}`.slice(0, 58).padEnd(60) + `${Math.round(m.track.bpm)} BPM  ·  ${m.track.label ?? "no label"}`;
    const was = (m: ScoredMatch) => `#${today.findIndex((x) => key(x) === key(m)) + 1}`;
    examples.push([
      `SEED  ${seed.artist} - ${seed.title}`,
      `      ${Math.round(seed.bpm)} BPM  ·  ${seed.label}  ·  ${seed.genres.join(", ") || "no genre"}`,
      ...leaves.slice(0, 4).map((m) => `        LEAVES ${was(m).padStart(3)}   ${line(m)}`),
      ...enters.slice(0, 4).map((m) => `        ENTERS        ${line(m)}`),
    ].join("\n"));
  }
}

const n = seeds.length;
console.log(`PART 2 - WHAT THE SWITCHES WOULD CHANGE ON PAGE ONE  ·  ${n} seeds`);
console.log(`  ${"".padEnd(16)} ${"pages: tracks".padStart(14)} ${"order".padStart(7)} ${"labels".padStart(8)} ${"artists".padStart(8)} ${"most from 1 label".padStart(18)}`);
columns.forEach((c, i) => {
  const s = stats[i];
  const changed = (x: number) => (i === 0 ? "-" : `${x} of ${n}`);
  console.log(`  ${c.name.padEnd(16)} ${changed(s.members).padStart(14)} ${changed(s.order).padStart(7)} ${(s.labels / n).toFixed(1).padStart(8)} ${(s.artists / n).toFixed(1).padStart(8)} ${String(s.worst).padStart(18)}`);
});
console.log(`
  "pages: tracks" - pages where a different track is on page one. "order" - pages where anything moved,
  including a reshuffle of the same sixteen. "labels" and "artists" - how many different ones page one
  holds, averaged: the measurable form of "no diversity". "most from 1 label" - the worst page.
`);

if (examples.length > 0) {
  console.log(`TO LISTEN TO  ·  page one today vs with both switches on (first ${examples.length} changed pages)\n`);
  console.log(examples.join("\n\n"));
  console.log(`
  Play the seed, then the LEAVES tracks, then the ENTERS tracks. If what leaves is what you would have
  reached for, the switches are wrong for this pool. Set the pass mark before listening, not after.
`);
}
