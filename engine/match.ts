// Ranks stored tracks against a seed. Only dimensions measured on BOTH tracks are compared;
// a missing value is left out of the score, never filled in.
import * as db from "./db";
import { sourceReliability } from "./adapters";
import { artistsOverlap, normalize, normalizeTitle, sameRecording } from "./normalize";
import { SOUND_HEAD, cosine, decodeSound, soundCapBySoundOn, soundMinCoverage, soundRerankOn, soundScore } from "./sound";
import type { AnalyzedTrack } from "./types";

const MAX_PER_ARTIST = 3;

export type MatchPriority = "balanced" | "bpm" | "energy" | "vibe" | "danceability";

// Same measured dimensions every time - only how much each one counts toward the score changes.
// instrumentalness is what keeps an instrumental seed from surfacing vocal-heavy matches (and vice
// versa): without it, a track can be BPM/key/energy-perfect and still feel completely wrong because
// one has a vocal on top and the other doesn't - that mismatch is exactly what "vibe" means here.
// valence (0 = dark/moody, 1 = bright/euphoric) is what keeps a brooding seed from surfacing a hype,
// upbeat match purely because the tempo and key line up - two tracks can be BPM/key-identical and
// still be a dark-wave record next to a peak-time techno one without it.
const WEIGHT_PRESETS: Record<MatchPriority, { bpm: number; key: number; energy: number; danceability: number; instrumentalness: number; valence: number }> = {
  balanced: { bpm: 0.3, key: 0.2, energy: 0.15, danceability: 0.1, instrumentalness: 0.1, valence: 0.15 },
  bpm: { bpm: 0.55, key: 0.1, energy: 0.1, danceability: 0.05, instrumentalness: 0.1, valence: 0.1 },
  energy: { bpm: 0.15, key: 0.1, energy: 0.35, danceability: 0.1, instrumentalness: 0.1, valence: 0.2 },
  vibe: { bpm: 0.1, key: 0.1, energy: 0.15, danceability: 0.15, instrumentalness: 0.2, valence: 0.3 },
  danceability: { bpm: 0.1, key: 0.1, energy: 0.1, danceability: 0.4, instrumentalness: 0.1, valence: 0.2 },
};

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Traditional key name, e.g. pitch 9 + major -> "A Major". Null when the key wasn't measured. */
export function toKeyName(pitch: number | null, mode: number | null): string | null {
  if (pitch === null || mode === null || pitch < 0 || pitch > 11) return null;
  return `${NOTE_NAMES[pitch]} ${mode === 1 ? "Major" : "Minor"}`;
}

/** Camelot wheel code, e.g. pitch 11 + major -> "1B". Null when the key wasn't measured. */
export function toCamelot(pitch: number | null, mode: number | null): string | null {
  if (pitch === null || mode === null) return null;
  const majorRoot = mode === 1 ? pitch : (pitch + 3) % 12; // minor keys share a number with their relative major
  const num = ((majorRoot * 7 + 7) % 12) + 1;
  return `${num}${mode === 1 ? "B" : "A"}`;
}

