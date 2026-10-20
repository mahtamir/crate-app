// The taste test: a hidden blind quiz that records which match a person's EAR picks, so a later
// read-only tool can ask which stored field actually predicts it.
//
// Why it exists: on 30 random seeds only `key` separates a good match from the tail, and every
// piece of metadata layered on top (genre, label, related artists, fan count) has now failed to
// predict Mahta's ear. Nothing can be fixed until there is enough of her judgement to test against.
// See handoff/SESSION-2026-10-19.md §10.
//
// Three rules decide whether the data is worth anything, and all three live in this file:
//  1. The three candidates come from DIFFERENT depths (rank 1-5, 16-30, 40-80). Two off the top of
//     the same page are near-identical on every number Crate has, so the answer separates nothing.
//  2. Nothing identifying is sent to the page until the answer is stored - see buildQuiz, which
//     returns a preview clip and an id and no artist, title, label, rank or score. revealOf is a
//     separate call the page can only reach after answering.
//  3. One row per answer, holding only what cannot be looked up later. Loudness, energy, key and so
//     on are deliberately NOT copied in: they would go stale as the pool grows.
//
// Nothing here logs a search or grows the library. That is the point of it being separate from
// /api/search: a quiz seed must not land in usage_events, because usage_events is where the seed
// list itself comes from.
import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";
import * as db from "./db";
import { findMatches, type MatchPriority } from "./match";
import { artistsOverlap, normalize } from "./normalize";
import type { AnalyzedTrack } from "./types";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const store = new DatabaseSync(DB_PATH);

store.exec(`
  CREATE TABLE IF NOT EXISTS taste_verdicts (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id       TEXT NOT NULL,
    seed_track_id   INTEGER NOT NULL,
    seed_played_ms  INTEGER NOT NULL,
    -- Every candidate offered, as JSON: trackId, the band it came from, its rank and score at this
    -- moment, and how long it was actually played. The rank and score have to be frozen here: the
    -- pool grows daily, so re-deriving them later would answer a different question.
    candidates      TEXT NOT NULL,
    picked_track_id INTEGER,
    -- Separate from a null picked_track_id so "they said none of them" is never confused with a row
    -- that failed to record a pick. "None" is the most important answer on the page.
    picked_none     INTEGER NOT NULL,
    priority        TEXT NOT NULL,
    filters         TEXT NOT NULL,
    created_at      TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS taste_verdicts_device ON taste_verdicts (device_id);
`);
// Which quiz an answer belongs to. Null on every row written before this column existed, and null
// means "depth" - the original rank-3 / 23 / 60 quiz. Kept in one table so the two quizzes share
// the saving, the blindness and the listening times, but never mixed when reading the answers.
try { store.exec("ALTER TABLE taste_verdicts ADD COLUMN mode TEXT"); } catch { /* already has it */ }

/** How deep to rank. The deep band tops out at 80, so there is no reason to score further. */
const RANK_DEPTH = 80;
/** Below this many matches a seed cannot offer a contrast pair and is not worth asking about. */
const MIN_RANKED = 40;

/**
 * The three depths a candidate is drawn from, and the exact rank taken from each.
 *
 * Never two from one band: the whole question is whether Crate's own ranking predicts the ear, and
 * two tracks off the top of page one would be near-identical on every number it has.
 *
 * The rank is FIXED rather than drawn at random inside the band, so everyone judging a given seed
 * judges the same three records. That is what makes "did Dokatanna and Mahta agree on this track"
 * a question with an answer - with a random pick per person they would be rating different music
 * and could only ever be compared as averages, which is what the brief rules out.
 */
const BANDS = [
  { band: "top", at: 3, from: 1, to: 5 },
  { band: "mid", at: 23, from: 16, to: 30 },
  { band: "deep", at: 60, from: 40, to: RANK_DEPTH },
] as const;

