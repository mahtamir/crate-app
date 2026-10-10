// Where did the big commercial artists in the pool come from?
//
//   npm run origin           artists over 50,000 followers
//   npm run origin -- 20000  lower the bar
//
// Three ways a track reaches the library, and they need different answers:
//   1. a name in data/seeds.txt - Mahta asked for this artist
//   2. a tester searched them  - the search itself grows the library around the seed
//   3. neither, and we still grew from them, or we never did: they arrived as one of the ten
//      "related artists" Deezer hangs off somebody else. Nobody chose them.
//
// Case 3 is the one worth knowing about: it is how a crate of underground records ends up holding
// main-stage names without anyone adding one.
//
// No network, no writes.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import { normalize } from "../engine/normalize";

const FLOOR = Number(process.argv.find((a) => /^\d+$/.test(a)) || 50000);
const db = new DatabaseSync(process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite"));

const seedsPath = process.env.CRATE_SEEDS_PATH || path.resolve(process.cwd(), "data", "seeds.txt");
const seeds = new Set<string>(
  (fs.existsSync(seedsPath) ? fs.readFileSync(seedsPath, "utf8").split("\n") : [])
    .map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map(normalize),
);
// A search is logged as free text ("artist - title"), so match on the artist name appearing in it.
const searched = (db.prepare("SELECT DISTINCT detail FROM usage_events WHERE event_type='search' AND detail IS NOT NULL").all() as any[])
  .map((r) => normalize(String(r.detail)));
const grownFrom = new Set<number>((db.prepare("SELECT deezer_artist_id FROM expanded_artists").all() as any[]).map((r) => r.deezer_artist_id));

const big = db.prepare(`
  SELECT artist, deezer_artist_id AS id, MAX(artist_fans) AS fans, COUNT(*) AS n
  FROM tracks WHERE preview_url IS NOT NULL AND artist_fans >= ?
  GROUP BY artist_norm ORDER BY n DESC LIMIT 40
`).all(FLOOR) as any[];

const allPlayable = (db.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL").get() as any).n;
const bigTotal = (db.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND artist_fans >= ?").get(FLOOR) as any).n;

function how(a: any): string {
  const key = normalize(a.artist);
  if (seeds.has(key)) return "YOU ADDED THEM";
  if (searched.some((s) => s.includes(key) && key.length > 3)) return "a tester searched them";
  return grownFrom.has(a.id) ? "came in alone, then grew" : "RELATED ARTIST - nobody chose them";
}

console.log(`\n${bigTotal} of ${allPlayable} playable tracks (${Math.round(1000*bigTotal/allPlayable)/10}%) are by artists over ${FLOOR.toLocaleString()} followers\n`);
console.log(`${"tracks".padStart(6)} ${"followers".padStart(10)}  ${"artist".padEnd(26)} how they got in`);
const tally: Record<string, number> = {};
for (const a of big) {
  const h = how(a);
  tally[h] = (tally[h] ?? 0) + a.n;
  console.log(`${String(a.n).padStart(6)} ${String(a.fans ?? 0).padStart(10)}  ${String(a.artist).slice(0, 25).padEnd(26)} ${h}`);
}
console.log(`\nACROSS THOSE ${big.length} ARTISTS, BY TRACKS:`);
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(5)}  ${k}`);
