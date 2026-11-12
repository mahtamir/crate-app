// The listening lab (admin only): for a song in the library, two lists side by side - today's list and the same search with
// CRATE_SOUND_CAP_BY_SOUND on - put left and right AT RANDOM so you cannot tell which is which. You listen, mark each
// track "would play" or "no", and pick the better list. Only after you pick does it say which was which.
//
// What it never does: call Deezer or ReccoBeats, grow the library, log a search, or touch any track. It reads the library,
// runs findMatches twice, and writes only its own three tables (lab_rounds, lab_marks, lab_picks), created on first use.
import { DatabaseSync } from "node:sqlite";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import * as db from "./db";
import { findMatches, toCamelot } from "./match";
import type { AnalyzedTrack } from "./types";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
/** One page of the app. */
export const LAB_PAGE = 16;
/** Same depth the app ranks to, so a list is built exactly as a search builds it. */
const RANKED_CEILING = 400;

export const DEFAULT_SEEDS = [
  "John Tejada - Feel It", "Ignez - A Love Dream", "Fred again.. - I Luv U", "100hz - The Field", "Ignez - Euphoria", "Front 242 - Matrix MegaHertz",
];

/** What the two lists compare. "cap": today's list against the same search with CRATE_SOUND_CAP_BY_SOUND on.
 *  "sound": today's list (ordered by sound fingerprints, as live is) against the same search with the sound order OFF
 *  (the old score order, which is also what a search with no fingerprints gets). */
export type Mode = "cap" | "sound";
const MODES: Mode[] = ["cap", "sound"];
/** "A" is today's list, "B" is the other one (see Mode). Never sent to the browser before a pick. */
type Variant = "A" | "B";
export type Verdict = "yes" | "no";
export type Pick = "left" | "right" | "same";