export function camelotCompatibility(a: string, b: string): number {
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

/** How a candidate's tempo relates to the seed's: the same tempo, or half/double time. */
export type TempoRelation = "same" | "half" | "double";

/**
 * Mixability is a percentage, not a fixed number of beats: a pitch fader moves by a share of the
 * tempo, so ±8 BPM is generous at 90 and far too tight at 175. A flat window made fast tracks almost
 * impossible to match - a 192 BPM record sat 7.9 off a 199.9 BPM seed and scored near nothing on
 * tempo, while a 100 BPM track scored full marks for being exactly half.
 */
const TEMPO_TOLERANCE = 0.065;   // ±6.5%, about what a pitch fader gives you
const MIN_TEMPO_WINDOW = 4;      // keeps very slow tracks from having a useless window

export function tempoWindow(bpm: number): number {
  return Math.max(MIN_TEMPO_WINDOW, bpm * TEMPO_TOLERANCE);
}

/**
 * Distance to the nearest usable tempo, and how it got there. Half and double time are real DJ
 * techniques, so they stay in the results - but they were being measured as a distance of zero,
 * which made them score better than tracks you can actually beatmatch. A 199.9 BPM seed returned ten
 * tracks at 100 BPM before the one real match at 192. Hence the penalty and the label.
 */
function tempoMatch(seedBpm: number, candBpm: number): { delta: number; relation: TempoRelation } {
  const direct = Math.abs(seedBpm - candBpm);
  const halved = Math.abs(seedBpm - candBpm * 2);   // candidate runs at half the seed's tempo
  const doubled = Math.abs(seedBpm * 2 - candBpm);  // candidate runs at double
  const best = Math.min(direct, halved, doubled);
  if (best === direct) return { delta: direct, relation: "same" };
  return best === halved ? { delta: halved, relation: "half" } : { delta: doubled, relation: "double" };
}

/**
 * What stands in for the key when the seed has none.
 *
 * A seed analysed from a 30s preview has no key, and the key was the dimension that best told a good
 * match from a bad one: the other four (energy, danceability, instrumentalness, valence) score almost
 * every mellow track at a given tempo 0.85 or higher, so without it a jazz ballad and a downtempo
 * electronic track looked equally close. Acousticness and loudness are stored for every track and
 * were never used - and they are exactly what separates those two.
 *
 * They take over the key's share of the weight rather than adding to it, so a keyless seed is scored
 * out of the same total as any other, and a seed WITH a key is scored exactly as before.
 */
const STAND_IN_SPLIT = { acousticness: 0.6, loudness: 0.4 };
/** Decibels apart at which two tracks count as having nothing in common on loudness. */
const LOUDNESS_RANGE_DB = 10;

// A half-time match asks more of the DJ than a straight beatmatch, so it scores below one.
const OFF_TEMPO_PENALTY = 0.55;

/**
 * Where the score's 0-10 actually lives.
 *
 * Measured on the live pool: the best match for a seed averages 0.90 similarity and the three
 * hundredth still averages 0.79, because every dimension scores high for almost any pair - the
 * tempo gate has already thrown out everything that cannot be mixed, so what reaches scoring is
 * similar by construction. Printed straight as similarity x 10 that is a card reading 9.0 above
 * one reading 7.9, and across the sixteen a tester can see, half a point in total. The number
 * cannot say which to try first, which is the only thing it is there for.
 *
 * So the real working range is stretched over the full 0-10 instead. At or below FLOOR is a 0, at
 * or above CEIL is a 10, and everything between spreads out in proportion. This is a monotonic
 * mapping: the list order cannot change, only how far apart the numbers look.
 *
 * 0.65 / 0.99 is what `npm run calibrate` printed on the live pool across 42 seeds: the weakest
 * typical tail (5th percentile of the 300th match) is 0.68 and the best top matches reach 0.98.
 * An earlier 0.45 / 0.95, set from the dev copy, clipped - seven matches read 10.0.
 *
 * FLOOR sits under the medians on purpose. Set to the median tail similarity, a single seed
 * whose deeper matches fall further than most had everything past rank eighty reading 0.0 - and a
 * zero on a track that "dig deeper" will happily serve is a worse lie than the inflated number it
 * replaced. Low enough that the weakest match still reads as a small number, not as nothing.
 */
export const SCORE_FLOOR = 0.65;
export const SCORE_CEIL = 0.99;

function spreadScore(similarity: number): number {
  const t = (similarity - SCORE_FLOOR) / (SCORE_CEIL - SCORE_FLOOR);
  return Math.round(Math.min(1, Math.max(0, t)) * 100) / 10;
}

export interface ScoredMatch {
  track: AnalyzedTrack;
  /** Each dimension's 0-1 similarity, so a diagnostic can see which ones actually separate matches
   *  and which return the same number for every candidate. Nothing in the app reads this. */
  parts?: { name: string; weight: number; similarity: number }[];
  /** The score before the range was stretched, kept so the two can be compared side by side. */
  rawScore?: number;
  /** The share of the full weight this seed's own data could ever score (1 = fully measured). */
  reach?: number;
  score: number;             // 0-10: sonic closeness over the dimensions both tracks have
  confidence: number;        // 0-10: how much measured data backs that score
  bpmDelta: number;
  /** Same tempo, or half/double time - a real mix, but not a straight beatmatch. */
  tempoRelation: TempoRelation;
  compared: string[];        // which dimensions contributed
  /** Cosine of the two tracks' sound vectors (-1..1). Only set when CRATE_SOUND_RERANK ordered this one. */
  soundSimilarity?: number;
}

/** 0-10 confidence: share of the comparison that was measured, times the least reliable source. */
function confidenceScore(comparedWeight: number, sources: string[]): number {
  const reliability = Math.min(...sources.map(sourceReliability));
  // Every preset's weights sum to 1, so comparedWeight is already the measured share.
  return Math.round(comparedWeight * reliability * 100) / 10;
}

/** How well-measured a single track is (used for the searched track itself). */
export function trackConfidence(t: AnalyzedTrack, priority: MatchPriority = "balanced"): number {
  const w = WEIGHT_PRESETS[priority];
  let weight = w.bpm;
  if (t.pitch !== null && t.mode !== null) weight += w.key;
  if (t.energy !== null) weight += w.energy;
  if (t.danceability !== null) weight += w.danceability;
  if (t.instrumentalness !== null) weight += w.instrumentalness;
  if (t.valence !== null) weight += w.valence;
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

const SAME_LABEL_BONUS = 0.08;   // ~0.8 of a point out of 10
const SHARED_GENRE_BONUS = 0.02; // ~0.2 - Deezer's tags are far too broad to count for more

/**
 * How much the two tracks belong to the same corner of music. Same label is the real signal; Deezer's
 * genre tags are a weak fallback for when one side has no label yet, which is most of the library
 * until the backfill has worked through it. Never negative: an unknown label must not cost a track.
 */
function sceneBonus(seed: AnalyzedTrack, cand: AnalyzedTrack): { bonus: number; reason: string | null } {
  // CRATE_NO_SCENE=1 switches the label and genre lift off. It is how `npm run labellift` shows the
  // same search with and without it, and how to turn it off on the server without a deploy if it
  // ever starts pushing the wrong records up the page.
  if (process.env.CRATE_NO_SCENE) return { bonus: 0, reason: null };
  // Never between a track and its own artist. Crate is for digging up records you do not know, and an
  // artist who self-releases has their own NAME in the label field - so "same label" quietly became
  // "same artist" and spent its whole lift pushing the searched artist back up the page. A label earns
  // its 2.4 points by connecting different artists (four Planeta Payner acts behind one Planeta Payner
  // seed); it earns nothing for finding more of the act already on screen.
  if (artistsOverlap(seed.artist, cand.artist)) return { bonus: 0, reason: null };
  if (seed.label && cand.label && normalize(seed.label) === normalize(cand.label)) {
    return { bonus: SAME_LABEL_BONUS, reason: "same label" };
  }
  const seedGenres = new Set(seed.genres.map(normalize).filter(Boolean));
  if (seedGenres.size > 0 && cand.genres.some((g) => seedGenres.has(normalize(g)))) {
    return { bonus: SHARED_GENRE_BONUS, reason: "shared genre" };
  }
  return { bonus: 0, reason: null };
}

/**
 * Lift for a track whose artist Deezer lists as related to the seed's artist. Smaller than the label
 * bonus's 0.08 because it is a weaker claim - "listeners overlap" says less than "same label" - but
 * it is the only signal here that knows what the music IS: tempo, energy and mood cannot tell
 * mantra music from downtempo, and the people who play both can. It lifts, never penalises: most
 * artists are simply unlisted, and a missing link is not evidence of a bad match.
 */
const RELATED_ARTIST_BONUS = 0.04;

export function scoreCandidate(
  seed: AnalyzedTrack,
  cand: AnalyzedTrack,
  priority: MatchPriority = "balanced",
  relatedIds?: ReadonlySet<number>,
): ScoredMatch | null {
  const window = tempoWindow(seed.bpm);
  const { delta: bpmDelta, relation } = tempoMatch(seed.bpm, cand.bpm);
  if (bpmDelta > window) return null;

  const w = WEIGHT_PRESETS[priority];
  const tempoFit = (1 - bpmDelta / window) * (relation === "same" ? 1 : OFF_TEMPO_PENALTY);
  const parts: { weight: number; similarity: number; name: string }[] = [
    { name: "bpm", weight: w.bpm, similarity: tempoFit },
  ];

  const seedKey = toCamelot(seed.pitch, seed.mode);
  const candKey = toCamelot(cand.pitch, cand.mode);
  if (seedKey && candKey) parts.push({ name: "key", weight: w.key, similarity: camelotCompatibility(seedKey, candKey) });
  // Only when the seed has no key. A candidate missing one of these just loses its points, as a
  // candidate missing any other dimension the seed has would.
  const standIn = !seedKey;
  if (standIn && seed.acousticness !== null && cand.acousticness !== null)
    parts.push({ name: "acousticness", weight: w.key * STAND_IN_SPLIT.acousticness, similarity: 1 - Math.abs(seed.acousticness - cand.acousticness) });
  if (standIn && seed.loudness !== null && cand.loudness !== null)
    parts.push({
      name: "loudness",
      weight: w.key * STAND_IN_SPLIT.loudness,
      similarity: 1 - Math.min(1, Math.abs(seed.loudness - cand.loudness) / LOUDNESS_RANGE_DB),
    });
  if (seed.energy !== null && cand.energy !== null)
    parts.push({ name: "energy", weight: w.energy, similarity: 1 - Math.abs(seed.energy - cand.energy) });
  if (seed.danceability !== null && cand.danceability !== null)
    parts.push({ name: "danceability", weight: w.danceability, similarity: 1 - Math.abs(seed.danceability - cand.danceability) });
  if (seed.instrumentalness !== null && cand.instrumentalness !== null)
    parts.push({ name: "instrumentalness", weight: w.instrumentalness, similarity: 1 - Math.abs(seed.instrumentalness - cand.instrumentalness) });
  if (seed.valence !== null && cand.valence !== null)
    parts.push({ name: "valence", weight: w.valence, similarity: 1 - Math.abs(seed.valence - cand.valence) });

  const totalWeight = parts.reduce((s, p) => s + p.weight, 0);
  // Scored against every dimension the preset asks for, not just the ones that could be compared.
  // Dividing by the compared weight instead used to scale the survivors up to fill the gap, so a
  // seed with no key (anything analyzed from a 30s preview) had its remaining dimensions inflated -
  // and since BPM is a perfect 1.0 for every candidate inside the window, a peak-time techno track
  // could read 9.5 against a dark wave seed. An unverified dimension now simply scores nothing,
  // which caps a keyless search around 8 and leaves the ranking itself unchanged.
  const fullWeight = w.bpm + w.key + w.energy + w.danceability + w.instrumentalness + w.valence;
  const similarity = parts.reduce((s, p) => s + p.weight * p.similarity, 0) / fullWeight;

  // Scene, on top of the sonic score rather than inside it. Tempo, key and mood cannot tell a dark
  // wave record from a peak-time techno one - both can be dark, driving and instrumental at the same
  // BPM - but the label can: "Electro" covers both, "Cold Transmission" covers one. It is a bonus and
  // never a penalty, because almost every pair of tracks is on different labels; scoring that as a
  // miss would drag the whole list down instead of lifting the few that genuinely belong together.
  const scene = sceneBonus(seed, cand);
  const isRelated = !!relatedIds && cand.deezerArtistId !== null && relatedIds.has(cand.deezerArtistId);
  const compared = parts.map((p) => p.name);
  if (scene.reason) compared.push(scene.reason);
  if (isRelated) compared.push("related artist");

  if (relation !== "same") compared.push(`${relation}-time`);

  // How much of the full weight THIS SEED could ever score. A dimension the seed lacks - no key, for
  // anything analysed from a 30s preview - cannot be scored for any candidate, so it caps the whole
  // list: "Ignez - I met you" tops out at 7.4 however good its matches are. Read against a range
  // calibrated on fully measured seeds, that put its best match at 2.6 out of 10 and the 300th at 0.
  // So the range is applied to the similarity as a share of what was reachable. It is a constant per
  // seed, so it cannot reorder a list, and it is the seed's own gap only: a candidate missing a
  // dimension the seed HAS still loses that dimension's points, as it should.
  const seedWeight =
    w.bpm +
    (seedKey ? w.key : 0) +
    (standIn && seed.acousticness !== null ? w.key * STAND_IN_SPLIT.acousticness : 0) +
    (standIn && seed.loudness !== null ? w.key * STAND_IN_SPLIT.loudness : 0) +
    (seed.energy !== null ? w.energy : 0) +
    (seed.danceability !== null ? w.danceability : 0) +
    (seed.instrumentalness !== null ? w.instrumentalness : 0) +
    (seed.valence !== null ? w.valence : 0);
  const reach = seedWeight / fullWeight;

  const bonus = scene.bonus + (isRelated ? RELATED_ARTIST_BONUS : 0);
  const combined = similarity + bonus;
  return {
    track: cand,
    parts,
    reach,
    rawScore: Math.min(10, Math.round(combined * 100) / 10),
    score: spreadScore(similarity / reach + bonus),
    confidence: confidenceScore(totalWeight, [seed.source, cand.source]),
    bpmDelta,
    tempoRelation: relation,
    compared,
  };
}

/**
 * Deezer's genre sits on the album and is set by whoever uploaded it to the distributor - not by the
 * label, and not by anyone who listened to it. So it is wrong in both directions, and this only acts
 * on the direction we can verify.
 *
 * Measured on the live pool: of tagged playable tracks, 38% at 100-115 BPM and 51% under 100 carry a
 * genre that is not club music at all. A sample of 30 that this guard blocks held Slipknot, Alter
 * Bridge, Koffi Olomide, three Turkish pop records on Sony Music Turkey, a track tagged "Kids" and
 * one tagged "Sports" - all of them reachable as matches for a techno seed today.
 *
 * Two deliberate holes, both there to avoid throwing out real records:
 *  - An untagged track is never blocked. 39% of the thin band has no genre at all, and the best match
 *    on a real search (Mønic/Burial) was one of them. No evidence is not evidence against.
 *  - A title that marks a club version wins over the tag. A distributor can file a record under Pop;
 *    nobody writes "Club Mix" on a folk song. In that same sample this rescues Damon Jee's "Gauntlet -
 *    Original Mix" (filed as Disco) and "İstersen (Kougan Ray Club Mix)" (filed as Pop).
 */
const DANCE_GENRE = /electro|dance|techno|house|disco|trance|dubstep|drum\s*&?\s*bass|garage|breakbeat|jungle|ambient|idm|electronic|ebm|industrial|synth-?pop|synthwave|darkwave|bass music|grime|dub\b|downtempo|trip.?hop|acid/i;
const NOT_CLUB_GENRE = /\b(pop|rock|metal|jazz|blues|folk|country|rap|hip hop|r&b|soul|reggae|latin|african|asian|indian|brazilian|classical|kids|children|sports|comedy|spoken|film scores?|games?|chalga|singer.?songwriter|emo|grunge|ska|gospel|opera|musical)\b/i;
/** Written on the record by someone who meant it for a dancefloor. */
const CLUB_VERSION = /\b(original mix|club mix|remix|rework|re-?edit|extended|dub mix|vip mix|12" mix|dancefloor)\b/i;

/** The verdict a set of genre words gives: null when they say nothing either way. */
function readsAsClub(tags: string): boolean | null {
  if (!tags) return null;
  if (DANCE_GENRE.test(tags)) return true;      // called club music somewhere
  if (NOT_CLUB_GENRE.test(tags)) return false;
  return null;                                   // an unfamiliar word is not a reason to drop a record
}

/**
 * MusicBrainz's word on the people credited, used only where Deezer left the genre blank. Any one
 * credited artist reading as club music clears the whole track: on a collaboration between a techno
 * producer and a singer, the techno producer is why it is in the crate.
 */
function readsAsClubByArtist(artist: string): boolean | null {
  const map = db.artistTagMap();
  if (map.size === 0) return null;
  let verdict: boolean | null = null;
  for (const credited of String(artist).split(/,|&|\bfeat\.?\b|\bvs\.?\b/i)) {
    const tags = map.get(normalize(credited.trim()));
    if (!tags) continue;
    const says = readsAsClub(tags);
    if (says === true) return true;
    if (says === false) verdict = false;
  }
  return verdict;
}

/** True when what we know says this is not club music, and nothing on the record argues otherwise. */
export function blockedByGenre(t: AnalyzedTrack): boolean {
  if (!process.env.CRATE_GENRE_GUARD) return false;
  // Deezer's own tag first: it sits on the album, so it is closer to the record than a tag on the
  // artist. Only when it is missing do we fall back to who made it.
  let says = readsAsClub(t.genres.join(" "));
  if (says === null) says = readsAsClubByArtist(t.artist ?? "");
  if (says !== false) return false;              // club music, or nothing known - keep it
  return !CLUB_VERSION.test(t.title);            // a club version overrides the label on the sleeve
}

/**
 * CRATE_HIDE_LABELS="Label A|Label B": tracks released on these labels are left out of every match list.
 * For labels that do not belong in a crate of underground records (a Disney soundtrack label, a stock-music
 * library). Names are compared the way every other name here is (case, accents and punctuation ignored)
 * and split on "|" because label names can contain commas. A track with no label is never hidden, the
 * searched track itself is never affected, and nothing is deleted - unset the variable and they are back.
 */
function hiddenLabels(): Set<string> {
  const raw = process.env.CRATE_HIDE_LABELS;
  if (!raw) return new Set();
  return new Set(raw.split("|").map((l) => normalize(l)).filter(Boolean));
}

/**
 * CRATE_POOL_CUTOFF=YYYY-MM-DD: match as if the library held only what was stored BEFORE that day.
 * Unset - or anything that is not a plain date - means today's behaviour, byte for byte.
 *
 * Why it exists: the pool roughly doubled in the weeks testers began saying matches went general,
 * and nothing can say whether that, or the ranking, is the cause. This replays the same ranking
 * code over the older pool so two pages for one seed can be put side by side and judged blind
 * (`npm run poolcompare`). It is a TEST switch: set it on a copy of the app that reads a COPY of
 * the database, never on the live server.
 *
 * It is not a perfect replay, and the gaps are on purpose left as they are:
 *  - A track's date is `analyzed_at`, set when it was first stored. A row re-analysed from a better
 *    source carries the later date, so a few old tracks read as new.
 *  - Label and genre are blanked on any track (and the seed) whose release lookup ran on or after
 *    the cutoff, so the scene bonuses fire at the rate they did then. The artist tags the genre
 *    guard reads, and the related-artist links, have no dates and are today's.
 *  - Today's rules (the guard, the bonuses) run over the old tracks. Only the pool is rolled back.
 * Read on every search, not once, so a script can compare a list with and without it.
 */
export function poolCutoff(): string | null {
  const v = (process.env.CRATE_POOL_CUTOFF ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** The track as it stood on the cutoff day: no label or genre that was looked up after it. */
function asOf(t: AnalyzedTrack, cutoff: string): AnalyzedTrack {
  if (t.releaseCheckedAt && t.releaseCheckedAt >= cutoff && (t.label !== null || t.genres.length > 0)) {
    return { ...t, label: null, genres: [] };
  }
  return t;
}

/**
 * CRATE_SOUND_RERANK=1: re-order the best SOUND_HEAD matches by how alike they SOUND to the seed
 * (cosine of the Essentia vectors in track_sound) instead of by the tempo/key/mood score. Everything
 * the old ranking decided - which tracks are allowed in, the tempo gate, the genre guard, the cap per
 * artist - has already happened by here; this only changes the order inside that set.
 *
 * Falls back to today's order, untouched, whenever it cannot do better:
 *  - the seed has no vector (a track stored after the last sound import): the list is returned as is;
 *  - fewer than CRATE_SOUND_MIN_COVERAGE (default 0.9) of the head have a vector: the list is returned as is;
 *  - a candidate has no vector: it goes after the ones that do, in its old order.
 * Past SOUND_HEAD the list keeps its old order. The displayed score follows the new order: sound
 * score where there is one, and nobody further down the page ever reads higher than the row above.
 */
/**
 * Why the last search was or was not ordered by sound. Written by rerankBySound and read by the server
 * right after findMatches returns, only to put the reason in the log: it never feeds back into ranking.
 * Both calls are synchronous, so two searches cannot interleave between the write and the read.
 */
export interface SoundOutcome {
  reason: "ordered" | "no seed vector" | "head too thin" | "no candidates";
  /** Candidates in the head, and how many of them had a usable vector. */
  head: number;
  withVector: number;
  /** Only when CRATE_SOUND_CAP_BY_SOUND=1 acted: what it looked at, how many slots changed hands, and the time. */
  cap?: { examined: number; swapped: number; headSwapped: number; ms: number };
}

/**
 * CRATE_SOUND_CAP_BY_SOUND=1. The list keeps at most MAX_PER_ARTIST tracks per artist, and it picks WHICH tracks by
 * the old score (tempo, key, mood) before the sound order exists. So an artist with five good matches kept the three
 * the old score liked and dropped the one that sounded closest. This puts that choice after the sound order:
 *
 *  - Only artists with a track in the sound-ordered head (the first SOUND_HEAD) are touched. Everyone else, and the
 *    whole tail, is exactly as before.
 *  - An artist keeps exactly as many tracks in the list as before. Only WHICH of their eligible tracks changes:
 *    the ones closest in sound to the seed, drawn from every track of theirs that passed the usual filters (tempo,
 *    preview, genre guard, hidden labels), not just those the old cap let through.
 *  - The closest of them take the artist's earliest places in the list, so a close track the old score had pushed
 *    into the tail now lands in the head.
 *  - Two versions of one recording (a live take, a remaster, a radio edit - the app's own sameRecording) never
 *    take two slots, so "closest three" cannot become three copies of one tune.
 *  - A track with no vector is never swapped in, and one already in the list that has no vector is left where it is.
 */
function closestPerArtist(
  seedVec: Float32Array,
  picked: ScoredMatch[],
  scored: ScoredMatch[],
  head: ScoredMatch[],
): { picked: ScoredMatch[]; vectors: Map<number, Float32Array>; examined: number; swapped: number; headSwapped: number } {
  const headArtists = new Set(head.map((m) => normalize(m.track.artist)));
  const byArtist = new Map<string, ScoredMatch[]>();
  for (const m of scored) {                       // `scored` is in the old order, so each artist's list is too
    const a = normalize(m.track.artist);
    if (!headArtists.has(a)) continue;
    const l = byArtist.get(a);
    if (l) l.push(m); else byArtist.set(a, [m]);
  }
  const ids: number[] = [];
  for (const l of byArtist.values()) for (const m of l) ids.push(m.track.id);
  const blobs = new Map<number, Uint8Array>();
  for (let i = 0; i < ids.length; i += 500) for (const [id, b] of db.soundVectors(ids.slice(i, i + 500))) blobs.set(id, b);
  const sim = new Map<number, number>();
  for (const [id, b] of blobs) { const v = decodeSound(b); if (v) sim.set(id, cosine(seedVec, v)); }

  const out = picked.slice();
  const vectors = new Map<number, Float32Array>();
  let swapped = 0, headSwapped = 0;
  for (const [artist, candidates] of byArtist) {
    // The places this artist holds today that can be re-filled: the ones whose track has a usable vector.
    const places: number[] = [];
    picked.forEach((m, i) => { if (normalize(m.track.artist) === artist && sim.has(m.track.id)) places.push(i); });
    if (places.length === 0) continue;
    const ranked = candidates.filter((m) => sim.has(m.track.id)).sort((a, b) => (sim.get(b.track.id) as number) - (sim.get(a.track.id) as number));
    const chosen: ScoredMatch[] = [];
    for (const c of ranked) {
      if (chosen.length >= places.length) break;
      if (chosen.some((x) => sameRecording(x.track.title, c.track.title))) continue;
      chosen.push(c);
    }
    // Too few distinct recordings to fill every place: keep the artist's current tracks in the rest, as before.
    for (const i of places) {
      if (chosen.length >= places.length) break;
      const cur = picked[i];
      if (!chosen.some((x) => x.track.id === cur.track.id)) chosen.push(cur);
    }
    chosen.sort((a, b) => (sim.get(b.track.id) as number) - (sim.get(a.track.id) as number));
    places.forEach((pos, k) => {
      const c = chosen[k];
      if (out[pos].track.id !== c.track.id) { swapped++; if (pos < SOUND_HEAD) headSwapped++; }
      out[pos] = c;
      const b = blobs.get(c.track.id);
      const v = b ? decodeSound(b) : null;
      if (v) vectors.set(c.track.id, v);
    });
  }
  return { picked: out, vectors, examined: ids.length, swapped, headSwapped };
}
let lastSound: SoundOutcome | null = null;
/** Null when the switch is off (nothing was attempted). */
export function lastSoundOutcome(): SoundOutcome | null {
  return lastSound;
}

function rerankBySound(seed: AnalyzedTrack, picked: ScoredMatch[], scored?: ScoredMatch[]): ScoredMatch[] {
  let head = picked.slice(0, SOUND_HEAD);
  let tail = picked.slice(SOUND_HEAD);
  const stored = db.soundVectors([seed.id, ...head.map((m) => m.track.id)]);
  const seedBlob = stored.get(seed.id);
  const seedVec = seedBlob ? decodeSound(seedBlob) : null;
  if (!seedVec) { lastSound = { reason: "no seed vector", head: head.length, withVector: 0 }; return picked; }
  // Too few of the head have a vector to speak for it: leave today's list alone.
  const withVector = head.filter((m) => { const b = stored.get(m.track.id); return !!b && !!decodeSound(b); }).length;
  if (head.length === 0) { lastSound = { reason: "no candidates", head: 0, withVector: 0 }; return picked; }
  if (withVector / head.length < soundMinCoverage()) { lastSound = { reason: "head too thin", head: head.length, withVector }; return picked; }
  lastSound = { reason: "ordered", head: head.length, withVector };

  // Only now, once the re-rank is certain to act, and only when the switch passed `scored` in. A fallback above
  // returned the list untouched, so with the switch on a list that falls back is still byte-for-byte today's.
  const swappedIn = new Map<number, Float32Array>();
  if (scored) {
    const t0 = Date.now();
    const r = closestPerArtist(seedVec, picked, scored, head);
    if (r.swapped > 0) { picked = r.picked; head = picked.slice(0, SOUND_HEAD); tail = picked.slice(SOUND_HEAD); }
    for (const [id, v] of r.vectors) swappedIn.set(id, v);
    lastSound = { ...lastSound, cap: { examined: r.examined, swapped: r.swapped, headSwapped: r.headSwapped, ms: Date.now() - t0 } };
  }

  const heard: ScoredMatch[] = [];
  const unheard: ScoredMatch[] = [];
  for (const m of head) {
    const blob = stored.get(m.track.id);
    const vec = swappedIn.get(m.track.id) ?? (blob ? decodeSound(blob) : null);
    if (!vec) { unheard.push(m); continue; }
    const sim = cosine(seedVec, vec);
    heard.push({ ...m, soundSimilarity: sim, score: soundScore(sim), compared: [...m.compared, "sound"] });
  }
  // Array.prototype.sort is stable, so equal cosines keep today's relative order.
  heard.sort((a, b) => (b.soundSimilarity as number) - (a.soundSimilarity as number));

  const out: ScoredMatch[] = [];
  let ceiling = 10;
  for (const m of [...heard, ...unheard, ...tail]) {
    ceiling = Math.min(ceiling, m.score);
    out.push(m.score > ceiling ? { ...m, score: ceiling } : m);
  }
  return out;
}

/**
 * `alreadyDug` are tracks already used as a seed in this digging session. Matching works both ways,
 * so the track someone just came from scores near the top of its own match's list - following a match
 * handed back the previous song as the best result and most of the previous list with it, which reads
 * as the search having done nothing. Excluding the trail pushes each step somewhere new. Other
 * repeats stay: a track that genuinely suits both seeds is worth showing twice.
 */
export function findMatches(
  seed: AnalyzedTrack,
  sort: string,
  priority: MatchPriority = "balanced",
  limit = 16,
  alreadyDug: number[] = [],
): ScoredMatch[] {
  const seedArtist = normalize(seed.artist);
  const seedTitle = normalizeTitle(seed.title);
  const dug = new Set(alreadyDug);
  // Read once per search, not per candidate. Undefined when the seed's artist is not known to Deezer
  // or has not been asked about yet, in which case nothing gets the lift and the ranking is unchanged.
  // CRATE_NO_RELATED=1 switches the lift off: it is how the preview compares a list with and without
  // it, and how to turn it off on the server without a deploy if it ever misbehaves.
  const relatedIds = seed.deezerArtistId !== null && !process.env.CRATE_NO_RELATED
    ? db.relatedArtistIds(seed.deezerArtistId)
    : undefined;

  const hide = hiddenLabels();
  // Unset, this is `seed` and the unfiltered pool and nothing below differs from before.
  const cutoff = poolCutoff();
  const scoredSeed = cutoff ? asOf(seed, cutoff) : seed;
  const pool = db.findByBpmWindow(seed.bpm, tempoWindow(seed.bpm));
  const scored = (cutoff ? pool.filter((t) => t.analyzedAt < cutoff) : pool)
    // sameRecording, not an exact title: a live take or a remaster of the searched track is the
    // searched track. "Everything I Know About Love - Live" slipped through as a separate song and
    // then took the number two slot against the studio version it came from. A REMIX still counts as
    // its own record and stays in the list.
    .filter((t) => t.id !== seed.id && !dug.has(t.id) && !(artistsOverlap(t.artist, seed.artist) && sameRecording(t.title, seed.title)))
    // A track with no preview clip can't be auditioned in the app at all - showing it high in the
    // list (or at all) next to ones that play reads as broken, not as "a real match with no audio."
    // Filtered here, before the per-artist cap and limit, so "16 matches" means 16 playable ones.
    .filter((t) => !!t.previewUrl)
    // Pop, rock, metal and world records sitting at the same tempo. Off unless CRATE_GENRE_GUARD=1.
    .filter((t) => !blockedByGenre(t))
    // Labels the owner chose to hide. Nothing hidden unless CRATE_HIDE_LABELS is set.
    .filter((t) => hide.size === 0 || !t.label || !hide.has(normalize(t.label)))
    .map((t) => {
      if (!cutoff) return scoreCandidate(seed, t, priority, relatedIds);
      // Scored as it stood then, but handed back as stored today so a page shows true labels.
      const m = scoreCandidate(scoredSeed, asOf(t, cutoff), priority, relatedIds);
      return m ? { ...m, track: t } : null;
    })
    .filter((m): m is ScoredMatch => m !== null)
    .sort((a, b) => b.score - a.score || a.bpmDelta - b.bpmDelta);

  // Keep the list varied: at most a few tracks per artist. With the sound re-rank on, the list is
  // built at least SOUND_HEAD deep so there is a head to re-order; switched off, `want` is `limit`.
  const rerank = soundRerankOn();
  lastSound = null;
  const want = rerank ? Math.max(limit, SOUND_HEAD) : limit;
  const perArtist = new Map<string, number>();
  let picked: ScoredMatch[] = [];
  for (const m of scored) {
    const a = normalize(m.track.artist);
    const n = perArtist.get(a) ?? 0;
    if (n >= MAX_PER_ARTIST) continue;
    perArtist.set(a, n + 1);
    picked.push(m);
    if (picked.length >= want) break;
  }
  // `scored` goes in only when CRATE_SOUND_CAP_BY_SOUND=1; left out, rerankBySound is exactly what it was.
  if (rerank) picked = rerankBySound(seed, picked, soundCapBySoundOn() ? scored : undefined).slice(0, limit);

  if (sort === "bpm-asc") picked.sort((a, b) => a.track.bpm - b.track.bpm);
  else if (sort === "bpm-desc") picked.sort((a, b) => b.track.bpm - a.track.bpm);
  return picked;
}
