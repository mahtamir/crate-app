// What a track SOUNDS like, as a list of 1280 numbers from Essentia's Discogs-EffNet model (a free,
// open music-tagging network, trained on Discogs genre/style labels). Two tracks that sound alike have
// vectors pointing the same way, so their cosine is high. Tempo, key and mood scores cannot say
// "this is techno, that is house"; this can. See handoff/SESSION-2026-10-20-POOL-TEST-AND-EARS.md.
//
// The vectors are made OFF the server (the model needs more memory than the VPS has) and stored as
// float16 - 2560 bytes a track - by scripts/soundimport.ts. Nothing here calls out to anything.
//
// Licence: Essentia is AGPL-3.0 and the models are CC BY-NC-ND 4.0, non-commercial. Fine for a free
// test app; ask MTG (Universitat Pompeu Fabra) before charging for Crate, selling ads or going public.

export const SOUND_DIM = 1280;

/** True when CRATE_SOUND_RERANK=1: the top of each list is re-ordered by sound. Off, nothing changes. */
export function soundRerankOn(): boolean {
  return process.env.CRATE_SOUND_RERANK === "1";
}

/**
 * True when CRATE_SOUND_CAP_BY_SOUND=1 (and the sound re-rank is on): inside the sound-ordered head, each artist's
 * slots go to the tracks that sound CLOSEST to the seed instead of the ones the old score liked best. Off - the
 * default - nothing about the list changes, not even its order. See closestPerArtist in match.ts.
 */
export function soundCapBySoundOn(): boolean {
  return process.env.CRATE_SOUND_CAP_BY_SOUND === "1";
}

/** How many of today's best matches get re-ordered by sound. Anything below this is left as it was. */
export const SOUND_HEAD = 80;

/**
 * The share of the head (seed excluded) that must have a vector before the re-rank acts. Below it the list
 * is left exactly as today's: a half-fingerprinted library would otherwise float the few fingerprinted
 * tracks to the top whatever they sound like, and sink the rest. Set CRATE_SOUND_MIN_COVERAGE=0 to always
 * act (the old behaviour), or e.g. 0.5 to be looser. Default 0.9.
 */
export function soundMinCoverage(): number {
  const v = Number(process.env.CRATE_SOUND_MIN_COVERAGE);
  return process.env.CRATE_SOUND_MIN_COVERAGE !== undefined && process.env.CRATE_SOUND_MIN_COVERAGE !== "" && v >= 0 && v <= 1 ? v : 0.9;
}

/**
 * Where the 0-10 display score for a sound match lives. Cosine between a seed and the 80 candidates
 * the tempo gate lets through, pooled over the 8 test seeds: 5th percentile 0.472, 99th 0.880.
 * PROVISIONAL - set from 8 seeds, so recalibrate on the live pool (npm run soundcompare prints the
 * spread) before the number is shown to testers. Same idea as SCORE_FLOOR / SCORE_CEIL in match.ts.
 */
export const SOUND_FLOOR = 0.472;
export const SOUND_CEIL = 0.88;

/**
 * The range actually used. CRATE_SOUND_FLOOR and CRATE_SOUND_CEIL (cosines, e.g. 0.25 and 0.87) replace
 * the two defaults above so the displayed 0-10 can be re-set from `npm run soundcalibrate` without a code
 * change. Each is used only when it is a number; if the pair is not floor < ceil, both defaults are used.
 * Unset, this returns the defaults - every score is exactly what it was. It never changes an order.
 */
export function soundRange(): { floor: number; ceil: number } {
  const num = (v: string | undefined, fallback: number) => (v !== undefined && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);
  const floor = num(process.env.CRATE_SOUND_FLOOR, SOUND_FLOOR);
  const ceil = num(process.env.CRATE_SOUND_CEIL, SOUND_CEIL);
  return floor < ceil ? { floor, ceil } : { floor: SOUND_FLOOR, ceil: SOUND_CEIL };
}

export function soundScore(cosine: number): number {
  const { floor, ceil } = soundRange();
  const t = (cosine - floor) / (ceil - floor);
  return Math.round(Math.min(1, Math.max(0, t)) * 100) / 10;
}

// float16 -> float32 by lookup: 65,536 entries built once, so decoding 81 vectors per search is a
// table read per number and nothing more.
let halfTable: Float32Array | null = null;
function halfToFloat(): Float32Array {
  if (halfTable) return halfTable;
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const sign = h & 0x8000 ? -1 : 1;
    const exp = (h >> 10) & 0x1f;
    const frac = h & 0x3ff;
    t[h] = exp === 0 ? sign * Math.pow(2, -14) * (frac / 1024)
      : exp === 31 ? (frac ? NaN : sign * Infinity)
      : sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
  }
  halfTable = t;
  return t;
}

/** A stored float16 row, decoded and scaled to length 1 - so a dot product of two is their cosine. */
export function decodeSound(blob: Uint8Array): Float32Array | null {
  if (blob.byteLength !== SOUND_DIM * 2) return null;
  const table = halfToFloat();
  const out = new Float32Array(SOUND_DIM);
  let norm = 0;
  for (let i = 0; i < SOUND_DIM; i++) {
    const v = table[blob[2 * i] | (blob[2 * i + 1] << 8)];   // little-endian, as numpy writes it
    out[i] = v;
    norm += v * v;
  }
  if (!(norm > 0) || !Number.isFinite(norm)) return null;
  const inv = 1 / Math.sqrt(norm);
  for (let i = 0; i < SOUND_DIM; i++) out[i] *= inv;
  return out;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < SOUND_DIM; i++) s += a[i] * b[i];
  return s;
}
