// Would a recipe have kept what testers saved, and moved out what they flagged? Read-only.
//
//   npm run recipecheck                        testers' saves and flags, then 20 random searches
//   npm run recipecheck -- 40                  ... with 40 random searches
//   npm run recipecheck -- "artist - title"    one search: page one under each recipe, one after another
//
// WHY THIS EXISTS
// The recipes in engine/match.ts (picked on the server with CRATE_RECIPE) change what page one holds.
// Mahta's ears decide, but ears get a few pages. Testers have already judged far more: every saved track
// keeps the search it was saved from (saved_tracks.data.savedFromQuery), and every "not a match" flag keeps
// the search and the track (usage_events). That is the only ground truth Crate has. A recipe worth hearing
// keeps the saved tracks where they were and moves the flagged ones down or out - this counts both before
// anyone listens, and names every saved track a recipe would take away.
//
// READ IT FOR WHAT IT IS
//  - Ranks are recomputed on today's pool, not the list the tester saw that day. "today" is the baseline
//    each recipe is read against, never the day of the save.
//  - A few dozen judgements from a handful of people. A hint that says where to listen, not a result.
//  - Every list is ranked with the recipe passed in explicitly, so a CRATE_RECIPE in .env changes nothing
//    here. The other switches (CRATE_GENRE_GUARD...) apply to every column alike, as on the server.
//
// No network, no writes.
import "dotenv/config";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import * as db from "../engine/db";
import { pickMatches, RECIPES, scoreCandidates, type MatchRecipe, type ScoredMatch } from "../engine/match";
import { normalize } from "../engine/normalize";
import type { AnalyzedTrack } from "../engine/types";

