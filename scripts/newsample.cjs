// A random sample of songs added since a date, to look at with your own eyes. Read-only.
//
//   node scripts/newsample.cjs                 30 random playable songs added since 2026-10-25
//   node scripts/newsample.cjs 2026-10-20 50   since that day, 50 songs
//
// "Random" is the point: a sample picked from where a problem is expected can only say the problem exists, not
// how common it is. Even so 30 songs is a glimpse, not a rate. The counts at the bottom are exact; the list is
// the sample. A song with no genre is never blocked by the genre guard, so those are the ones to read closely.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const SINCE = /^\d{4}-\d{2}-\d{2}$/.test(process.argv[2] || "") ? process.argv[2] : "2026-10-25";
const N = Number(process.argv.find((a, i) => i >= 2 && /^\d+$/.test(a)) || 30);
const db = new DatabaseSync(DB_PATH, { readOnly: true });

const where = "analyzed_at >= ? AND preview_url IS NOT NULL AND preview_url != ''";
const one = (sql) => db.prepare(sql).get(SINCE).n;
const total = one(`SELECT COUNT(*) n FROM tracks WHERE ${where}`);
const noGenre = one(`SELECT COUNT(*) n FROM tracks WHERE ${where} AND (genres IS NULL OR genres = '')`);
const withVec = (() => {
  try { return one(`SELECT COUNT(*) n FROM tracks t JOIN track_sound s ON s.track_id = t.id WHERE t.${where.replace(/ AND /g, " AND t.")}`); }
  catch { return null; }
})();

console.log(`\n${DB_PATH}   (read-only)`);
console.log(`playable songs added since ${SINCE}: ${total}   no genre on Deezer: ${noGenre}   with a fingerprint: ${withVec ?? "n/a"}`);
console.log(`\nA RANDOM sample of ${N} of them (a glimpse, not a rate):\n`);
const rows = db.prepare(`SELECT artist, title, bpm, genres, label FROM tracks WHERE ${where} ORDER BY RANDOM() LIMIT ${N}`).all(SINCE);
for (const r of rows) {
  const name = `${r.artist} - ${r.title}`.slice(0, 58).padEnd(60);
  console.log(`  ${name} ${String(Math.round(r.bpm || 0)).padStart(4)}  ${(r.genres || "-").slice(0, 28).padEnd(28)} ${(r.label || "").slice(0, 22)}`);
}
console.log("\nRun it again for a different sample. Count the ones that do not belong in a DJ crate and tell me how many of the sample.\n");
