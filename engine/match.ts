// Ranks stored tracks against a seed. Only dimensions measured on BOTH tracks are compared;
// a missing value is left out of the score, never filled in.
import * as db from "./db";
import { sourceReliability } from "./adapters";
import { normalize, normalizeTitle } from "./normalize";
import type { AnalyzedTrack } from "./types";

const BPM_WINDOW = 8;           // ±8 BPM (incl. half/double time) is mixable with pitch adjustment
const MAX_PER_ARTIST = 3;

// Minimum match score (0-10) a candidate needs to be shown. The user can loosen this via the
// "Show looser matches" toggle to surface weaker matches that are normally hidden.
export const STRICT_MIN_SCORE = 8.6;
export const LOOSE_MIN_SCORE = 7.5;

const WEIGHTS = { bpm: 0.4, key: 0.3, energy: 0.2, danceability: 0.1 };
const TOTAL_WEIGHT = WEIGHTS.bpm + WEIGHTS.key + WEIGHTS.energy + WEIGHTS.danceability;

/** Camelot wheel code, e.g. pitch 11 + major -> "1B". Null when the key wasn't measured. */
export function toCamelot(pitch: number | null, mode: number | null): string | null {
  if (pitch === null || mode === null) return null;
  const majorRoot = mode === 1 ? pitch : (pitch + 3) % 12; // minor keys share a number with their relative major
  const num = ((majorRoot * 7 + 7) % 12) + 1;
  return `${num}${mode === 1 ? "B" : "A"}`;
}

function camelotCompatibility(a: string, b: string): number {
  const na = parseInt(a, 10), nb = parseInt(b, 10);
  const la = a.slice(-1), lb = b.slice(-1);
  const step = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12);
  if (step === 0 && la === lb) return 1.0;   // same key
  if (step === 0) return 0.8;                // relative major/minor
  if (step === 1 && la === lb) return 0.8;   // neighbour on the wheel
  if (step === 2 && la === lb) return 0.5;   // energy boost/drop
  if (step === 1) return 0.5;                // diagonal
  return 0.1;                                // clash
}

function bpmDistance(a: number, b: number): number {
  return Math.min(Math.abs(a - b), Math.abs(a * 2 - b), Math.abs(a - b * 2));
}

export interface ScoredMatch {
  track: AnalyzedTrack;
  score: number;             // 0-10: sonic closeness over the dimensions both tracks have
  confidence: number;        // 0-10: how much measured data backs that score
  bpmDelta: number;
  compared: string[];        // which dimensions contributed
}

/** 0-10 confidence: share of the comparison that was measured, times the least reliable source. */
function confidenceScore(comparedWeight: number, sources: string[]): number {
  const reliability = Math.min(...sources.map(sourceReliability));
  return Math.round((comparedWeight / TOTAL_WEIGHT) * reliability * 100) / 10;
}

/** How well-measured a single track is (used for the searched track itself). */
export function trackConfidence(t: AnalyzedTrack): number {
  let weight = WEIGHTS.bpm;
  if (t.pitch !== null && t.mode !== null) weight += WEIGHTS.key;
  if (t.energy !== null) weight += WEIGHTS.energy;
  if (t.danceability !== null) weight += WEIGHTS.danceability;
  return confidenceScore(weight, [t.source]);
}

export function describeSource(source: string): string {
  switch (source) {
    case "reccobeats": return "ReccoBeats catalog";
    case "reccobeats-audio": return "30s preview analysis";
    case "deezer-bpm": return "Deezer BPM only";
    default: return source;
  }
}

export function scoreCandidate(seed: AnalyzedTrack, cand: AnalyzedTrack): ScoredMatch | null {
  const bpmDelta = bpmDistance(seed.bpm, cand.bpm);
  if (bpmDelta > BPM_WINDOW) return null;

  const parts: { weight: number; similarity: number; name: string }[] = [
    { name: "bpm", weight: WEIGHTS.bpm, similarity: 1 - bpmDelta / BPM_WINDOW },
  ];

  const seedKey = toCamelot(seed.pitch, seed.mode);
  const candKey = toCamelot(cand.pitch, cand.mode);
  if (seedKey && candKey) parts.push({ name: "key", weight: WEIGHTS.key, similarity: camelotCompatibility(seedKey, candKey) });
  if (seed.energy !== null && cand.energy !== null)
    parts.push({ name: "energy", weight: WEIGHTS.energy, similarity: 1 - Math.abs(seed.energy - cand.energy) });
  if (seed.danceability !== null && cand.danceability !== null)
    parts.push({ name: "danceability", weight: WEIGHTS.danceability, similarity: 1 - Math.abs(seed.danceability - cand.danceability) });

  const totalWeight = parts.reduce((s, p) => s + p.weight, 0);
  const similarity = parts.reduce((s, p) => s + p.weight * p.similarity, 0) / totalWeight;
  return {
    track: cand,
    score: Math.round(similarity * 100) / 10,
    confidence: confidenceScore(totalWeight, [seed.source, cand.source]),
    bpmDelta,
    compared: parts.map((p) => p.name),
  };
}

export function findMatches(seed: AnalyzedTrack, sort: string, minScore: number = STRICT_MIN_SCORE, limit = 16): ScoredMatch[] {
  const seedArtist = normalize(seed.artist);
  const seedTitle = normalizeTitle(seed.title);

  const scored = db.findByBpmWindow(seed.bpm, BPM_WINDOW)
    .filter((t) => t.id !== seed.id && !(normalize(t.artist) === seedArtist && normalizeTitle(t.title) === seedTitle))
    .map((t) => scoreCandidate(seed, t))
    .filter((m): m is ScoredMatch => m !== null && m.score >= minScore)
    .sort((a, b) => b.score - a.score || a.bpmDelta - b.bpmDelta);

  // Keep the list varied: at most a few tracks per artist
  const perArtist = new Map<string, number>();
  const picked: ScoredMatch[] = [];
  for (const m of scored) {
    const a = normalize(m.track.artist);
    const n = perArtist.get(a) ?? 0;
    if (n >= MAX_PER_ARTIST) continue;
    perArtist.set(a, n + 1);
    picked.push(m);
    if (picked.length >= limit) break;
  }

  if (sort === "bpm-asc") picked.sort((a, b) => a.track.bpm - b.track.bpm);
  else if (sort === "bpm-desc") picked.sort((a, b) => b.track.bpm - a.track.bpm);
  return picked;
}
