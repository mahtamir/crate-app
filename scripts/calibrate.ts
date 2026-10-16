// Where does the live score curve actually sit, and does the top of it pile up at 10.0? Read-only.
//
//   npm run calibrate              testers' last 40 searches (topped up with random seeds if fewer)
//   npm run calibrate -- 80        up to 80 searches
//   npm run calibrate -- 40 1.08   ... and show what CRATE_SCORE_TOP=1.08 would do instead of the suggestion
//
// The score range in engine/match.ts (SCORE_FLOOR / SCORE_CEIL) has to be set from the pool it will run on.
// It was first set from a dev copy that scored lower than the live pool, so on the live server seven matches
// read 10.0 and the first page piled against the ceiling. This prints the real curve and what it implies.
//
// WHAT IT MEASURES
// Each match's real strength (`value` in engine/match.ts: the sound similarity as a share of what the seed
// could reach, plus the label and related-artist lifts), unclamped. An earlier version read the stored
// rawScore instead, which is cut at 10 and so could never show anything above 1.00 - the ceiling it
// suggested was the clamp, not the pool.
//
// Then the 10.0 pile-up: how many page-one tracks read 10.0 on today's scale, what CRATE_SCORE_TOP would
// end it, and what page one would look like with it - the numbers, and how many searches change order.
// Everything is ranked with the "today" recipe whatever CRATE_RECIPE says, because that is what live runs,
// and both scales are computed here from `value`, so a CRATE_SCORE_TOP already in .env changes nothing.
//
// No network, no writes.
import "dotenv/config";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import * as db from "../engine/db";
import {
  displayScore, pickMatches, RECIPES, scoreCandidates, SCORE_CEIL, SCORE_FLOOR, SCORE_KNEE, type ScoredMatch,
} from "../engine/match";
import type { AnalyzedTrack } from "../engine/types";

// Both scales are computed here from `value`; the engine's own number must be today's, whatever .env says.
delete process.env.CRATE_SCORE_TOP;

const PAGE = 16;
const SENT = 64; // what one search hands the app: four pages
const args = process.argv.slice(2).filter((a) => a !== "--");
const SAMPLES = Math.max(5, Math.floor(Number(args[0]) || 40));
const TRY_TOP = Number(args[1]) || 0;
const MIN_TESTER_SEARCHES = 20;

// ---- Which searches ----
// Testers' own searches first: they are what the scale is read on. Most recent first, one per seed.
const raw = new DatabaseSync(process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite"));
let queries: string[] = [];
try {
  queries = (raw.prepare(
    "SELECT detail FROM usage_events WHERE event_type = 'search' AND detail IS NOT NULL ORDER BY created_at DESC"
  ).all() as { detail: string }[]).map((r) => r.detail.trim()).filter(Boolean);
} catch { /* no usage_events table on this copy: random seeds only */ }

const seeds: AnalyzedTrack[] = [];
const seen = new Set<number>();
const askedQueries = new Set<string>();
for (const q of queries) {
  if (seeds.length >= SAMPLES) break;
  const key = q.toLowerCase();
  if (askedQueries.has(key)) continue;
  askedQueries.add(key);
  const t = db.findByQuery(q);
  if (t && !seen.has(t.id)) { seen.add(t.id); seeds.push(t); }
}
const fromTesters = seeds.length;
if (fromTesters < MIN_TESTER_SEARCHES) {
  const third = Math.ceil((SAMPLES - fromTesters) / 3);
  for (const t of [
    ...db.samplePlayableInBand(0, 115, third),
    ...db.samplePlayableInBand(115, 136, third),
    ...db.samplePlayableInBand(136, 400, third),
  ]) if (!seen.has(t.id) && seeds.length < SAMPLES) { seen.add(t.id); seeds.push(t); }
}

// ---- Score each seed once, keep only what is printed ----

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))] : 0;
};
const v = (m: ScoredMatch) => m.value ?? 0;
const onScale = (scored: ScoredMatch[], top: number) =>
  scored.map((m) => ({ ...m, score: displayScore(v(m), top), baseScore: displayScore(v(m)) }));

interface Run { seed: AnalyzedTrack; kept: ScoredMatch[]; today: ScoredMatch[]; tester: boolean }
const runs: Run[] = [];
const rank1: number[] = [], rank16: number[] = [], rank100: number[] = [], rankLast: number[] = [];
const pageOneValues: number[] = [];
let engineMismatch = 0, checked = 0;
process.stdout.write(`\nScoring ${seeds.length} searches`);
for (const [i, seed] of seeds.entries()) {
  process.stdout.write(".");
  const scored = scoreCandidates(seed, "balanced");
  // Control: this script's "today" must be the engine's own number for every track, or nothing below holds.
  for (const m of scored) { checked++; if (m.score !== m.baseScore || displayScore(v(m)) !== m.baseScore) engineMismatch++; }
  const today = pickMatches(scored, "score", 300, RECIPES.today);
  if (today.length < PAGE) continue;
  const at = (i: number) => v(today[Math.min(i, today.length - 1)]);
  rank1.push(at(0)); rank16.push(at(PAGE - 1)); rank100.push(at(99)); rankLast.push(at(today.length - 1));
  for (const m of today.slice(0, PAGE)) pageOneValues.push(v(m));
  // Keep only what can reach the first 64 under either scale - the top 1000 by strength, with a lot of
  // room - so forty searches do not hold forty whole pools in memory. Kept in the engine's own order,
  // because exact ties fall back to it: re-sorted, the same ties came out differently. Checked below.
  const cut = scored.map(v).sort((a, b) => b - a)[Math.min(999, scored.length - 1)];
  runs.push({ seed, kept: scored.filter((m) => v(m) >= cut), today: today.slice(0, SENT), tester: i < fromTesters });
}
console.log(" done.");

