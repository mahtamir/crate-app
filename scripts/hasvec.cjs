// Does each of these songs have a sound fingerprint right now? Read-only.
//
//   node scripts/hasvec.cjs 77939 9746 82727
//
// For every track id: the song, when it was stored, whether it has a preview clip, whether Deezer was already
// asked for a clip, and whether it has a fingerprint. Use it to see why a search fell back to the usual order.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const ids = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
if (!ids.length) { console.log("Give track ids, e.g.  node scripts/hasvec.cjs 77939 9746"); process.exit(1); }
const db = new DatabaseSync(DB_PATH, { readOnly: true });
const q = db.prepare(
  `SELECT t.id, t.artist, t.title, t.source, substr(t.analyzed_at, 1, 16) added,
          t.preview_url IS NOT NULL AND t.preview_url != '' clip, t.preview_checked_at IS NOT NULL asked,
          t.deezer_id IS NOT NULL dz, (SELECT COUNT(*) FROM track_sound s WHERE s.track_id = t.id) vec
   FROM tracks t WHERE t.id = ?`,
);
console.log("");
for (const id of ids) {
  const r = q.get(id);
  if (!r) { console.log(`  ${id}: no such track`); continue; }
  console.log(`  ${id}  ${`${r.artist} - ${r.title}`.slice(0, 48).padEnd(50)} added ${r.added}  ${String(r.source).padEnd(16)} clip:${r.clip ? "yes" : "NO "} deezer-id:${r.dz ? "yes" : "no "} fingerprint:${r.vec ? "YES" : "NO"}`);
}
console.log("");
