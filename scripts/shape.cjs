// The live library in one command. Read-only - it only counts.
//
//   node scripts/shape.cjs
//
// Run this on the server and paste the output before anyone states a figure about the pool. A dev
// checkout's data/crate.sqlite is a stale copy, days old and far smaller than the live one, and
// quoting it has already sent a day's work at the wrong problem. Plain node, no build step, so it
// works on the server as-is.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const db = new DatabaseSync(DB_PATH);
const n = (sql) => db.prepare(sql).get().n;

const total = n("SELECT COUNT(*) n FROM tracks");
const pct = (x) => (total ? ((100 * x) / total).toFixed(1) + "%" : "-");
const row = (label, value, note) => console.log(`  ${label.padEnd(24)} ${String(value).padStart(8)}  ${note || ""}`);

console.log(`\n${DB_PATH}`);
console.log(`taken ${new Date().toISOString().slice(0, 16).replace("T", " ")}\n`);

const playable = n("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''");
console.log("SIZE");
row("tracks stored", total);
row("PLAYABLE", playable, `${pct(playable)} - the only ones matching can ever return`);
row("not playable", total - playable, pct(total - playable));
row("distinct artists", n("SELECT COUNT(DISTINCT deezer_artist_id) n FROM tracks"));

console.log("\nWHY THE REST CANNOT PLAY");
row("never asked yet", n("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NULL AND isrc IS NOT NULL AND preview_checked_at IS NULL"), "real backlog - npm run previews fixes these");
row("asked, Deezer has none", n("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NULL AND preview_checked_at IS NOT NULL"), "dead - re-asking yields nothing");
row("no ISRC to ask with", n("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NULL AND isrc IS NULL"), "dead permanently");

console.log("\nTEMPO (of playable tracks only - the rest do not count)");
const band = (lo, hi) =>
  n(`SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != '' AND bpm >= ${lo} AND bpm < ${hi}`);
const bandPct = (x) => (playable ? ((100 * x) / playable).toFixed(1) + "%" : "-");
for (const [label, lo, hi] of [["under 100", 0, 100], ["100-115", 100, 115], ["115-135", 115, 136], ["135-150", 136, 151], ["over 150", 151, 400]]) {
  const v = band(lo, hi);
  row(label, v, bandPct(v));
}

console.log("\nWHAT IS KNOWN ABOUT THEM");
row("has a genre", n("SELECT COUNT(*) n FROM tracks WHERE genres IS NOT NULL AND genres != ''"), pct(n("SELECT COUNT(*) n FROM tracks WHERE genres IS NOT NULL AND genres != ''")));
row("has a label", n("SELECT COUNT(*) n FROM tracks WHERE label IS NOT NULL AND label != ''"), pct(n("SELECT COUNT(*) n FROM tracks WHERE label IS NOT NULL AND label != ''")));
row("has key", n("SELECT COUNT(*) n FROM tracks WHERE pitch IS NOT NULL AND mode IS NOT NULL"), pct(n("SELECT COUNT(*) n FROM tracks WHERE pitch IS NOT NULL AND mode IS NOT NULL")));

// Only tracks a tester actually searched for can be analysed from a 30-second clip, and those are
// the ones that come back without a key. Every other track in the library arrived through growth,
// which reads the full catalogue. So this count is "how many searches land on the weak path".
console.log("\nSEARCHES THAT LAND WITHOUT A KEY  (measured from a 30s clip, not the full track)");
const noKey = n("SELECT COUNT(*) n FROM tracks WHERE source = 'reccobeats-audio'");
row("tracks with no key", noKey, noKey > 0 ? "these rank on much weaker evidence" : "none");
row("all stored tracks", n("SELECT COUNT(*) n FROM tracks"), `${((100 * noKey) / Math.max(1, n("SELECT COUNT(*) n FROM tracks"))).toFixed(1)}% of the library`);

console.log("\nRELATED ARTISTS  (Deezer's own 'listeners also play' links, used to lift matches)");
try {
  const artists = n("SELECT COUNT(DISTINCT deezer_artist_id) n FROM tracks WHERE deezer_artist_id IS NOT NULL AND preview_url IS NOT NULL AND preview_url != ''");
  const asked = n("SELECT COUNT(*) n FROM artist_related_checked");
  const linked = n("SELECT COUNT(*) n FROM artist_related_checked WHERE found > 0");
  row("artists with playable", artists);
  row("asked Deezer", asked, artists ? `${((100 * asked) / artists).toFixed(0)}% - the rest fill in overnight` : "");
  row("have related artists", linked);
} catch { row("related artists", "-", "not started yet"); }

console.log("\nWHO USES IT");
for (const t of ["devices", "invite_codes", "saved_tracks"]) {
  try { row(t, n(`SELECT COUNT(*) n FROM ${t}`)); } catch { row(t, "-", "table not present"); }
}
console.log("");