/** The quiz always runs on the app's default settings, and stores that it did. */
export const QUIZ_PRIORITY: MatchPriority = "balanced";
export const QUIZ_FILTERS = { followers: "any", sort: "match" };

/**
 * Seeds Mahta chose by hand on 2026-10-19, written as she typed them give or take the word order.
 * They open the shared list. `npm run seedcheck -- --picked` says which still resolve.
 */
export const PICKED_SEEDS = [
  "Carl Finlow - Anomaly",
  "SDH - No Miracles",
  "James Shinra - Spinet",
  "100hz - The Field",
  "Bloodtone - Axiom",
];

/**
 * Whose past searches the shared list is built from, by the name stored on their device.
 *
 * Everyone answers the SAME list, including people who never searched these tracks - they are DJs,
 * and judging whether two records sit together does not require having looked one of them up.
 * One list is also the only way to ask whether two people agree about a particular track rather
 * than comparing two averages.
 */
export const SHARED_PEOPLE = ["Matt", "Dokatanna", "Rafaan", "himan"];

/**
 * Searches whose text resolves to a record the person plainly did not mean, checked by hand on
 * 2026-10-19. "reflex blue" finds Reflex - Blue Suede Shoes when the artist Reflex Blue is in the
 * library; "jerome hill" finds Jerome - Silent Hill when they meant Jerome Hill. An answer about
 * the wrong seed tells us nothing. Matched on the whole typed query, so "Jerome hill plastic jam"
 * - which resolves correctly - is untouched.
 */
const EXCLUDED_QUERIES = new Set(["reflex blue", "jerome hill"]);

/** How many seeds the shared list holds, and how far back to look per person to fill it. */
export const SHARED_SEED_LIMIT = 24;
const SCAN_PER_PERSON = 30;

/**
 * The shared list, cached: building it resolves up to a hundred search strings against the whole
 * track table, which is far too slow to repeat on every page load. Ten minutes is long enough that
 * a test session never pays for it twice and short enough that a fix lands without a restart.
 */
let sharedCache: { at: number; seeds: SeedOption[] } | null = null;
const SHARED_CACHE_MS = 60 * 60 * 1000;

/**
 * One fixed list of seeds for everybody: Mahta's hand-picked ones first, then the four testers'
 * own past searches taken in turn - one from each, round after round - so no single person's taste
 * fills the list. The order is the same for everyone and does not change between people.
 */
export function sharedSeeds(limit = SHARED_SEED_LIMIT): SeedOption[] {
  if (sharedCache && Date.now() - sharedCache.at < SHARED_CACHE_MS) return sharedCache.seeds;

  const out = resolveQueries(PICKED_SEEDS);
  const seen = new Set(out.map((s) => s.seedTrackId));

  const byPerson = SHARED_PEOPLE.map((name) => {
    const row = store
      .prepare("SELECT device_id FROM devices WHERE name = ? COLLATE NOCASE ORDER BY created_at ASC LIMIT 1")
      .get(name) as { device_id: string } | undefined;
    return row ? seedsForDevice(row.device_id, SCAN_PER_PERSON) : [];
  });

  for (let round = 0; out.length < limit; round++) {
    let addedThisRound = false;
    for (const list of byPerson) {
      if (out.length >= limit) break;
      const s = list[round];
      if (!s || seen.has(s.seedTrackId)) continue;
      seen.add(s.seedTrackId);
      out.push(s);
      addedThisRound = true;
    }
    // Every list is exhausted; the shared set is simply smaller than the cap.
    if (!addedThisRound && byPerson.every((l) => round >= l.length)) break;
  }

  sharedCache = { at: Date.now(), seeds: out };
  return out;
}

export interface SeedOption {
  seedTrackId: number;
  /** What they typed, so the list reads in their own words. */
  query: string;
  artist: string;
  title: string;
  bpm: number;
}

export interface QuizCandidate {
  /** Deliberately the only thing identifying it before an answer: an id and something to play. */
  candidateId: number;
  previewUrl: string;
}

