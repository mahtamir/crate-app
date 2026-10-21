// Loads the sound vectors made off the server (analyze_pool.py) into the track_sound table.
//
//   CRATE_DB_PATH=/path/to/COPY.sqlite npm run soundimport -- run/index.tsv run/vectors.f16            dry run
//   CRATE_DB_PATH=/path/to/COPY.sqlite npm run soundimport -- run/index.tsv run/vectors.f16 --write    do it
//
// The two files:
//   vectors.f16   rows of 1280 float16 numbers, 2560 bytes each, row 0 first
//   index.tsv     trackId <tab> deezerId <tab> row-or-"-" <tab> error text
//
// A dry run changes nothing and says what a real run would do. Every row is checked twice before it is
// written: the track id must exist AND carry the same Deezer id the analysis was made for, so a vector
// can never land on the wrong track if ids ever drifted between the copy that was analysed and this
// database. Anything that does not check out is skipped and counted, never guessed at.
//
// Run it on a COPY of the database first (VACUUM INTO), look at the numbers, then decide about the live
// file. Refuses a missing or small database: importing engine/db.ts would otherwise create an empty one.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const DIM = 1280;
const ROW_BYTES = DIM * 2;
const BATCH = 500;

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes("--write");
  const [indexFile, vectorFile] = args.filter((a) => !a.startsWith("--"));
  if (!indexFile || !vectorFile) {
    console.error("Usage: npm run soundimport -- <index.tsv> <vectors.f16> [--write]");
    process.exit(1);
  }
  for (const f of [indexFile, vectorFile, DB_PATH]) {
    if (!fs.existsSync(f)) { console.error(`Not found: ${f}. Nothing was changed.`); process.exit(1); }
  }
  const probe = new DatabaseSync(DB_PATH, { readOnly: true });
  const playable = (probe.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''").get() as { n: number }).n;
  if (playable < MIN_TRACKS) {
    console.error(`${DB_PATH} holds only ${playable} playable tracks (needs ${MIN_TRACKS}). Refusing: this is not the live library.`);
    process.exit(1);
  }

  const vectors = fs.readFileSync(vectorFile);
  const lines = fs.readFileSync(indexFile, "utf8").split("\n").filter((l) => l.length > 0);
  const rowsInFile = Math.floor(vectors.length / ROW_BYTES);
  const check = probe.prepare("SELECT deezer_id FROM tracks WHERE id = ?");

  let withVector = 0, noClip = 0, unknownTrack = 0, wrongDeezerId = 0, badRow = 0, duplicate = 0;
  const seen = new Set<number>();
  const rows: { trackId: number; dim: number; vec: Uint8Array }[] = [];
  for (const line of lines) {
    const [t, d, r] = line.split("\t");
    const trackId = Number(t), deezerId = Number(d);
    if (r === "-") { noClip++; continue; }
    withVector++;
    const row = Number(r);
    if (!Number.isInteger(row) || row < 0 || row >= rowsInFile) { badRow++; continue; }
    if (seen.has(trackId)) { duplicate++; continue; }
    const hit = check.get(trackId) as { deezer_id: number | null } | undefined;
    if (!hit) { unknownTrack++; continue; }
    if (hit.deezer_id !== deezerId) { wrongDeezerId++; continue; }
    seen.add(trackId);
    rows.push({ trackId, dim: DIM, vec: new Uint8Array(vectors.buffer, vectors.byteOffset + row * ROW_BYTES, ROW_BYTES) });
  }
  probe.close();

  console.log(`\nSOUND IMPORT  (${write ? "WRITING" : "dry run - nothing is changed"})   database: ${DB_PATH}`);
  console.log(`  index lines:                 ${lines.length}`);
  console.log(`  analysed, with a vector:     ${withVector}`);
  console.log(`  no usable clip (no vector):  ${noClip}`);
  console.log(`  vector file holds:           ${rowsInFile} rows${vectors.length % ROW_BYTES ? ` (+${vectors.length % ROW_BYTES} stray bytes, ignored)` : ""}`);
  console.log(`  would be written:            ${rows.length}`);
  console.log(`  skipped - row out of range:  ${badRow}`);
  console.log(`  skipped - same track twice:  ${duplicate}`);
  console.log(`  skipped - no such track id:  ${unknownTrack}`);
  console.log(`  skipped - Deezer id differs: ${wrongDeezerId}`);
  if (badRow || unknownTrack || wrongDeezerId) {
    console.log(`  ^ these should be 0 on a database that matches the one analysed. Look before writing.`);
  }

  if (!write) {
    console.log(`\nTo write them:  add --write  (to a COPY first).`);
    return;
  }
  const db = await import("../engine/db");
  let done = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    done += db.saveSoundVectors(rows.slice(i, i + BATCH));
  }
  const cov = db.soundCoverage();
  console.log(`\nWritten: ${done}. Playable tracks with a sound vector now: ${cov.withSound} of ${cov.playable} (${((100 * cov.withSound) / cov.playable).toFixed(1)}%).`);
}

main();
