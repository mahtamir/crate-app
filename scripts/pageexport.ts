// Export the top of each seed's match list as bare Deezer ids, so a sound-based re-ranking can be
// tried somewhere with the memory to do it (the live server has about 1 GB; the audio models need ~900 MB).
//
//   npm run pageexport                      the 8 pool-compare seeds
//   npm run pageexport -- "Artist - Title" ...
//
// One line per seed:  SEED|<deezer id>|<bpm>|<artist - title>|<candidate>,<candidate>,...
// where each candidate is  deezerId:rank:bpm:score  in today's order (the first 16 are today's page one).
// No names, no labels, no search log, no device ids: only ids and numbers that are already public on
// Deezer, so it is safe to paste into a chat. Candidates with no Deezer id are skipped and counted.
//
// Read-only. Refuses a missing or small database, because importing engine/db.ts would otherwise create
// an empty one. Run it against a COPY of the database, with the live .env so the genre guard is on.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const DEPTH = Number(process.env.CRATE_EXPORT_DEPTH || 80);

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

async function main() {
  const seeds = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const queries = seeds.length ? seeds : DEFAULT_SEEDS;
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the copy to read.`);
    process.exit(1);
  }
  const probe = new DatabaseSync(DB_PATH, { readOnly: true });
  const playable = (probe.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''").get() as { n: number }).n;
  probe.close();
  if (playable < MIN_TRACKS) {
    console.error(`${DB_PATH} holds only ${playable} playable tracks (needs ${MIN_TRACKS}). Refusing: this is not the live library.`);
    process.exit(1);
  }

  const db = await import("../engine/db");
  const { findMatches } = await import("../engine/match");

  const lines: string[] = [];
  const notes: string[] = [];
  for (const q of queries) {
    const seed = db.findByQuery(q);
    if (!seed || !seed.previewUrl || !seed.deezerId) {
      notes.push(`# skipped (not found, no clip, or no Deezer id): ${q}`);
      continue;
    }
    const ranked = findMatches(seed, "match", "balanced", DEPTH);
    let missing = 0;
    const cands: string[] = [];
    ranked.forEach((m, i) => {
      if (!m.track.deezerId) { missing++; return; }
      cands.push(`${m.track.deezerId}:${i + 1}:${m.track.bpm.toFixed(1)}:${m.score.toFixed(1)}`);
    });
    lines.push(`SEED|${seed.deezerId}|${seed.bpm.toFixed(1)}|${seed.artist} - ${seed.title}|${cands.join(",")}`);
    if (missing) notes.push(`# ${q}: ${missing} of ${ranked.length} candidates had no Deezer id and were left out`);
  }

  console.log(`# pageexport  library ${playable} playable  genre guard: ${process.env.CRATE_GENRE_GUARD ? "ON" : "OFF (the live app runs it ON - not what testers see)"}  depth ${DEPTH}`);
  for (const n of notes) console.log(n);
  for (const l of lines) console.log(l);
  console.log(`# ${lines.length} seeds exported`);
}

main();