export interface Quiz {
  seedTrackId: number;
  seedArtist: string;
  seedTitle: string;
  seedBpm: number;
  seedPreviewUrl: string;
  candidates: QuizCandidate[];
}

/** Held per band so a verdict row can say which depth the picked track came from. */
interface ChosenCandidate {
  trackId: number;
  band: string;
  rank: number;
  score: number;
}

/**
 * "depth": a track from rank 3, 23 and 60 - does Crate's ranking predict the ear?
 * "label": one track on the seed's own label against one on another, at a similar rank - does a
 * shared label predict the ear? Separate questions, so separate pass marks and separate reports.
 * "retest": a second sitting of the depth quiz on songs the same person already answered, built
 * identically, to see whether the same ear picks the same track again. If it does not, the first
 * answers were partly noise and nothing built on them can be trusted; if it does, they can.
 */
export type QuizMode = "depth" | "label" | "retest" | "boost";
export const parseMode = (raw: unknown): QuizMode => (raw === "label" ? "label" : raw === "retest" ? "retest" : raw === "boost" ? "boost" : "depth");

/**
 * The ONE size the small-artist test uses, fixed before anyone listened (2026-10-20): 0.04 is the most
 * the lift can add, 1.18 points - the same as the related-artist lift. Not tuned: if it fails, a bigger
 * number is not tried on the same ears, because that is how a chance result gets picked.
 */
export const BOOST_TEST_SIZE = 0.04;

/** Runs `fn` with the small-artist switch forced to `size` (or removed), then puts it back exactly. */
function withBonus<T>(size: number | null, fn: () => T): T {
  const had = Object.prototype.hasOwnProperty.call(process.env, "CRATE_SMALL_ARTIST_BONUS");
  const prev = process.env.CRATE_SMALL_ARTIST_BONUS;
  if (size === null) delete process.env.CRATE_SMALL_ARTIST_BONUS;
  else process.env.CRATE_SMALL_ARTIST_BONUS = String(size);
  try { return fn(); }
  finally {
    if (had) process.env.CRATE_SMALL_ARTIST_BONUS = prev as string;
    else delete process.env.CRATE_SMALL_ARTIST_BONUS;
  }
}

const BOOST_PAGE = 16;

/**
 * The pair for the small-artist quiz: what the boost would change on page one of a search.
 *
 * Page one is computed twice for the same seed - switch off, then at BOOST_TEST_SIZE - which is
 * safe to do in one process because findMatches is synchronous and withBonus restores the switch.
 * IN: the best-ranked track that is on the boosted page but was not on the plain one.
 * OUT: the best-ranked track that was on the plain page and fell off. Best-vs-best is the strict
 * comparison, not the flattering one: the newcomer is set against the most deserving loss. Only this
 * first pair is tested when several tracks change. Null when the boost changes nothing on page one.
 */
export function boostPair(seed: AnalyzedTrack): {
  inn: { rank: number; m: ReturnType<typeof findMatches>[number] };
  out: { rank: number; m: ReturnType<typeof findMatches>[number] };
} | null {
  const off = withBonus(null, () => findMatches(seed, "match", QUIZ_PRIORITY, 60));
  const on = withBonus(BOOST_TEST_SIZE, () => findMatches(seed, "match", QUIZ_PRIORITY, 60));
  const offPage = new Set(off.slice(0, BOOST_PAGE).map((m) => m.track.id));
  const onPage = new Set(on.slice(0, BOOST_PAGE).map((m) => m.track.id));
  const i = on.slice(0, BOOST_PAGE).findIndex((m) => !offPage.has(m.track.id));
  const o = off.slice(0, BOOST_PAGE).findIndex((m) => !onPage.has(m.track.id));
  if (i < 0 || o < 0) return null;
  return { inn: { rank: i + 1, m: on[i] }, out: { rank: o + 1, m: off[o] } };
}

