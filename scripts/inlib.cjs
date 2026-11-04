// Is this artist already in the library, and with how many songs? Read-only.
//
//   node scripts/inlib.cjs "Oscar Mulero" "Svreca" "Neil Landstrumm"
//
// Counts stored songs whose artist credit contains the name (collaborations count), how many are playable and
// how many have a sound fingerprint. A name with 0 songs is not in the library yet and worth fetching.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const names = process.argv.slice(2).filter(Boolean);
if (!names.length) { console.log('Give artist names, e.g.  node scripts/inlib.cjs "Oscar Mulero" "Svreca"'); process.exit(1); }
const db = new DatabaseSync(DB_PATH, { readOnly: true });
const q = db.prepare(
  `SELECT COUNT(*) total,
          SUM(preview_url IS NOT NULL AND preview_url != '') playable,
          SUM(EXISTS (SELECT 1 FROM track_sound s WHERE s.track_id = tracks.id)) vec
   FROM tracks WHERE lower(artist) LIKE ? ESCAPE '\\'`,
);
console.log("");
console.log(`  ${"artist".padEnd(26)} songs  playable  fingerprint`);
for (const n of names) {
  const like = "%" + n.toLowerCase().replace(/[\\%_]/g, "\\$&") + "%";
  const r = q.get(like);
  console.log(`  ${n.slice(0, 25).padEnd(26)} ${String(r.total).padStart(5)}  ${String(r.playable ?? 0).padStart(8)}  ${String(r.vec ?? 0).padStart(10)}${r.total === 0 ? "   <- not in the library" : ""}`);
}
console.log("");
