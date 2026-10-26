// Which tracks still need a sound fingerprint? Read-only on the database; the only thing it can write is
// the id list you ask for with --out.
//
//   npm run soundmissing                                    report only: how many, from which days, how long a run takes
//   npm run soundmissing -- --out /path/ids.txt             also write "trackId,deezerId" for the tracks to fingerprint
//   npm run soundmissing -- --tried $HOME/sound-run/index.tsv,$HOME/sound-topup-run/index.tsv   skip tracks earlier runs already tried (recommended; comma-separated)
//
// A track NEEDS a fingerprint when it is playable (has a preview clip), has a Deezer id (the clip is fetched
// by it) and has no row in track_sound. Of those, some were already tried by the first run and had no usable
// clip (no preview on Deezer, too short, broken): fingerprinting them again fails again, so with --tried
// they are counted separately and left out of the list. What is left is "new": added to the library after
// the first run, or never reached by it.
//
// Safety: opens the database read-only, refuses a missing or small one (the live library holds tens of
// thousands of playable tracks), and never imports engine/db.ts (which would create tables).
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_PLAYABLE = Number(process.env.CRATE_MIN_TRACKS || 10_000);
// Measured 2026-10-21: one 4-core cloud machine fingerprints about 1.6 clips a second (10 workers).
const CLIPS_PER_SECOND_PER_MACHINE = 1.6;
const SETUP_MINUTES = 5;

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function minutes(n: number, machines: number): string {
  const m = Math.ceil(n / (CLIPS_PER_SECOND_PER_MACHINE * machines) / 60) + SETUP_MINUTES;
  return m >= 90 ? `${(m / 60).toFixed(1)} h` : `${m} min`;
}

function main() {
  const out = arg("--out");
  const triedFile = arg("--tried");
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the file to read.`);
    process.exit(1);
  }
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const one = (sql: string, ...p: any[]) => (db.prepare(sql).get(...p) as { n: number }).n;
  const playableSql = "preview_url IS NOT NULL AND preview_url != ''";
  const playableT = "t.preview_url IS NOT NULL AND t.preview_url != ''";
  const playable = one(`SELECT COUNT(*) n FROM tracks WHERE ${playableSql}`);
  if (playable < MIN_PLAYABLE) {
    console.error(`${DB_PATH} holds only ${playable} playable tracks (needs ${MIN_PLAYABLE}). Refusing: this is not the live library.`);
    process.exit(1);
  }
  const hasSoundTable = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='track_sound'").get();
  if (!hasSoundTable) {
    console.error("This database has no track_sound table: no fingerprints were ever imported here. Refusing to guess.");
    process.exit(1);
  }

  // Tracks the first run already tried: id -> had a vector ("-" in the index means it had none).
  const tried = new Map<number, boolean>();
  if (triedFile) {
    // One or several index files, comma-separated: the first run's and every top-up's.
    for (const file of triedFile.split(",").map((f) => f.trim()).filter(Boolean)) {
      if (!fs.existsSync(file)) { console.error(`Not found: ${file}`); process.exit(1); }
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        const p = line.split("\t");
        if (p.length >= 3 && /^\d+$/.test(p[0])) tried.set(Number(p[0]), p[2] !== "-");
      }
    }
  }

  const withVector = one(`SELECT COUNT(*) n FROM tracks t JOIN track_sound s ON s.track_id = t.id WHERE ${playableT}`);
  const rows = db.prepare(
    `SELECT t.id, t.deezer_id, t.deezer_artist_id, t.artist, substr(t.analyzed_at, 1, 10) day
     FROM tracks t LEFT JOIN track_sound s ON s.track_id = t.id
     WHERE ${playableT} AND s.track_id IS NULL`,
  ).all() as { id: number; deezer_id: number | null; deezer_artist_id: number | null; artist: string; day: string }[];

  const triedNoClip = rows.filter((r) => tried.has(r.id) && tried.get(r.id) === false).length;
  const triedButNoRow = rows.filter((r) => tried.has(r.id) && tried.get(r.id) === true).length;   // had a vector in the run, not imported here
  const fresh = rows.filter((r) => !tried.has(r.id));
  const noDeezerId = fresh.filter((r) => !r.deezer_id).length;
  const toDo = fresh.filter((r) => !!r.deezer_id);

  // Artists: how many have a track to do, and how many are brand new to the library since the first run.
  const knownArtistIds = new Set<number>();
  if (tried.size) {
    const ids = [...tried.keys()];
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rs = db.prepare(`SELECT DISTINCT deezer_artist_id a FROM tracks WHERE id IN (${chunk.map(() => "?").join(",")}) AND deezer_artist_id IS NOT NULL`).all(...chunk) as { a: number }[];
      for (const r of rs) knownArtistIds.add(r.a);
    }
  }
  const artistsToDo = new Set(toDo.map((r) => r.deezer_artist_id ?? `n:${r.artist}`));
  const newArtists = tried.size ? new Set(toDo.filter((r) => r.deezer_artist_id !== null && !knownArtistIds.has(r.deezer_artist_id)).map((r) => r.deezer_artist_id)) : null;

  const byDay = new Map<string, number>();
  for (const r of toDo) byDay.set(r.day, (byDay.get(r.day) ?? 0) + 1);
  const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));

  console.log(`\nSOUND MISSING   database: ${DB_PATH}   (read-only)`);
  console.log(`  playable tracks:                          ${playable}`);
  console.log(`  of those WITH a fingerprint:              ${withVector}  (${((100 * withVector) / playable).toFixed(1)}%)`);
  console.log(`  playable, no fingerprint:                 ${rows.length}`);
  if (triedFile) {
    console.log(`     first run tried them, no usable clip:  ${triedNoClip}   (left out: they would fail again)`);
    if (triedButNoRow) console.log(`     first run made a vector, not imported: ${triedButNoRow}   (CHECK: should be 0)`);
  }
  console.log(`     without a Deezer id (cannot fetch):    ${noDeezerId}`);
  console.log(`     NEW - to fingerprint:                  ${toDo.length}   from ${artistsToDo.size} artists${newArtists ? `, of which ${newArtists.size} artists were not in the library at the first run` : ""}`);
  if (!triedFile) console.log(`  (add  --tried ~/sound-run/index.tsv  to separate the ones that already failed once)`);
  if (days.length) {
    console.log(`\n  NEW tracks by the day they were added (UTC), newest first:`);
    for (const [day, n] of days.slice(0, 14)) console.log(`     ${day}  ${n}`);
    if (days.length > 14) console.log(`     ... and ${days.slice(14).reduce((s, d) => s + d[1], 0)} on ${days.length - 14} earlier days`);
  }
  console.log(`\n  Estimated time to fingerprint ${toDo.length} (measured ${CLIPS_PER_SECOND_PER_MACHINE} clips/s per machine, +${SETUP_MINUTES} min setup):`);
  for (const m of [1, 3, 5]) console.log(`     ${m} machine${m > 1 ? "s" : " "}  ~ ${minutes(toDo.length, m)}`);

  if (out) {
    fs.writeFileSync(out, "trackId,deezerId\n" + toDo.map((r) => `${r.id},${r.deezer_id}`).join("\n") + (toDo.length ? "\n" : ""));
    console.log(`\n  Wrote ${toDo.length} ids to ${out}`);
  } else {
    console.log(`\n  Nothing was written. To write the list:  add  --out /path/ids.txt`);
  }
}

main();
