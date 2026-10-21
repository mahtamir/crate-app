// Today's list, or the list re-ordered by sound? The same seed, shown as two pages in random order so
// neither is known, judged by ear.
//
//   npm run soundcompare                          the default seeds, 6 tracks a page
//   npm run soundcompare -- --top 16 "Artist - Title" "Artist - Title"
//   npm run soundcompare -- --reveal              print the key under the pages instead of in a file
//
// How to use it: for each seed read Page A and Page B (a Deezer link plays any track) and say which page
// is more RELATED to the seed - same scene, same feeling - or "same" if you cannot tell. Then show the key.
//
// THE BAR, FIXED BEFORE ANYONE LOOKED (2026-10-21): the sound page must win on at least 7 of 8 seeds
// where a page was chosen (6 of 6 and 5 of 6 count the same way: all but one). Anything less is a lean,
// not a pass. "Same" answers and identical pages are left out. Each person is scored alone; answers of
// different people are never merged.
//
// It tests the ENGINE: the sound page is whatever findMatches returns with CRATE_SOUND_RERANK=1, so the
// fallbacks (a seed or candidate with no vector yet) are in the test. Read the coverage line first.
//
// Known-answer controls, run before anything is shown, and the tool stops if either fails:
//   1. the sound page, taken 80 deep, is the same set of tracks as today's 80 (it only re-orders), and
//   2. its sound similarities never rise down the page.
//
// Safety: read-only; it opens the database read-only first and refuses a missing or small one. The only
// thing it writes is the key file in /tmp. It sets CRATE_SOUND_RERANK inside its own process only.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { randomInt } from "crypto";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);

const DEFAULT_SEEDS = [
  "Ignez - Euphoria",
  "Fred again.. - I Luv U",
  "Finit - Andy Bros remix",
  "100hz - The Field",
  "Bloodtone - Axiom",
  "John Tejada - Feel It",
  "GRoost - Plague",
  "Front 242 - Matrix MegaHertz",
];

function parseArgs(argv: string[]) {
  let top = 6, reveal = false, keyFile = "/tmp/soundcompare-key.txt";
  const seeds: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--top") top = Number(argv[++i]);
    else if (argv[i] === "--reveal") reveal = true;
    else if (argv[i] === "--key") keyFile = argv[++i] ?? keyFile;
    else seeds.push(argv[i]);
  }
  return { top: Number.isInteger(top) && top > 0 ? top : 6, reveal, keyFile, seeds: seeds.length ? seeds : DEFAULT_SEEDS };
}

