// Can each tester's own past searches fill a taste quiz?
//
//   npm run seedcheck                      every person's searches
//   npm run seedcheck -- dakot himan       only people whose name contains one of these words
//
// A quiz seed has to do three things: still resolve to a stored track (db.findByQuery, the
// database-only lookup - no Deezer call), have a preview clip so the ear gets a reference, and have
// a deep enough match list to offer a contrast pair - one track from rank 1-5 and one from rank
// 40-80. A seed with a thin tail can only offer two near-identical tracks, and the answer would
// separate nothing.
//
// Ranks are what the app would show today on the default "balanced" preset, sorted by match. Which
// preset each tester used at the time is not logged, so it cannot be reproduced.
//
// No network, no writes. Two guards, because importing engine/db.ts creates a database wherever
// CRATE_DB_PATH points (see handoff SESSION-2026-10-19 §9.4): it refuses to start if the file is
// missing, and it runs a known-good and a known-bad search first and stops if either comes out wrong.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const DEPTH = 400;          // what the app ranks before cutting, server.ts RANKED_CEILING
const FULL_DEEP = 80;       // rank 40-80 fully available
const MIN_DEEP = 40;        // at least one track past rank 40
const MIN_PLAYABLE = 10_000;
// Known answers. Both seeds are confirmed in the live library (SESSION-2026-10-19 §0 and §5.5).
const CONTROL_GOOD = "Ignez - Euphoria";
const CONTROL_BAD = "Zqxv Nowhere - Qqqzz Nothing";

