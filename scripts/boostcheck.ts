// What would the small-artist boost change on page one? Plain page and boosted page, side by side.
//
//   npm run boostcheck                         20 random playable seeds, summary
//   npm run boostcheck -- "Artist - Title"     one named seed, both pages in full
//
// The boost is CRATE_SMALL_ARTIST_BONUS (engine/match.ts). Here it is forced on at the test size
// (0.04 = 1.18 points) for the "boosted" page and removed for the "plain" page, in the same process,
// so the pages differ in nothing else. Random seeds are random on purpose (three tempo bands,
// ORDER BY RANDOM()), so the summary is a rate, not a picture of where a problem was expected.
//
// It reports the COST as well as the effect: the sound score of the tracks the boost brings in against
// the ones it pushes off. A boost that fills page one with small artists that sound worse is not a win.
//
// No network, no writes. Same guards as seedcheck: refuses a missing or small database, and checks the
// factor function against fixed answers before printing anything.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_PLAYABLE = 10_000;
const PAGE = 16;
const SIZE = 0.04;
const SEEDS = 20;

function withBonus<T>(size: number | null, fn: () => T): T {
  const had = Object.prototype.hasOwnProperty.call(process.env, "CRATE_SMALL_ARTIST_BONUS");
  const prev = process.env.CRATE_SMALL_ARTIST_BONUS;
  if (size === null) delete process.env.CRATE_SMALL_ARTIST_BONUS; else process.env.CRATE_SMALL_ARTIST_BONUS = String(size);
  try { return fn(); } finally { if (had) process.env.CRATE_SMALL_ARTIST_BONUS = prev as string; else delete process.env.CRATE_SMALL_ARTIST_BONUS; }
}

async function main() {
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`);
    process.exit(1);
  }
  const raw = new DatabaseSync(DB_PATH, { readOnly: true });
  const playable = (raw.prepare("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NOT NULL").get() as { n: number }).n;
  if (playable < MIN_PLAYABLE) {
    console.error(`Only ${playable} playable tracks at ${DB_PATH} - that is not the live library. Stopping.`);
    process.exit(1);
  }
  const db = await import("../engine/db");
  const { findMatches, smallArtistFactor } = await import("../engine/match");

  // CONTROL, fixed answers: the shape of the factor.
  const controlOk = smallArtistFactor(4999) === 1 && smallArtistFactor(50000) === 0 && smallArtistFactor(null) === 0 &&
    Math.abs(smallArtistFactor(Math.sqrt(5000 * 50000)) - 0.5) < 1e-9;
  if (!controlOk) { console.error("CONTROL FAILED - the factor disagrees with its own definition. Stopping."); process.exit(1); }

  const pages = (seed: any) => {
    const off = withBonus(null, () => findMatches(seed, "match", "balanced", 60));
    const on = withBonus(SIZE, () => findMatches(seed, "match", "balanced", 60));
    return { off, on };
  };
  const under = (m: any) => typeof m.track.artistFans === "number" && m.track.artistFans < 5000;
  console.log(`\ndatabase: ${DB_PATH}   playable: ${playable}   genre guard: ${process.env.CRATE_GENRE_GUARD ? "on" : "OFF"}   boost tested at ${SIZE} (= ${(SIZE / 0.34 * 10).toFixed(2)} points)`);

  const named = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (named.length > 0) {
    for (const q of named) {
      const seed = db.findByQuery(q);
      if (!seed) { console.log(`\n"${q}" does not resolve to a stored track.`); continue; }
      const { off, on } = pages(seed);
      const offIds = new Set(off.slice(0, PAGE).map((m) => m.track.id));
      console.log(`\n${"=".repeat(100)}\nSEED: ${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM)`);
      const list = (label: string, ms: typeof off, mark: boolean) => {
        console.log(`\n  ${label}`);
        console.log(`  ${"#".padStart(3)}  ${"score".padStart(5)}  ${"fans".padStart(7)}  track`);
        ms.slice(0, PAGE).forEach((m, i) => console.log(`  ${String(i + 1).padStart(3)}  ${m.score.toFixed(1).padStart(5)}  ${String(m.track.artistFans ?? "?").padStart(7)}  ${mark && !offIds.has(m.track.id) ? "+ " : "  "}${m.track.artist} - ${m.track.title}`));
      };
      list("PLAIN page one (today)", off, false);
      list("BOOSTED page one   (+ = brought in by the boost)", on, true);
      const onIds = new Set(on.slice(0, PAGE).map((m) => m.track.id));
      const dropped = off.slice(0, PAGE).filter((m) => !onIds.has(m.track.id));
      console.log(`\n  Pushed off page one: ${dropped.length ? dropped.map((m) => `${m.track.artist} - ${m.track.title} (was #${off.indexOf(m) + 1}, ${m.score.toFixed(1)})`).join("; ") : "nothing"}`);
    }
    console.log("");
    return;
  }

  const seeds = [
    ...db.samplePlayableInBand(0, 115, Math.ceil(SEEDS / 3)),
    ...db.samplePlayableInBand(115, 136, Math.ceil(SEEDS / 3)),
    ...db.samplePlayableInBand(136, 400, Math.ceil(SEEDS / 3)),
  ];
  let changed = 0, swaps = 0, underOff = 0, underOn = 0, inScore = 0, inN = 0, outScore = 0, outN = 0;
  for (const seed of seeds) {
    const { off, on } = pages(seed);
    const offIds = new Set(off.slice(0, PAGE).map((m) => m.track.id)), onIds = new Set(on.slice(0, PAGE).map((m) => m.track.id));
    const ins = on.slice(0, PAGE).filter((m) => !offIds.has(m.track.id)), outs = off.slice(0, PAGE).filter((m) => !onIds.has(m.track.id));
    if (ins.length) changed++;
    swaps += ins.length;
    underOff += off.slice(0, PAGE).filter(under).length;
    underOn += on.slice(0, PAGE).filter(under).length;
    for (const m of ins) { inScore += off.find((x) => x.track.id === m.track.id)?.score ?? 0; inN++; }   // its score WITHOUT the boost
    for (const m of outs) { outScore += m.score; outN++; }
  }
  const avg = (a: number, n: number) => (n ? (a / n).toFixed(1) : "-");
  console.log(`\n${seeds.length} random playable seeds, page one = first ${PAGE}:`);
  console.log(`  seeds whose page one changes at all        ${changed} of ${seeds.length}`);
  console.log(`  tracks brought in (per seed that changes)  ${changed ? (swaps / changed).toFixed(1) : "-"}`);
  console.log(`  underground (<5k fans) tracks on page one  ${(underOff / seeds.length).toFixed(1)} plain  ->  ${(underOn / seeds.length).toFixed(1)} boosted   (average per seed)`);
  console.log(`  sound score WITHOUT the boost: tracks brought in ${avg(inScore, inN)}   vs   tracks pushed off ${avg(outScore, outN)}`);
  console.log(`  (the second line is the cost: how much weaker the newcomers sound than the ones they replace)`);
  console.log(`\nSample of ${seeds.length} - a rate with wide error, not a verdict. Name a seed to see both pages in full.\n`);
}

main();