async function main() {
  const { top, reveal, keyFile, seeds } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the file to read.`);
    process.exit(1);
  }
  const probe = new DatabaseSync(DB_PATH, { readOnly: true });
  const playable = (probe.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''").get() as { n: number }).n;
  const hasTable = probe.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'track_sound'").get();
  const withSound = hasTable
    ? (probe.prepare("SELECT COUNT(*) n FROM track_sound s JOIN tracks t ON t.id = s.track_id WHERE t.preview_url IS NOT NULL AND t.preview_url != ''").get() as { n: number }).n
    : 0;
  probe.close();
  if (playable < MIN_TRACKS) {
    console.error(`${DB_PATH} holds only ${playable} playable tracks (needs ${MIN_TRACKS}). Refusing: this is not the live library.`);
    process.exit(1);
  }
  if (withSound === 0) {
    console.error("No sound vectors in this database (run soundimport on a copy first). Nothing to compare.");
    process.exit(1);
  }

  const db = await import("../engine/db");
  const { findMatches } = await import("../engine/match");
  const { SOUND_HEAD } = await import("../engine/sound");
  type Match = ReturnType<typeof findMatches>[number];

  const page = (seed: Parameters<typeof findMatches>[0], sound: boolean, n: number): Match[] => {
    if (sound) process.env.CRATE_SOUND_RERANK = "1"; else delete process.env.CRATE_SOUND_RERANK;
    try { return findMatches(seed, "match", "balanced", n); } finally { delete process.env.CRATE_SOUND_RERANK; }
  };

  console.log(`\nSOUND COMPARE  -  library ${playable} playable, ${withSound} (${((100 * withSound) / playable).toFixed(1)}%) with a sound vector.`);
  console.log(`Bar, fixed before looking: the SOUND page must win on all but one of the chosen seeds (7 of 8).`);
  console.log(process.env.CRATE_GENRE_GUARD
    ? `Genre guard: ON (as on the live app).`
    : `Genre guard: OFF  <-- the live app runs it ON. Run again with DOTENV_CONFIG_PATH=/root/Crate/.env in front.`);
  if (withSound / playable < 0.9) console.log(`Coverage is under 90%: some candidates fall back to today's order, which the test then includes.`);
  console.log("");

  const key: string[] = [`KEY  (sound page = findMatches with CRATE_SOUND_RERANK=1, top ${top})\n`];
  const spread: number[] = [];
  let shown = 0;

  for (const q of seeds) {
    const seed = db.findByQuery(q);
    if (!seed || !seed.previewUrl) {
      console.log(`--- ${q}\n    not found in this library (or has no clip) - skipped\n`);
      key.push(`${q}: not found, skipped`);
      continue;
    }
    const todayDeep = page(seed, false, SOUND_HEAD);
    const soundDeep = page(seed, true, SOUND_HEAD);
    const label = `${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM)`;

    // Known-answer controls.
    const sameSet = todayDeep.length === soundDeep.length && todayDeep.every((m) => soundDeep.some((s) => s.track.id === m.track.id));
    if (!sameSet) { console.error(`CONTROL FAILED for ${label}: the sound page is not a re-ordering of today's. Stopping.`); process.exit(1); }
    const sims = soundDeep.map((m) => m.soundSimilarity).filter((v): v is number => v !== undefined);
    if (sims.some((v, i) => i > 0 && v > sims[i - 1] + 1e-9)) { console.error(`CONTROL FAILED for ${label}: similarities rise down the page. Stopping.`); process.exit(1); }
    spread.push(...sims);

    const noVector = sims.length === 0;
    const today = todayDeep.slice(0, top), sound = soundDeep.slice(0, top);
    const same = today.map((m) => m.track.id).join() === sound.map((m) => m.track.id).join();
    const flip = randomInt(2) === 1;                      // true: A is the sound page
    const A = flip ? sound : today, B = flip ? today : sound;
    shown++;

    console.log(`=== SEED ${shown}: ${label}`);
    if (noVector) console.log("    The seed has no sound vector, so both pages are today's. Nothing to judge.\n");
    else if (same) console.log(`    Both pages are the same ${top} tracks - nothing to judge here.\n`);
    else {
      for (const [name, pg] of [["A", A], ["B", B]] as const) {
        console.log(`  Page ${name}`);
        pg.forEach((m, i) => {
          const t = m.track;
          const link = t.deezerId ? `https://www.deezer.com/track/${t.deezerId}` : "no link";
          console.log(`   ${String(i + 1).padStart(2)}. ${t.artist.slice(0, 28)} - ${t.title.slice(0, 40)} | ${Math.round(t.bpm)} BPM | ${(t.label ?? "no label").slice(0, 24)} | ${link}`);
        });
      }
      console.log("");
    }
    const overlap = today.filter((m) => sound.some((s) => s.track.id === m.track.id)).length;
    key.push(
      `${shown}. ${label}\n` +
      (noVector ? "     seed has no vector - identical pages\n" : same ? "     identical pages\n" : `     SOUND page = Page ${flip ? "A" : "B"}   |   ${overlap} of ${top} tracks are on both pages\n`) +
      `     vectors on ${sims.length} of the ${soundDeep.length} candidates in the head`,
    );
  }

  if (shown === 0) { console.log("No seed could be shown."); return; }
  if (spread.length > 20) {
    spread.sort((a, b) => a - b);
    const p = (q: number) => spread[Math.min(spread.length - 1, Math.floor(q * spread.length))].toFixed(3);
    key.push(`\nSOUND SIMILARITY across the heads shown (n=${spread.length}): p5 ${p(0.05)}  median ${p(0.5)}  p95 ${p(0.95)}  p99 ${p(0.99)}  - set SOUND_FLOOR / SOUND_CEIL in engine/sound.ts from these on the live pool.`);
  }
  key.push(`\nTally: for each seed, did you pick the SOUND page? Need all but one of the chosen seeds. Same / identical do not count.`);
  if (reveal) console.log("\n" + key.join("\n") + "\n");
  else {
    fs.writeFileSync(keyFile, key.join("\n") + "\n");
    console.log(`Key saved to ${keyFile}. Judge every seed first, then run:  cat ${keyFile}\n`);
  }
}

main();