let handle: DatabaseSync | null = null;
function lab(): DatabaseSync {
  if (handle) return handle;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const h = new DatabaseSync(DB_PATH);
  h.exec(`
    CREATE TABLE IF NOT EXISTS lab_rounds (
      id           TEXT PRIMARY KEY,
      seed_id      INTEGER NOT NULL,
      seed_label   TEXT NOT NULL,
      left_variant TEXT NOT NULL CHECK (left_variant IN ('A', 'B')),
      list_a       TEXT NOT NULL,
      list_b       TEXT NOT NULL,
      created_at   TEXT NOT NULL,
      mode         TEXT NOT NULL DEFAULT 'cap'
    );
    CREATE TABLE IF NOT EXISTS lab_marks (
      round_id   TEXT NOT NULL,
      track_id   INTEGER NOT NULL,
      verdict    TEXT NOT NULL CHECK (verdict IN ('yes', 'no')),
      created_at TEXT NOT NULL,
      PRIMARY KEY (round_id, track_id)
    );
    CREATE TABLE IF NOT EXISTS lab_picks (
      round_id   TEXT PRIMARY KEY,
      pick       TEXT NOT NULL CHECK (pick IN ('left', 'right', 'same')),
      created_at TEXT NOT NULL
    );
  `);
  // A lab_rounds table made before the "sound" comparison existed has no mode column: add it (rounds already there were all "cap").
  const cols = h.prepare("PRAGMA table_info(lab_rounds)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "mode")) h.exec("ALTER TABLE lab_rounds ADD COLUMN mode TEXT NOT NULL DEFAULT 'cap'");
  handle = h;
  return h;
}

export interface LabCard {
  id: number;
  artist: string;
  title: string;
  bpm: number;
  key: string | null;
  coverUrl: string | null;
  /** The app's own audio proxy, which re-signs an expired preview link when the clip is played. */
  audioUrl: string | null;
  /** The same track is in the other list too, so judging it once judges it in both. */
  alsoInOther: boolean;
}

export interface LabSeed {
  id: number;
  artist: string;
  title: string;
  bpm: number;
  key: string | null;
  coverUrl: string | null;
  audioUrl: string | null;
}

export interface LabRound {
  id: string;
  mode: Mode;
  seed: LabSeed;
  left: LabCard[];
  right: LabCard[];
  /** How many tracks are in only one of the two lists (0 means the switch changes nothing for this song). */
  different: number;
  /** The seed has no fingerprint, so the sound order cannot act and both lists are today's. */
  noFingerprint: boolean;
}

export type RoundResult = { ok: true; round: LabRound } | { ok: false; error: string };

const audioUrlOf = (previewUrl: string | null) => (previewUrl ? `/api/audio-proxy?url=${encodeURIComponent(previewUrl)}` : null);

/** One page of a search, built the way the app builds it, with the switches forced. A (today) is always: sound order on,
 *  cap-by-sound off. B is, for mode "cap": cap-by-sound on; for mode "sound": the sound order off. The two environment
 *  variables are put back exactly as they were; findMatches is synchronous, so nothing else can run in between. */
function listFor(seed: AnalyzedTrack, variant: Variant, n: number, mode: Mode): AnalyzedTrack[] {
  const before = { rerank: process.env.CRATE_SOUND_RERANK, cap: process.env.CRATE_SOUND_CAP_BY_SOUND };
  if (variant === "B" && mode === "sound") { delete process.env.CRATE_SOUND_RERANK; delete process.env.CRATE_SOUND_CAP_BY_SOUND; }
  else {
    process.env.CRATE_SOUND_RERANK = "1";
    if (variant === "B") process.env.CRATE_SOUND_CAP_BY_SOUND = "1"; else delete process.env.CRATE_SOUND_CAP_BY_SOUND;
  }
  try {
    return findMatches(seed, "match", "balanced", RANKED_CEILING, []).slice(0, n).map((m) => m.track);
  } finally {
    if (before.rerank === undefined) delete process.env.CRATE_SOUND_RERANK; else process.env.CRATE_SOUND_RERANK = before.rerank;
    if (before.cap === undefined) delete process.env.CRATE_SOUND_CAP_BY_SOUND; else process.env.CRATE_SOUND_CAP_BY_SOUND = before.cap;
  }
}

/** A random library song that has a fingerprint, so the two lists have a chance of differing. */
export function randomSeedId(): number | null {
  for (let i = 0; i < 40; i++) {
    const t = db.samplePlayableInBand(0, 400, 1)[0];
    if (t && db.soundVectors([t.id]).has(t.id)) return t.id;
  }
  return null;
}

export function generateRound(input: { query?: string; seedId?: number; mode?: Mode }, n = LAB_PAGE): RoundResult {
  const mode: Mode = input.mode === undefined ? "cap" : input.mode;
  if (!MODES.includes(mode)) return { ok: false, error: "Unknown comparison." };
  const seed = input.seedId !== undefined
    ? db.findByDbId(input.seedId)
    : (input.query ?? "").trim() ? db.findByQuery((input.query as string).trim()) : null;
  if (!seed) return { ok: false, error: "That song is not in the library. Search it once in the app first, then try again." };

  const noFingerprint = !db.soundVectors([seed.id]).has(seed.id);
  const a = listFor(seed, "A", n, mode), b = listFor(seed, "B", n, mode);
  const left: Variant = crypto.randomInt(0, 2) === 0 ? "A" : "B";
  const id = crypto.randomUUID();
  lab().prepare("INSERT INTO lab_rounds (id, seed_id, seed_label, left_variant, list_a, list_b, created_at, mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, seed.id, `${seed.artist} - ${seed.title}`, left, JSON.stringify(a.map((t) => t.id)), JSON.stringify(b.map((t) => t.id)), new Date().toISOString(), mode);

  const inA = new Set(a.map((t) => t.id)), inB = new Set(b.map((t) => t.id));
  const card = (t: AnalyzedTrack, other: Set<number>): LabCard => ({
    id: t.id, artist: t.artist, title: t.title, bpm: t.bpm, key: toCamelot(t.pitch, t.mode), coverUrl: t.coverUrl, audioUrl: audioUrlOf(t.previewUrl), alsoInOther: other.has(t.id),
  });
  const leftList = left === "A" ? a : b, rightList = left === "A" ? b : a;
  const leftOther = left === "A" ? inB : inA, rightOther = left === "A" ? inA : inB;
  return {
    ok: true,
    round: {
      id,
      mode,
      seed: { id: seed.id, artist: seed.artist, title: seed.title, bpm: seed.bpm, key: toCamelot(seed.pitch, seed.mode), coverUrl: seed.coverUrl, audioUrl: audioUrlOf(seed.previewUrl) },
      left: leftList.map((t) => card(t, leftOther)),
      right: rightList.map((t) => card(t, rightOther)),
      different: a.filter((t) => !inB.has(t.id)).length + b.filter((t) => !inA.has(t.id)).length,
      noFingerprint,
    },
  };
}

interface RoundRow { seedId: number; seedLabel: string; leftVariant: Variant; listA: number[]; listB: number[]; createdAt: string; mode: Mode }
function roundRow(id: string): RoundRow | null {
  const r = lab().prepare("SELECT seed_id, seed_label, left_variant, list_a, list_b, created_at, mode FROM lab_rounds WHERE id = ?").get(id) as any;
  if (!r) return null;
  return { seedId: r.seed_id, seedLabel: r.seed_label, leftVariant: r.left_variant, listA: JSON.parse(r.list_a), listB: JSON.parse(r.list_b), createdAt: r.created_at, mode: r.mode === "sound" ? "sound" : "cap" };
}

/** A track's verdict for this round (one per track, whichever list it appeared in). null clears it. */
export function setMark(roundId: string, trackId: number, verdict: Verdict | null): { ok: boolean; error?: string } {
  const r = roundRow(roundId);
  if (!r) return { ok: false, error: "Unknown round." };
  if (!Number.isInteger(trackId) || (!r.listA.includes(trackId) && !r.listB.includes(trackId))) return { ok: false, error: "That track is not in this round." };
  if (verdict === null) { lab().prepare("DELETE FROM lab_marks WHERE round_id = ? AND track_id = ?").run(roundId, trackId); return { ok: true }; }
  if (verdict !== "yes" && verdict !== "no") return { ok: false, error: "Verdict must be yes or no." };
  lab().prepare("INSERT OR REPLACE INTO lab_marks (round_id, track_id, verdict, created_at) VALUES (?, ?, ?, ?)").run(roundId, trackId, verdict, new Date().toISOString());
  return { ok: true };
}

export interface SideTally { only: number; yes: number; no: number }
export interface RoundSummary {
  id: string;
  mode: Mode;
  seed: string;
  createdAt: string;
  /** Which list the listener preferred, once picked. */
  pick: "today" | "switch" | "same" | null;
  /** Tracks in only that list: how many, and how many were marked would-play / no. Shared tracks do not count. */
  today: SideTally;
  switch: SideTally;
  /** Which side of the screen each list was on (revealed only after a pick). */
  todayWas: "left" | "right";
}

function summarize(id: string, r: RoundRow): RoundSummary {
  const A = new Set(r.listA), B = new Set(r.listB);
  const marks = new Map<number, Verdict>();
  for (const m of lab().prepare("SELECT track_id, verdict FROM lab_marks WHERE round_id = ?").all(id) as { track_id: number; verdict: Verdict }[]) marks.set(m.track_id, m.verdict);
  const tally = (ids: number[], other: Set<number>): SideTally => {
    const only = ids.filter((t) => !other.has(t));
    return { only: only.length, yes: only.filter((t) => marks.get(t) === "yes").length, no: only.filter((t) => marks.get(t) === "no").length };
  };
  const p = lab().prepare("SELECT pick FROM lab_picks WHERE round_id = ?").get(id) as { pick: Pick } | undefined;
  const todayWas: "left" | "right" = r.leftVariant === "A" ? "left" : "right";
  const pick = !p ? null : p.pick === "same" ? "same" : p.pick === todayWas ? "today" : "switch";
  return { id, mode: r.mode, seed: r.seedLabel, createdAt: r.createdAt, pick, today: tally(r.listA, B), switch: tally(r.listB, A), todayWas };
}

/** Record which list was better and reveal which was which. Can be changed by picking again. */
export function setPick(roundId: string, pick: Pick): { ok: boolean; error?: string; reveal?: RoundSummary } {
  const r = roundRow(roundId);
  if (!r) return { ok: false, error: "Unknown round." };
  if (pick !== "left" && pick !== "right" && pick !== "same") return { ok: false, error: "Pick must be left, right or same." };
  lab().prepare("INSERT OR REPLACE INTO lab_picks (round_id, pick, created_at) VALUES (?, ?, ?)").run(roundId, pick, new Date().toISOString());
  return { ok: true, reveal: summarize(roundId, r) };
}

export interface LabResults {
  /** Which comparison these totals are for. The two never mix: a verdict on "cap" says nothing about "sound". */
  mode: Mode;
  totals: {
    rounds: number;
    picked: number;
    todayBetter: number;
    switchBetter: number;
    same: number;
    onlyToday: { tracks: number; yes: number; no: number };
    onlySwitch: { tracks: number; yes: number; no: number };
  };
  rounds: RoundSummary[];
}

/** Everything judged so far. Only rounds that were picked count toward the win counts; every marked track counts toward the rates. */
export function labResults(limit = 100, mode: Mode = "cap"): LabResults {
  const ids = lab().prepare("SELECT id FROM lab_rounds WHERE mode = ? ORDER BY created_at DESC").all(mode) as { id: string }[];
  const rounds: RoundSummary[] = [];
  for (const { id } of ids) { const r = roundRow(id); if (r) rounds.push(summarize(id, r)); }
  const t = { rounds: rounds.length, picked: 0, todayBetter: 0, switchBetter: 0, same: 0, onlyToday: { tracks: 0, yes: 0, no: 0 }, onlySwitch: { tracks: 0, yes: 0, no: 0 } };
  for (const s of rounds) {
    if (s.pick) { t.picked++; if (s.pick === "today") t.todayBetter++; else if (s.pick === "switch") t.switchBetter++; else t.same++; }
    t.onlyToday.tracks += s.today.only; t.onlyToday.yes += s.today.yes; t.onlyToday.no += s.today.no;
    t.onlySwitch.tracks += s.switch.only; t.onlySwitch.yes += s.switch.yes; t.onlySwitch.no += s.switch.no;
  }
  return { mode, totals: t, rounds: rounds.slice(0, limit) };
}

/** What a round already has marked, so reopening it shows the same ticks. */
export function roundMarks(roundId: string): Record<number, Verdict> {
  const out: Record<number, Verdict> = {};
  for (const m of lab().prepare("SELECT track_id, verdict FROM lab_marks WHERE round_id = ?").all(roundId) as { track_id: number; verdict: Verdict }[]) out[m.track_id] = m.verdict;
  return out;
}

/** For tests only: which variant is on the left. Never reachable from a route. */
export function leftVariantForTest(roundId: string): Variant | null {
  return roundRow(roundId)?.leftVariant ?? null;
}