async function main() {
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`);
    process.exit(1);
  }
  // Separate handle for the searches log: it is a plain SELECT, and keeps this file from depending
  // on engine/access.ts, which has write paths of its own.
  const raw = new DatabaseSync(DB_PATH);
  const playable = (raw.prepare("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NOT NULL").get() as { n: number }).n;
  if (playable < MIN_PLAYABLE) {
    console.error(`Only ${playable} playable tracks at ${DB_PATH} - that is not the live library. Stopping.`);
    process.exit(1);
  }

  const db = await import("../engine/db");
  const { findMatches } = await import("../engine/match");

  const check = (query: string) => {
    const seed = db.findByQuery(query);
    if (!seed) return { seed: null, available: 0 };
    return { seed, available: findMatches(seed, "match", "balanced", DEPTH).length };
  };

  console.log(`\ndatabase: ${DB_PATH}`);
  console.log(`playable tracks: ${playable}   genre guard: ${process.env.CRATE_GENRE_GUARD ? "on" : "OFF"}`);

  const good = check(CONTROL_GOOD);
  const bad = check(CONTROL_BAD);
  const controlsOk = !!good.seed && good.available >= FULL_DEEP && !bad.seed;
  console.log(`control "${CONTROL_GOOD}": ${good.seed ? `resolves, ${good.available} matches` : "DOES NOT RESOLVE"}  (expected: resolves, ${FULL_DEEP}+)`);
  console.log(`control "${CONTROL_BAD}": ${bad.seed ? "RESOLVES" : "does not resolve"}  (expected: does not resolve)`);
  if (!controlsOk) {
    console.error("\nCONTROL FAILED - this output cannot be trusted. Stopping.");
    process.exit(1);
  }

  // --boost: how many seeds does the small-artist boost change on page one? That is how many seeds
  // the blind boost quiz can use, so it sets the size of the experiment before anyone listens.
  if (process.argv.includes("--boost")) {
    const { sharedSeeds, boostPair } = await import("../engine/taste");
    const shared = sharedSeeds();
    let ok = 0;
    console.log(`\nSHARED QUIZ LIST (${shared.length} seeds) - does the boost change page one?\n`);
    for (const so of shared) {
      const seed = db.findByDbId(so.seedTrackId)!;
      const pair = boostPair(seed);
      if (pair) ok++;
      console.log(`  ${(seed.artist + " - " + seed.title).slice(0, 46).padEnd(46)} ${pair ? `in: #${String(pair.inn.rank).padStart(2)} ${String(pair.inn.m.track.artistFans ?? "?").padStart(6)} fans   out: was #${String(pair.out.rank).padStart(2)} ${String(pair.out.m.track.artistFans ?? "?").padStart(7)} fans` : "no change"}`);
    }
    console.log(`\n  ${ok} of ${shared.length} shared seeds can fill a boost pair. The bar needs 12 decided seeds, so fewer than 12 here means the experiment is too small.`);
    const sample = [...db.samplePlayableInBand(0, 115, 10), ...db.samplePlayableInBand(115, 136, 10), ...db.samplePlayableInBand(136, 400, 10)];
    const okS = sample.filter((seed) => boostPair(seed)).length;
    console.log(`  Random sample of ${sample.length} playable seeds: ${okS} change on page one.\n`);
    return;
  }

  // --label: how many seeds can fill the LABEL quiz (a same-label track by another artist inside
  // the first 100 ranks, and a different-label track at a similar rank)? Reports the shared quiz
  // list and a random sample of the whole pool, so the second figure is a rate and the first is
  // what testers will actually meet. Read-only.
  if (process.argv.includes("--label")) {
    const { sharedSeeds, labelPair } = await import("../engine/taste");
    const rows = (seed: any) => {
      const ranked = findMatches(seed, "match", "balanced", 150);
      const pair = labelPair(seed, ranked);
      return { pair, same: pair ? pair.same.index + 1 : null, other: pair ? pair.other.index + 1 : null, n: ranked.length };
    };
    const shared = sharedSeeds();
    let ok = 0;
    console.log(`\nSHARED QUIZ LIST (${shared.length} seeds) - can each fill a label pair?\n`);
    for (const so of shared) {
      const seed = db.findByDbId(so.seedTrackId)!;
      const r = rows(seed);
      if (r.pair) ok++;
      console.log(`  ${(seed.artist + " - " + seed.title).slice(0, 46).padEnd(46)} ${seed.label ? "label " + String(seed.label).slice(0, 18).padEnd(18) : "no label".padEnd(24)} ${r.pair ? `same-label rank ${String(r.same).padStart(3)} · other rank ${String(r.other).padStart(3)}` : "NO PAIR"}`);
    }
    console.log(`\n  ${ok} of ${shared.length} shared seeds can fill a label pair.`);
    const sample = [...db.samplePlayableInBand(0, 115, 10), ...db.samplePlayableInBand(115, 136, 10), ...db.samplePlayableInBand(136, 400, 10)];
    let okS = 0, noLabel = 0, noPeer = 0;
    for (const seed of sample) {
      if (!seed.label) { noLabel++; continue; }
      if (rows(seed).pair) okS++; else noPeer++;
    }
    console.log(`  Random sample of ${sample.length} playable seeds: ${okS} can fill one, ${noPeer} have a label but no same-label peer in the first 100 ranks, ${noLabel} have no label.\n`);
    return;
  }

  // --picked checks Mahta's own hand-chosen seeds rather than anyone's search history. Same three
  // tests, so a seed that cannot fill a quiz is found here rather than halfway through a listen.
  if (process.argv.includes("--picked")) {
    const { PICKED_SEEDS } = await import("../engine/taste");
    console.log(`\n${"=".repeat(100)}\nMahta's picked seeds\n`);
    let keep = 0;
    for (const q of PICKED_SEEDS) {
      const { seed, available } = check(q);
      let verdict: string;
      if (!seed) verdict = "DROP  does not resolve to a stored track";
      else if (!seed.previewUrl) verdict = "DROP  seed has no preview clip to play";
      else if (available < MIN_DEEP) verdict = `DROP  only ${available} matches, no rank 40+`;
      else if (available < FULL_DEEP) { verdict = `PARTIAL  deep pick limited to rank 40-${available}`; keep++; }
      else { verdict = "KEEP"; keep++; }
      console.log(`  ${q.padEnd(34)} -> ${seed ? `${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM, id ${seed.id})` : "-"}`);
      console.log(`      matches available: ${String(available).padStart(3)}   ${verdict}`);
    }
    console.log(`\n  ${keep} of ${PICKED_SEEDS.length} picked seeds are usable.\n`);
    return;
  }

  const people = raw.prepare(`
    SELECT ue.device_id AS device, COALESCE(dv.name, '(no name)') AS name, COUNT(*) AS n
    FROM usage_events ue LEFT JOIN devices dv ON dv.device_id = ue.device_id
    WHERE ue.event_type = 'search' AND ue.detail IS NOT NULL AND length(trim(ue.detail)) > 0
    GROUP BY ue.device_id ORDER BY name COLLATE NOCASE
  `).all() as { device: string; name: string; n: number }[];

  console.log(`\nEveryone who has searched (name exactly as stored · device id start · searches):`);
  for (const p of people) console.log(`   ${p.name.padEnd(20)} ${p.device.slice(0, 20)}  ${p.n}`);

  const wanted = process.argv.slice(2).map((w) => w.toLowerCase());
  const chosen = wanted.length ? people.filter((p) => wanted.some((w) => p.name.toLowerCase().includes(w))) : people;
  if (wanted.length) {
    for (const w of wanted) {
      if (!chosen.some((p) => p.name.toLowerCase().includes(w))) console.log(`\n   nobody's name contains "${w}"`);
    }
  }

  const searchesOf = raw.prepare(`
    SELECT trim(detail) AS q, COUNT(*) AS n, MAX(created_at) AS last
    FROM usage_events WHERE event_type = 'search' AND device_id = ? AND detail IS NOT NULL AND length(trim(detail)) > 0
    GROUP BY lower(trim(detail)) ORDER BY last DESC
  `);

  for (const p of chosen) {
    const rows = searchesOf.all(p.device) as { q: string; n: number; last: string }[];
    console.log(`\n${"=".repeat(100)}\n${p.name}  (device ${p.device.slice(0, 20)}, ${rows.length} different searches)\n`);
    const usedSeeds = new Set<number>();
    let keep = 0, partial = 0;
    for (const r of rows) {
      const { seed, available } = check(r.q);
      let verdict: string;
      if (!seed) verdict = "DROP  does not resolve to a stored track";
      else if (!seed.previewUrl) verdict = "DROP  seed has no preview clip to play";
      else if (usedSeeds.has(seed.id)) verdict = "DROP  same seed as an earlier search";
      else if (available < MIN_DEEP) verdict = `DROP  only ${available} matches, no rank 40+`;
      else if (available < FULL_DEEP) { verdict = `PARTIAL  deep pick limited to rank 40-${available}`; partial++; }
      else { verdict = "KEEP"; keep++; }
      if (seed && seed.previewUrl) usedSeeds.add(seed.id);
      console.log(`  ${r.q.slice(0, 48).padEnd(48)} ${r.n > 1 ? `${r.n}x` : "  "}`);
      console.log(`      -> ${seed ? `${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM, id ${seed.id})` : "-"}`);
      console.log(`      matches available: ${String(available).padStart(3)}   ${verdict}`);
    }
    console.log(`\n  ${p.name}: ${keep} usable seeds${partial ? `, plus ${partial} partial` : ""}`);
  }
  console.log("");
}

main();
