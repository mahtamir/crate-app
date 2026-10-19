// What would the server-side follower filter change? Old page against new page, side by side.
//
//   npm run filtercheck                         12 random playable seeds, both tiers
//   npm run filtercheck -- "Artist - Title"     one named seed, listing both pages in full
//
// OLD = what a tester gets today: the first 64 matches, with the browser then hiding the ones that
// are not in the chosen tier. NEW = the whole ranked list down to CRATE_FILTER_DEPTH, filtered, then
// the first 64. Same ranking order in both; the filter never re-sorts and never pads.
//
// Random seeds are random on purpose (db.samplePlayableInBand draws ORDER BY RANDOM() across three
// tempo bands), so the summary is a rate, not a picture of where a problem was expected.
//
// No network, no writes. Same guards as seedcheck: it refuses to start on a missing or small
// database, because importing engine/db.ts would otherwise create an empty one, and it checks a
// planted known answer before printing anything.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_PLAYABLE = 10_000;
const PAGE = 64;          // what the app sends today (server.ts MATCHES_SENT)
const RANKED = 400;       // server.ts RANKED_CEILING
const SEEDS = 12;

async function main() {
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`);
    process.exit(1);
  }
  const raw = new DatabaseSync(DB_PATH, { readOnly: true });
  const playable = (raw.prepare("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NOT NULL").get() as { n: number }).n;
  if (playable < MIN_PLAYABLE) {
    console.error(`Only ${playable} playable tracks at ${DB_PATH} - that is not the live library. Stopping.`);
    process.exit(1);
  }

  const db = await import("../engine/db");
  const { findMatches } = await import("../engine/match");
  const { filterByFollowers, inTier, FILTER_DEPTH } = await import("../engine/filter");
  type Tier = "underground" | "emerging";

  // CONTROL, known answer: the tier rule itself, on values whose answer is fixed by the thresholds.
  const controlOk =
    inTier(4999, "underground") && !inTier(5000, "underground") &&
    inTier(5000, "emerging") && inTier(50000, "emerging") && !inTier(50001, "emerging") &&
    !inTier(null, "underground") && inTier(null, "any");
  if (!controlOk) {
    console.error("CONTROL FAILED - the tier rule disagrees with its own thresholds. Stopping.");
    process.exit(1);
  }

  const oldPage = (ranked: ReturnType<typeof findMatches>, tier: Tier) =>
    ranked.slice(0, PAGE).filter((m) => inTier(m.track.artistFans, tier));
  const newPage = (ranked: ReturnType<typeof findMatches>, tier: Tier) =>
    filterByFollowers(ranked, tier).slice(0, PAGE);

  const named = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  console.log(`\ndatabase: ${DB_PATH}   playable: ${playable}   genre guard: ${process.env.CRATE_GENRE_GUARD ? "on" : "OFF"}   filter depth: ${FILTER_DEPTH}`);

  if (named.length > 0) {
    for (const q of named) {
      const seed = db.findByQuery(q);
      if (!seed) { console.log(`\n"${q}" does not resolve to a stored track.`); continue; }
      const ranked = findMatches(seed, "match", "balanced", RANKED);
      console.log(`\n${"=".repeat(96)}\nSEED: ${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM)   ${ranked.length} ranked matches`);
      for (const tier of ["underground", "emerging"] as Tier[]) {
        const o = oldPage(ranked, tier), n = newPage(ranked, tier);
        const oldIds = new Set(o.map((m) => m.track.id));
        console.log(`\n  ${tier.toUpperCase()}   today ${o.length} tracks   ->   server filter ${n.length} tracks`);
        console.log(`  ${"rank".padStart(4)}  ${"score".padStart(5)}  ${"fans".padStart(7)}  track`);
        for (const m of n) {
          const rank = ranked.indexOf(m) + 1;
          console.log(`  ${String(rank).padStart(4)}  ${m.score.toFixed(1).padStart(5)}  ${String(m.track.artistFans ?? "?").padStart(7)}  ${oldIds.has(m.track.id) ? "  " : "+ "}${m.track.artist} - ${m.track.title}`);
        }
        console.log(`  ("+" = not on today's page)`);
      }
    }
    console.log("");
    return;
  }

  const seeds = [
    ...db.samplePlayableInBand(0, 115, SEEDS / 3),
    ...db.samplePlayableInBand(115, 136, SEEDS / 3),
    ...db.samplePlayableInBand(136, 400, SEEDS / 3),
  ];
  for (const tier of ["underground", "emerging"] as Tier[]) {
    let shorter = 0, longer = 0, same = 0, newBeyond = 0, newTotal = 0, oldSum = 0, newSum = 0, empty = 0;
    for (const seed of seeds) {
      const ranked = findMatches(seed, "match", "balanced", RANKED);
      const o = oldPage(ranked, tier), n = newPage(ranked, tier);
      oldSum += o.length; newSum += n.length;
      if (n.length === 0) empty++;
      if (n.length > o.length) longer++; else if (n.length < o.length) shorter++; else same++;
      const oldIds = new Set(o.map((m) => m.track.id));
      for (const m of n) if (!oldIds.has(m.track.id)) { newTotal++; if (ranked.indexOf(m) >= PAGE) newBeyond++; }
    }
    console.log(`\n${tier.toUpperCase()}  -  ${seeds.length} random playable seeds`);
    console.log(`  average page today        ${(oldSum / seeds.length).toFixed(1)} tracks`);
    console.log(`  average page, new filter  ${(newSum / seeds.length).toFixed(1)} tracks`);
    console.log(`  new page longer on ${longer} seeds, same on ${same}, shorter on ${shorter}; empty on ${empty}`);
    console.log(`  tracks only the new filter finds: ${newTotal}, of which ${newBeyond} sit past rank ${PAGE} (the part today's filter can never reach)`);
  }
  console.log(`\nSample of ${seeds.length} - a rate with wide error, not a verdict. Name a seed to see both pages in full.\n`);
}

main();