const PAGE = 16;
const SENT = 64; // what one search hands the app: four pages
const raw = new DatabaseSync(process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite"));
const NAMES = Object.keys(RECIPES); // "today" first
const args = process.argv.slice(2).filter((a) => a !== "--");
const ONE = args.join(" ").trim();
const asNumber = Number(ONE);
const SAMPLES = ONE && !Number.isNaN(asNumber) ? Math.max(3, Math.floor(asNumber)) : 20;

// Score a seed once - the slow part - and let every recipe pick from that same list.
const pick = (scored: ScoredMatch[], limit: number): Record<string, ScoredMatch[]> =>
  Object.fromEntries(NAMES.map((n) => [n, pickMatches(scored, "score", limit, RECIPES[n])]));
const pageOne = (seed: AnalyzedTrack) => pick(scoreCandidates(seed, "balanced"), PAGE);

/** In plain words, why a recipe leaves a track out - read off the recipe itself, so it cannot drift. */
function whyOut(t: AnalyzedTrack, r: MatchRecipe): string {
  if (r.maxFans !== undefined && t.artistFans !== null && t.artistFans > r.maxFans) return `artist has ${t.artistFans.toLocaleString()} followers`;
  if (r.minSeconds !== undefined && t.durationSec !== null && t.durationSec < r.minSeconds) return `only ${t.durationSec}s long`;
  if (r.maxSeconds !== undefined && t.durationSec !== null && t.durationSec > r.maxSeconds) return `${Math.round(t.durationSec / 60)} min long`;
  return "pushed out by the per-artist cap";
}

const count = (sql: string) => {
  try { return (raw.prepare(sql).get() as { n: number }).n; } catch { return 0; }
};
const pct = (x: number, of: number) => (of ? `${Math.round((100 * x) / of)}%` : "-");

// ---- One search, page one under each recipe ----

if (ONE && Number.isNaN(asNumber)) {
  const seed = db.findByQuery(ONE);
  if (!seed) {
    console.log(`\n"${ONE}" is not in the library. Search it in the app once, then run this again.\n`);
    process.exit(1);
  }
  const lists = pageOne(seed);
  const todayIds = new Set(lists.today.map((m) => m.track.id));
  console.log(`\nSEED  ${seed.artist} - ${seed.title}  ·  ${Math.round(seed.bpm)} BPM\n`);
  for (const name of NAMES) {
    console.log(`  ${name.toUpperCase()}${name === "today" ? "  (what the live app shows)" : "  (+ = not on today's page one)"}`);
    lists[name].forEach((m, i) => {
      const fans = m.track.artistFans === null ? "fans ?" : `${m.track.artistFans.toLocaleString()} fans`;
      const mark = name !== "today" && !todayIds.has(m.track.id) ? "+" : " ";
      console.log(`  ${mark}${String(i + 1).padStart(2)}  ${m.score.toFixed(1).padStart(4)}  ${`${m.track.artist} - ${m.track.title}`.slice(0, 56).padEnd(57)} ${fans}`);
    });
    console.log("");
  }
  process.exit(0);
}

// ---- The pool, as the recipes see it ----

const playable = count("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''");
const P = "preview_url IS NOT NULL AND preview_url != ''";
console.log(`\nTHE POOL  ·  ${playable.toLocaleString()} playable tracks`);
console.log(`  by artists over 50k followers   ${String(count(`SELECT COUNT(*) n FROM tracks WHERE ${P} AND artist_fans > 50000`)).padStart(7)}   ${pct(count(`SELECT COUNT(*) n FROM tracks WHERE ${P} AND artist_fans > 50000`), playable)}`);
console.log(`  follower count unknown          ${String(count(`SELECT COUNT(*) n FROM tracks WHERE ${P} AND artist_fans IS NULL`)).padStart(7)}`);
console.log(`  shorter than 90 seconds         ${String(count(`SELECT COUNT(*) n FROM tracks WHERE ${P} AND duration_sec < 90`)).padStart(7)}`);
console.log(`  longer than 15 minutes          ${String(count(`SELECT COUNT(*) n FROM tracks WHERE ${P} AND duration_sec > 900`)).padStart(7)}`);
console.log(`  length unknown                  ${String(count(`SELECT COUNT(*) n FROM tracks WHERE ${P} AND duration_sec IS NULL`)).padStart(7)}`);

// ---- Part 1: what testers actually judged ----

interface Judged { who: string; q: string; trackId: number | null; artist: string; title: string }

function readSaves(): Judged[] {
  let rows: { name: string; item_id: string; data: string }[] = [];
  try {
    rows = raw.prepare(`SELECT COALESCE(d.name, s.device_id) AS name, s.item_id, s.data FROM saved_tracks s
      LEFT JOIN devices d ON d.device_id = s.device_id`).all() as typeof rows;
  } catch {
    try { rows = raw.prepare("SELECT device_id AS name, item_id, data FROM saved_tracks").all() as typeof rows; } catch { return []; }
  }
  const out: Judged[] = [];
  for (const r of rows) {
    let d: any;
    try { d = JSON.parse(r.data); } catch { continue; }
    const id = /^db-\d+$/.test(String(r.item_id)) ? Number(String(r.item_id).slice(3)) : null;
    out.push({ who: String(r.name).slice(0, 14), q: typeof d.savedFromQuery === "string" ? d.savedFromQuery.trim() : "", trackId: id, artist: String(d.artist ?? ""), title: String(d.title ?? "") });
  }
  return out;
}

// Replayed in order, the way `npm run notmatch` does: a flag is live until its undo.
function readFlags(): Judged[] {
  let rows: { device_id: string; name: string; event_type: string; detail: string }[] = [];
  try {
    rows = raw.prepare(`SELECT u.device_id, COALESCE(d.name, u.device_id) AS name, u.event_type, u.detail FROM usage_events u
      LEFT JOIN devices d ON d.device_id = u.device_id
      WHERE u.event_type IN ('dislike', 'undislike') AND u.detail IS NOT NULL ORDER BY u.id`).all() as typeof rows;
  } catch { return []; }
  const live = new Map<string, Judged>();
  for (const r of rows) {
    let d: any;
    try { d = JSON.parse(r.detail); } catch { continue; }
    const f: Judged = { who: String(r.name).slice(0, 14), q: String(d.q ?? "").trim(), trackId: null, artist: String(d.artist ?? ""), title: String(d.title ?? "") };
    const key = `${r.device_id}|${normalize(f.q)}|${normalize(f.artist)}|${normalize(f.title)}`;
    if (r.event_type === "dislike") live.set(key, f);
    else live.delete(key);
  }
  return [...live.values()];
}

const findIn = (list: ScoredMatch[], j: Judged) =>
  j.trackId !== null
    ? list.findIndex((m) => m.track.id === j.trackId)
    : list.findIndex((m) => normalize(m.track.title) === normalize(j.title) && normalize(m.track.artist).includes(normalize(j.artist.split(",")[0])));

interface Row { page: number; sent: number; gone: number; up: number; down: number }
function judge(items: Judged[]) {
  const rows: Record<string, Row> = Object.fromEntries(NAMES.map((n) => [n, { page: 0, sent: 0, gone: 0, up: 0, down: 0 }]));
  const goneNames: Record<string, string[]> = Object.fromEntries(NAMES.map((n) => [n, []]));
  let usable = 0, noQuery = 0, noSeed = 0, notListed = 0;
  // One search at a time, and its lists dropped before the next. A whole list holds ~20,000 scored
  // candidates; keeping every search's at once took 1.2 GB on a library the live pool's size (measured
  // 2026-10-16), and the first live run stopped without a word.
  const bySearch = new Map<string, Judged[]>();
  for (const j of items) {
    if (!j.q) { noQuery++; continue; }
    const k = normalize(j.q);
    if (!bySearch.has(k)) bySearch.set(k, []);
    bySearch.get(k)!.push(j);
  }
  for (const group of bySearch.values()) {
    const seed = db.findByQuery(group[0].q);
    if (!seed) { noSeed += group.length; continue; }
    const lists = pick(scoreCandidates(seed, "balanced"), Number.MAX_SAFE_INTEGER);
    process.stdout.write("."); // one per search, so a long run never looks stuck
    for (const j of group) {
      const base = findIn(lists.today, j);
      if (base < 0) { notListed++; continue; }
      usable++;
      const track = lists.today[base].track;
      for (const n of NAMES) {
        const at = findIn(lists[n], j);
        const r = rows[n];
        if (at < 0) {
          r.gone++;
          goneNames[n].push(`${j.who} · "${j.q}" -> ${track.artist} - ${track.title}  (${whyOut(track, RECIPES[n])})`.slice(0, 150));
          continue;
        }
        if (at < PAGE) r.page++;
        if (at < SENT) r.sent++;
        if (at < base) r.up++;
        if (at > base) r.down++;
      }
    }
  }
  return { rows, goneNames, usable, noQuery, noSeed, notListed };
}

const saves = readSaves();
const flags = readFlags();
process.stdout.write(`\nScoring the searches testers saved from and flagged in`);
const S = judge(saves);
const F = judge(flags);
console.log("\n");

console.log(`PART 1 - WHAT TESTERS JUDGED  ·  ${saves.length} saved tracks, ${flags.length} live "not a match" flags`);
console.log(`  usable: ${S.usable} saves and ${F.usable} flags whose track is still in that search's list today.`);
console.log(`  left out: saves with no search recorded ${S.noQuery} · search no longer found ${S.noSeed + F.noSeed} · track no longer in the list ${S.notListed + F.notListed}\n`);
console.log(`  ${"".padEnd(13)} ${"SAVED - should stay up".padEnd(41)} ${"FLAGGED - should go down or out"}`);
console.log(`  ${"recipe".padEnd(13)} ${"page 1".padStart(7)} ${"first 64".padStart(9)} ${"higher".padStart(7)} ${"lower".padStart(6)} ${"gone".padStart(5)}    ${"page 1".padStart(7)} ${"first 64".padStart(9)} ${"higher".padStart(7)} ${"lower".padStart(6)} ${"gone".padStart(5)}`);
for (const n of NAMES) {
  const s = S.rows[n], f = F.rows[n];
  const cells = (r: Row) => `${String(r.page).padStart(7)} ${String(r.sent).padStart(9)} ${String(r.up).padStart(7)} ${String(r.down).padStart(6)} ${String(r.gone).padStart(5)}`;
  console.log(`  ${n.padEnd(13)} ${cells(s)}    ${cells(f)}`);
}
for (const n of NAMES.slice(1)) {
  if (S.goneNames[n].length) {
    console.log(`\n  SAVED tracks "${n}" would take away (${S.goneNames[n].length}) - a real person wanted each one:`);
    for (const line of S.goneNames[n].slice(0, 12)) console.log(`    ${line}`);
  }
  if (F.goneNames[n].length) {
    console.log(`\n  FLAGGED tracks "${n}" would take away (${F.goneNames[n].length}):`);
    for (const line of F.goneNames[n].slice(0, 12)) console.log(`    ${line}`);
  }
}
console.log(`
  "higher" / "lower" - against where the same track sits today. Under ~20 usable rows, read this as a hint
  of where to listen, not a result.
`);

// ---- Part 2: what each recipe changes on page one, over random searches ----

const third = Math.ceil(SAMPLES / 3);
const seeds = ([[0, 115], [115, 136], [136, 400]] as const).flatMap(([lo, hi]) => db.samplePlayableInBand(lo, hi, third));
const agg = Object.fromEntries(NAMES.map((n) => [n, { changed: 0, famous: 0, junk: 0, offTempo: 0, artists: 0, short: 0 }]));
process.stdout.write(`Ranking ${seeds.length} random searches`);
for (const seed of seeds) {
  const lists = pageOne(seed);
  const todayIds = lists.today.map((m) => m.track.id).sort().join(",");
  for (const n of NAMES) {
    const p = lists[n], a = agg[n];
    if (p.map((m) => m.track.id).sort().join(",") !== todayIds) a.changed++;
    a.famous += p.filter((m) => (m.track.artistFans ?? 0) > 50_000).length;
    a.junk += p.filter((m) => m.track.durationSec !== null && (m.track.durationSec < 90 || m.track.durationSec > 900)).length;
    a.offTempo += p.filter((m) => m.tempoRelation !== "same").length;
    a.artists += new Set(p.map((m) => normalize(m.track.artist))).size;
    if (p.length < PAGE) a.short++;
  }
  process.stdout.write(".");
}
const n = Math.max(1, seeds.length);
console.log(`\n\nPART 2 - WHAT EACH RECIPE CHANGES ON PAGE ONE  ·  ${seeds.length} random searches, averages per page`);
console.log(`  ${"recipe".padEnd(13)} ${"pages changed".padStart(14)} ${"artists >50k".padStart(13)} ${"snippets/mixes".padStart(15)} ${"half/double".padStart(12)} ${"artists".padStart(8)} ${"pages short".padStart(12)}`);
for (const name of NAMES) {
  const a = agg[name];
  console.log(`  ${name.padEnd(13)} ${(name === "today" ? "-" : `${a.changed} of ${seeds.length}`).padStart(14)} ${(a.famous / n).toFixed(1).padStart(13)} ${(a.junk / n).toFixed(1).padStart(15)} ${(a.offTempo / n).toFixed(1).padStart(12)} ${(a.artists / n).toFixed(1).padStart(8)} ${String(a.short).padStart(12)}`);
}
console.log(`
  "pages short" - searches where the recipe leaves fewer than ${PAGE} matches: the cost to watch on thin shelves.
  "half/double" - tracks on page one at half or double the tempo; recorded for a later idea, untouched here.
`);