const ids = (l: ScoredMatch[]) => l.map((m) => m.track.id).join();
const cutWrong = runs.filter((r) => ids(pickMatches(onScale(r.kept, 0), "score", SENT, RECIPES.today)) !== ids(r.today)).length;
console.log(`\n${runs.length} searches measured: ${runs.filter((r) => r.tester).length} from testers' own searches (most recent first),`);
console.log(`${seeds.length - fromTesters} random playable seeds across three tempo bands${fromTesters < MIN_TESTER_SEARCHES ? ` (fewer than ${MIN_TESTER_SEARCHES} tester searches found in the library)` : ""}.`);
console.log(`${seeds.length - runs.length} skipped for having fewer than ${PAGE} matches.`);
console.log(`Control: the kept top 1000 rebuild today's first ${SENT} exactly on ${runs.length - cutWrong} of ${runs.length} searches${cutWrong ? "  <-- MISMATCH" : ""}.`);
console.log(`Control: today's number recomputed here matches the engine's on ${checked - engineMismatch} of ${checked} tracks${engineMismatch ? "  <-- MISMATCH" : ""}.`);
if (cutWrong || engineMismatch) {
  console.log(`\nA control failed, so this script does not reproduce the engine. Stopping before any number is printed.\n`);
  process.exit(1);
}
if (!runs.length) process.exit(0);

const row = (label: string, xs: number[]) =>
  console.log(`  ${label.padEnd(10)} low ${q(xs, 0.05).toFixed(3)}   typical ${q(xs, 0.5).toFixed(3)}   high ${q(xs, 0.95).toFixed(3)}`);

console.log(`\nReal strength at each rank (0 = nothing alike; the lifts can take it past 1). low/high = 5th/95th percentile.\n`);
row("rank 1", rank1);
row("rank 16", rank16);
row("rank 100", rank100);
row("last", rankLast);

const floor = Math.max(0, q(rankLast, 0.05) - 0.03);
console.log(`\n  Bottom of the scale:  SCORE_FLOOR = ${SCORE_FLOOR.toFixed(2)} in use, ${floor.toFixed(2)} suggested` +
  (Math.abs(floor - SCORE_FLOOR) > 0.03 ? `  -> differs by ${Math.abs(floor - SCORE_FLOOR).toFixed(2)}, worth a look.` : "  -> within 0.03: leave it."));
console.log(`  Today a card reads 9.0 at ${SCORE_KNEE.toFixed(3)} and 10.0 from ${(SCORE_FLOOR + 0.995 * (SCORE_CEIL - SCORE_FLOOR)).toFixed(3)} up.`);

// ---- The top: 10.0 pile-up, today against a soft top ----

// A soft top whose 10.0 starts at the 95th percentile of page-one strength: about one track in twenty on
// page one reads 10.0. On the soft scale 10.0 starts 95% of the way from the knee to the top (rounding).
const p95 = q(pageOneValues, 0.95);
const suggested = Math.round((SCORE_KNEE + (p95 - SCORE_KNEE) / 0.95) * 100) / 100;
const top = TRY_TOP || suggested;

const pageStats = (top: number) => {
  let tens = 0, pilePages = 0, orderChanged = 0, setChanged = 0, sentChanged = 0;
  const first: number[] = [], fifth: number[] = [], last: number[] = [];
  let belowKneeMoved = 0;
  const listen: { r: Run; page: ScoredMatch[] }[] = [];
  for (const r of runs) {
    const list = top ? pickMatches(onScale(r.kept, top), "score", SENT, RECIPES.today) : r.today;
    const page = list.slice(0, PAGE);
    const n10 = page.filter((m) => m.score >= 10).length;
    tens += n10; if (n10 >= 2) pilePages++;
    first.push(page[0].score); fifth.push(page[Math.min(4, page.length - 1)].score); last.push(page[page.length - 1].score);
    const sorted = (l: ScoredMatch[]) => l.map((m) => m.track.id).sort((x, y) => x - y).join();
    if (ids(page) !== ids(r.today.slice(0, PAGE))) orderChanged++;
    if (ids(page.slice(0, 5)) !== ids(r.today.slice(0, 5))) listen.push({ r, page });
    if (sorted(page) !== sorted(r.today.slice(0, PAGE))) setChanged++;
    if (sorted(list) !== sorted(r.today)) sentChanged++;
    for (const m of list) if (v(m) <= SCORE_KNEE && m.score !== displayScore(v(m))) belowKneeMoved++;
  }
  return { tens: tens / runs.length, pilePages, orderChanged, setChanged, sentChanged, first, fifth, last, belowKneeMoved, listen };
};