const quizzes = new Map<string, ChosenCandidate[]>();
const quizKey = (deviceId: string, seedTrackId: number, mode: QuizMode) => `${deviceId}:${seedTrackId}:${mode}`;

/** How far down the list a same-label track may sit and still count as one Crate would offer. */
const LABEL_RANK_LIMIT = 100;
const LABEL_RANK_DEPTH = 150;

/**
 * The pair for the label quiz, chosen without chance so everyone judges the same two records.
 *
 * SAME: the highest-ranked track on the seed's own label by a DIFFERENT artist (a label earns
 * nothing for finding more of the act already on screen - the same rule the scoring uses).
 * OTHER: the track whose rank is nearest the same-label track's, on a different known label and by
 * a different artist from both. Matching on rank is the point: the same-label track is lifted by
 * 2.35 points, so it ranks high, and comparing it with a random track would only show that high
 * ranks beat low ones. At equal rank, only the label differs.
 *
 * Null when the seed has no label or no same-label peer inside the first LABEL_RANK_LIMIT ranks.
 */
export function labelPair(seed: AnalyzedTrack, ranked: { track: AnalyzedTrack; score: number }[]):
  { same: { index: number }; other: { index: number } } | null {
  if (!seed.label) return null;
  const sl = normalize(seed.label);
  let same = -1;
  for (let i = 0; i < Math.min(LABEL_RANK_LIMIT, ranked.length); i++) {
    const t = ranked[i].track;
    if (t.label && normalize(t.label) === sl && !artistsOverlap(t.artist, seed.artist)) { same = i; break; }
  }
  if (same < 0) return null;
  const sameArtist = ranked[same].track.artist;
  let other = -1, gap = Infinity;
  for (let i = 0; i < ranked.length; i++) {
    if (i === same) continue;
    const t = ranked[i].track;
    if (!t.label || normalize(t.label) === sl) continue;
    if (artistsOverlap(t.artist, seed.artist) || artistsOverlap(t.artist, sameArtist)) continue;
    const g = Math.abs(i - same);
    if (g < gap) { gap = g; other = i; }   // strict: on a tie the better-ranked one wins
  }
  return other < 0 ? null : { same: { index: same }, other: { index: other } };
}

