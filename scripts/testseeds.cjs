// Songs worth searching to try the sound ordering on freshly added music. Read-only.
//
//   node scripts/testseeds.cjs            songs added since 2026-10-25
//   node scripts/testseeds.cjs 2026-10-20 songs added since that day
//
// Lists, for breakbeat and drum and bass, a few artists that were added since the date, whose songs have
// a sound fingerprint and a preview clip, with one song each to type into the app. Only songs with a
// fingerprint are shown, so the search you do uses the new ordering (the log should say "ordered").
// Style is the same weak guess as poolmap.cjs: Deezer's album genre plus MusicBrainz tags on the artist.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const SINCE = /^\d{4}-\d{2}-\d{2}$/.test(process.argv[2] || "") ? process.argv[2] : "2026-10-25";
const PER_FAMILY = 6;
const db = new DatabaseSync(DB_PATH, { readOnly: true });

const FAMILIES = [
  ["BREAKBEAT", /break(s|beat)?\b|big beat|nu skool/, 100, 160],
  ["DRUM & BASS", /drum\s*(&|and|n|'n')?\s*bass|\bdnb\b|\bd&b\b|jungle|liquid funk|neurofunk/, 150, 185],
];

let tagOf = new Map();
try {
  tagOf = new Map(db.prepare("SELECT artist_norm, tags FROM artist_tags WHERE tags IS NOT NULL AND tags != ''").all().map((r) => [String(r.artist_norm), String(r.tags)]));
} catch { /* no tag table: genres only */ }

const rows = db.prepare(
  `SELECT t.id, t.artist, t.artist_norm, t.title, t.bpm, t.genres
   FROM tracks t JOIN track_sound s ON s.track_id = t.id
   WHERE t.preview_url IS NOT NULL AND t.preview_url != '' AND substr(t.analyzed_at, 1, 10) >= ? AND t.bpm > 0
   ORDER BY t.id`,
).all(SINCE);

console.log(`\n${DB_PATH}   (read-only)`);
console.log(`songs added since ${SINCE} that have a fingerprint and a clip: ${rows.length}\n`);

for (const [name, re, lo, hi] of FAMILIES) {
  const byArtist = new Map();
  for (const r of rows) {
    if (r.bpm < lo || r.bpm > hi) continue;
    const text = `${r.genres || ""}|${tagOf.get(String(r.artist_norm)) || ""}`.toLowerCase();
    if (!re.test(text)) continue;
    const a = byArtist.get(r.artist_norm) || { artist: r.artist, n: 0, pick: r };
    a.n++;
    byArtist.set(r.artist_norm, a);
  }
  const top = [...byArtist.values()].sort((a, b) => b.n - a.n).slice(0, PER_FAMILY);
  console.log(`${name}  (${byArtist.size} artists qualify; the ${top.length} with the most new songs)`);
  for (const a of top) console.log(`   ${a.artist} - ${a.pick.title}   [${Math.round(a.pick.bpm)} BPM, ${a.n} new songs by this artist]`);
  if (!top.length) console.log("   none - nothing added since that day matches this style and tempo");
  console.log("");
}
console.log("Type one of these into Crate, then:  pm2 logs crate --lines 40 --nostream | grep \"sound order\" | tail -n 2");
console.log("You want: 64 of 64 sent ordered by sound.  Judge the matches by ear; the log only says the new ordering was used.\n");