// Control: the engine itself, with the switch really set, must give the lists simulated here.
// Two searches whose order the soft top changes, where a mistake would show, and one it leaves alone.
let engineAgrees = 0;
const movedHere = (r: Run) => ids(pickMatches(onScale(r.kept, top), "score", SENT, RECIPES.today)) !== ids(r.today);
const engineChecked = top > SCORE_CEIL
  ? [...runs.filter(movedHere).slice(0, 2), ...runs.filter((r) => !movedHere(r)).slice(0, 1)]
  : [];
for (const r of engineChecked) {
  process.env.CRATE_SCORE_TOP = String(top);
  const real = pickMatches(scoreCandidates(r.seed, "balanced"), "score", SENT, RECIPES.today);
  delete process.env.CRATE_SCORE_TOP;
  const sim = pickMatches(onScale(r.kept, top), "score", SENT, RECIPES.today);
  if (ids(real) === ids(sim) && real.map((m) => m.score).join() === sim.map((m) => m.score).join()) engineAgrees++;
}
if (engineChecked.length) {
  console.log(`Control: the engine with CRATE_SCORE_TOP=${top.toFixed(2)} really set gives the simulated first ${SENT}, numbers and order, on ${engineAgrees} of ${engineChecked.length} searches (${engineChecked.filter(movedHere).length} of them ones it reorders).`);
  if (engineAgrees < engineChecked.length) {
    console.log(`\nA control failed, so this script does not reproduce the engine. Stopping before any number is printed.\n`);
    process.exit(1);
  }
}

const now = pageStats(0);
const soft = pageStats(top);
const n = runs.length;
console.log(`\nPage one across ${n} searches                 today      CRATE_SCORE_TOP=${top.toFixed(2)}`);
const line = (label: string, a: string, b: string) => console.log(`  ${label.padEnd(44)}${a.padStart(6)}     ${b.padStart(6)}`);
line("tracks reading 10.0, per page (average)", now.tens.toFixed(1), soft.tens.toFixed(1));
line("searches with two or more 10.0s", `${now.pilePages}`, `${soft.pilePages}`);
line("typical #1", q(now.first, 0.5).toFixed(1), q(soft.first, 0.5).toFixed(1));
line("typical #5", q(now.fifth, 0.5).toFixed(1), q(soft.fifth, 0.5).toFixed(1));
line("typical #16", q(now.last, 0.5).toFixed(1), q(soft.last, 0.5).toFixed(1));
console.log(`\n  With it: page one's order changes on ${soft.orderChanged} of ${n} searches, which tracks are on page one on ${soft.setChanged},`);
console.log(`  which 64 are sent on ${soft.sentChanged}. Scores at or below 9.0 that changed: ${soft.belowKneeMoved} (must be 0).`);

console.log(top > SCORE_CEIL
  ? `\n  ${TRY_TOP ? "Tried" : "Suggested"}:  CRATE_SCORE_TOP=${top.toFixed(2)}   (page one's 95th percentile is ${p95.toFixed(3)})`
  : `\n  No pile-up to fix: page one's 95th percentile (${p95.toFixed(3)}) is under today's 10.0. Leave CRATE_SCORE_TOP unset.`);

// What to listen to: the searches whose top five would change, testers' own first.
const toHear = [...soft.listen].sort((a, b) => Number(b.r.tester) - Number(a.r.tester)).slice(0, 8);
if (top > SCORE_CEIL && toHear.length) {
  console.log(`\nWHERE TO LISTEN: ${soft.listen.length} of ${n} searches get a different top five. ${toHear.length} of them, testers' first.`);
  console.log(`Search each in the test copy with CRATE_SCORE_TOP=${top.toFixed(2)} set, and in the live app, and compare the top five.`);
  const name = (m: ScoredMatch) => `${m.track.artist} - ${m.track.title}`.slice(0, 40).padEnd(41);
  for (const { r, page } of toHear) {
    console.log(`\n  SEED  ${r.seed.artist} - ${r.seed.title}${r.tester ? "" : "   (random seed, not a tester's search)"}`);
    console.log(`        ${"today".padEnd(47)}with the soft top`);
    for (let i = 0; i < 5; i++) {
      const a = r.today[i], b = page[i];
      console.log(`    ${i + 1}  ${a ? `${a.score.toFixed(1).padStart(4)} ${name(a)}` : "".padEnd(46)} ${b ? `${b.score.toFixed(1).padStart(4)} ${b.track.artist} - ${b.track.title}`.slice(0, 50) : ""}`);
    }
  }
}
console.log(`
  Nothing here is applied. It prints; the server keeps whatever its .env says.
`);