function shuffle<T>(xs: T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The seeds this person can be asked about: their own past searches, in their own words.
 *
 * Only searches that still resolve to a stored track with a clip to play. A bare artist name
 * ("hardfloor") never resolves - in the app that opens the pick-list, so the stored text names no
 * single recording - and is simply absent from the list. Each track appears once however many ways
 * it was searched for.
 *
 * Match depth is NOT checked here. It costs a full ranking per seed, and on the live pool every
 * seed that resolves has far more than enough (measured 2026-10-19: all of them hit the 400 ceiling).
 * buildQuiz checks it for the one seed actually tapped, and refuses there if it is ever untrue.
 */
export function seedsForDevice(deviceId: string, limit = 60): SeedOption[] {
  const rows = store.prepare(`
    SELECT trim(detail) AS q, MAX(created_at) AS last
    FROM usage_events
    WHERE event_type = 'search' AND device_id = ? AND detail IS NOT NULL AND length(trim(detail)) > 0
    GROUP BY lower(trim(detail)) ORDER BY last DESC
  `).all(deviceId) as { q: string; last: string }[];

  const usable = rows.map((r) => r.q).filter((q) => !EXCLUDED_QUERIES.has(q.trim().toLowerCase()));
  return resolveQueries(usable, limit);
}

/** The same list built from a given set of queries - how a hand-picked seed set is resolved. */
export function resolveQueries(queries: string[], limit = 60): SeedOption[] {
  const seen = new Set<number>();
  const out: SeedOption[] = [];
  for (const q of queries) {
    if (out.length >= limit) break;
    const seed = db.findByQuery(q);
    if (!seed || !seed.previewUrl || seen.has(seed.id)) continue;
    seen.add(seed.id);
    out.push({ seedTrackId: seed.id, query: q, artist: seed.artist, title: seed.title, bpm: Math.round(seed.bpm) });
  }
  return out;
}

/**
 * One blind round: the seed to listen to, and three candidates with nothing but an id and a clip.
 * What each candidate actually is - its rank, its score, who made it - is held on the server until
 * the answer is in. Null when the seed is gone or its tail is too thin to offer a contrast.
 */
export function buildQuiz(deviceId: string, seedTrackId: number, mode: QuizMode = "depth"): Quiz | null {
  const seed = db.findByDbId(seedTrackId);
  if (!seed || !seed.previewUrl) return null;

  if (mode === "boost") {
    const pair = boostPair(seed);
    if (!pair) return null;
    const picks: ChosenCandidate[] = [
      { trackId: pair.inn.m.track.id, band: "boost_in", rank: pair.inn.rank, score: pair.inn.m.score },
      { trackId: pair.out.m.track.id, band: "boost_out", rank: pair.out.rank, score: pair.out.m.score },
    ];
    quizzes.set(quizKey(deviceId, seedTrackId, mode), picks);
    return {
      seedTrackId: seed.id,
      seedArtist: seed.artist,
      seedTitle: seed.title,
      seedBpm: Math.round(seed.bpm),
      seedPreviewUrl: seed.previewUrl,
      candidates: shuffle(
        picks.map((c) => ({ candidateId: c.trackId, previewUrl: (db.findByDbId(c.trackId) as AnalyzedTrack).previewUrl ?? "" })),
      ).filter((c) => c.previewUrl),
    };
  }

  if (mode === "label") {
    const ranked = findMatches(seed, "match", QUIZ_PRIORITY, LABEL_RANK_DEPTH);
    const pair = labelPair(seed, ranked);
    if (!pair) return null;
    const picks: ChosenCandidate[] = [
      { trackId: ranked[pair.same.index].track.id, band: "label_same", rank: pair.same.index + 1, score: ranked[pair.same.index].score },
      { trackId: ranked[pair.other.index].track.id, band: "label_other", rank: pair.other.index + 1, score: ranked[pair.other.index].score },
    ];
    quizzes.set(quizKey(deviceId, seedTrackId, mode), picks);
    return {
      seedTrackId: seed.id,
      seedArtist: seed.artist,
      seedTitle: seed.title,
      seedBpm: Math.round(seed.bpm),
      seedPreviewUrl: seed.previewUrl,
      candidates: shuffle(
        picks.map((c) => ({ candidateId: c.trackId, previewUrl: (db.findByDbId(c.trackId) as AnalyzedTrack).previewUrl ?? "" })),
      ).filter((c) => c.previewUrl),
    };
  }

  const ranked = findMatches(seed, "match", QUIZ_PRIORITY, RANK_DEPTH);
  if (ranked.length < MIN_RANKED) return null;

  const chosen: ChosenCandidate[] = [];
  for (const { band, at, from, to } of BANDS) {
    // Ranks are 1-based, as a person reads them off a page, so rank N is index N-1. A short list
    // falls back to the deepest rank the band still has rather than dropping the band entirely.
    const last = Math.min(to, ranked.length);
    if (last < from) continue;
    const rank = Math.min(at, last);
    const m = ranked[rank - 1];
    chosen.push({ trackId: m.track.id, band, rank, score: m.score });
  }
  if (chosen.length < 2) return null;

  quizzes.set(quizKey(deviceId, seedTrackId, mode), chosen);

  return {
    seedTrackId: seed.id,
    seedArtist: seed.artist,
    seedTitle: seed.title,
    seedBpm: Math.round(seed.bpm),
    seedPreviewUrl: seed.previewUrl,
    candidates: shuffle(
      chosen.map((c) => {
        const t = db.findByDbId(c.trackId) as AnalyzedTrack;
        return { candidateId: c.trackId, previewUrl: t.previewUrl ?? "" };
      }),
    ).filter((c) => c.previewUrl),
  };
}

export interface RevealRow {
  candidateId: number;
  artist: string;
  title: string;
  label: string | null;
  bpm: number;
  band: string;
  rank: number;
  score: number;
  picked: boolean;
}

export type SaveResult = { status: "ok"; reveal: RevealRow[] } | { status: "no_quiz" };

/**
 * Stores one answer and only then says what the three tracks were.
 *
 * `playedMs` is keyed by candidate id and is how long each clip was actually played - a two-second
 * answer is not an answer, and without this there is no way to throw out the noise later. It is
 * recorded, never enforced: deciding what counts as listened is a judgement for the analysis, made
 * once, on all the data, rather than silently here on each row.
 */
export function saveVerdict(
  deviceId: string,
  seedTrackId: number,
  pickedTrackId: number | null,
  seedPlayedMs: number,
  playedMs: Record<string, number>,
  mode: QuizMode = "depth",
): SaveResult {
  const chosen = quizzes.get(quizKey(deviceId, seedTrackId, mode));
  if (!chosen) return { status: "no_quiz" };
  // A pick has to be one of the three actually offered, or the row would claim something that was
  // never on screen.
  const picked = pickedTrackId !== null && chosen.some((c) => c.trackId === pickedTrackId) ? pickedTrackId : null;

  const candidates = chosen.map((c) => ({
    trackId: c.trackId,
    band: c.band,
    rank: c.rank,
    score: c.score,
    playedMs: Math.max(0, Math.round(Number(playedMs?.[String(c.trackId)]) || 0)),
  }));

  store.prepare(`
    INSERT INTO taste_verdicts
      (device_id, seed_track_id, seed_played_ms, candidates, picked_track_id, picked_none, priority, filters, created_at, mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    deviceId,
    seedTrackId,
    Math.max(0, Math.round(seedPlayedMs) || 0),
    JSON.stringify(candidates),
    picked,
    picked === null ? 1 : 0,
    QUIZ_PRIORITY,
    JSON.stringify(QUIZ_FILTERS),
    new Date().toISOString(),
    mode,
  );

  quizzes.delete(quizKey(deviceId, seedTrackId, mode));

  return {
    status: "ok",
    reveal: chosen.map((c) => {
      const t = db.findByDbId(c.trackId);
      return {
        candidateId: c.trackId,
        artist: t?.artist ?? "unknown",
        title: t?.title ?? "unknown",
        label: t?.label ?? null,
        bpm: t ? Math.round(t.bpm) : 0,
        band: c.band,
        rank: c.rank,
        score: c.score,
        picked: c.trackId === picked,
      };
    }),
  };
}

/**
 * The seeds this person has not answered yet, in the shared order.
 *
 * Every answer is stored the moment it is confirmed, so somebody can stop whenever they like and
 * what they already gave is kept. This is the other half of that: coming back later carries on
 * where they stopped instead of asking the same seeds again, which would put two answers about
 * one track from one person into the data.
 */
/** How many songs the FIRST stretch of a second sitting asks about: enough to tell 8 of 12 from chance. The rest follow. */
export const RETEST_SEEDS = 12;

/**
 * The songs for this person's second sitting: ones they already answered in the depth quiz and
 * actually picked a track for ("none of them" says nothing to compare), spread across the first
 * sitting by taking every other one, then shown in REVERSE order so memory of the order cannot help.
 * Songs already re-answered are left out, so stopping and coming back carries on.
 */
export function retestSeeds(deviceId: string): SeedOption[] {
  const rows = store.prepare(`
    SELECT id, seed_track_id AS seed, candidates FROM taste_verdicts
    WHERE device_id = ? AND COALESCE(mode, 'depth') = 'depth' AND picked_none = 0
    ORDER BY id ASC
  `).all(deviceId) as { id: number; seed: number; candidates: string }[];
  // Only rounds built at the fixed ranks (3 / 23 / 60). The very first build drew ranks at random,
  // so those three songs cannot be offered again and there would be nothing to compare.
  const reproducible = (json: string) => {
    try { return JSON.stringify((JSON.parse(json) as { rank: number }[]).map((c) => c.rank).sort((a, b) => a - b)) === "[3,23,60]"; } catch { return false; }
  };
  const firstRowOf = new Map<number, number>();
  for (const r of rows) if (reproducible(r.candidates) && !firstRowOf.has(r.seed)) firstRowOf.set(r.seed, r.id);
  const ordered = [...firstRowOf.entries()].sort((a, b) => a[1] - b[1]).map(([seed]) => seed);
  const done = new Set(
    (store.prepare("SELECT DISTINCT seed_track_id AS id FROM taste_verdicts WHERE device_id = ? AND mode = 'retest'").all(deviceId) as { id: number }[]).map((r) => r.id),
  );
  const spread = ordered.filter((_, i) => i % 2 === 0).slice(0, RETEST_SEEDS);
  // After those, every other reproducible song, also newest-first. Together they make one careful
  // sitting over the whole first sitting, so the careful answers can be analysed in their own right.
  const inSpread = new Set(spread);
  const rest = ordered.filter((id) => !inSpread.has(id));
  const out: SeedOption[] = [];
  for (const id of [...spread.reverse(), ...rest.reverse()]) {
    if (done.has(id)) continue;
    const t = db.findByDbId(id);
    if (t && t.previewUrl) out.push({ seedTrackId: t.id, query: `${t.artist} - ${t.title}`, artist: t.artist, title: t.title, bpm: Math.round(t.bpm) });
  }
  return out;
}

export function remainingSeeds(deviceId: string, mode: QuizMode = "depth"): SeedOption[] {
  if (mode === "retest") return retestSeeds(deviceId);
  const done = new Set(
    (store.prepare("SELECT DISTINCT seed_track_id AS id FROM taste_verdicts WHERE device_id = ? AND COALESCE(mode, 'depth') = ?").all(deviceId, mode) as { id: number }[])
      .map((r) => r.id),
  );
  return sharedSeeds().filter((s) => !done.has(s.seedTrackId));
}

/** How many answers this person has given - shown on the page so they know where they are. */
export function verdictCount(deviceId: string, mode: QuizMode = "depth"): number {
  return (store.prepare("SELECT COUNT(*) AS n FROM taste_verdicts WHERE device_id = ? AND COALESCE(mode, 'depth') = ?").get(deviceId, mode) as { n: number }).n;
}

export interface StoredVerdict {
  id: number;
  deviceId: string;
  who: string;
  seedTrackId: number;
  seedPlayedMs: number;
  candidates: { trackId: number; band: string; rank: number; score: number; playedMs: number }[];
  pickedTrackId: number | null;
  pickedNone: boolean;
  priority: string;
  mode: QuizMode;
  createdAt: string;
}

/** Every stored answer, newest last, with the tester's name joined on. Read-only. */
export function allVerdicts(): StoredVerdict[] {
  const rows = store.prepare(`
    SELECT v.*, COALESCE(d.name, '(unknown device)') AS who
    FROM taste_verdicts v LEFT JOIN devices d ON d.device_id = v.device_id
    ORDER BY v.id ASC
  `).all() as any[];
  return rows.map((r) => ({
    id: r.id,
    deviceId: r.device_id,
    who: r.who,
    seedTrackId: r.seed_track_id,
    seedPlayedMs: r.seed_played_ms,
    candidates: JSON.parse(r.candidates),
    pickedTrackId: r.picked_track_id,
    pickedNone: r.picked_none === 1,
    priority: r.priority,
    mode: parseMode(r.mode),
    createdAt: r.created_at,
  }));
}
