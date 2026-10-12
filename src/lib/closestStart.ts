// Where to start a match's 30-second clip so its opening sounds like the searched track's clip.
//
// Deezer chooses which 30 seconds of a song the preview is, and nobody chose them for us: the seed's
// clip can sit on its peak while a good match's clip opens on a breakdown, so the match sounds weaker
// than the song is. This finds the stretch of the match's clip whose loudness and bass/mid/treble
// balance sit closest to the seed clip's, and starts there.
//
// What it compares is only what a clip's samples say: how loud a stretch is against the clip's own
// loudest moment, and how its energy splits across bass, mids and highs (the same ~250Hz / ~4kHz
// split the coloured waveform draws). It knows nothing of beats, key or melody - this is "the same
// world", not "mixes in". It changes where a clip starts playing, never which tracks match.
//
// Status 2026-10-12: an experiment. Only the hidden /starttest page uses it, for a blind listening
// test with the pass mark set before listening (the new start must win 7 of 10).

const FRAME_SECONDS = 0.5;
/** How much of the match is compared at each candidate start - roughly what an ear judges a clip by. */
const WINDOW_SECONDS = 8;
/** A start this close to the end leaves too little to hear. */
const MIN_REMAINING_SECONDS = 12;
/** Starting at 0:00 is today's behaviour; only move off it when the gain is clear, not a rounding win. */
const MIN_IMPROVEMENT = 0.15;

interface Frame {
  loud: number;   // RMS against the clip's own loudest frame, 0-1
  bass: number;   // share of band energy, 0-1
  treble: number; // share of band energy, 0-1 (mid is what is left, so it adds nothing)
}

function onePoleLowPass(data: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = dt / (rc + dt);
  const out = new Float32Array(data.length);
  out[0] = data[0] ?? 0;
  for (let i = 1; i < data.length; i++) out[i] = out[i - 1] + alpha * (data[i] - out[i - 1]);
  return out;
}

function onePoleHighPass(data: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  const out = new Float32Array(data.length);
  out[0] = data[0] ?? 0;
  for (let i = 1; i < data.length; i++) out[i] = alpha * (out[i - 1] + data[i] - data[i - 1]);
  return out;
}

function rms(data: Float32Array, start: number, end: number): number {
  let sum = 0;
  for (let i = start; i < end; i++) sum += data[i] * data[i];
  return end > start ? Math.sqrt(sum / (end - start)) : 0;
}

/** Loudness and bass/treble balance of every half-second of a clip. */
export function clipFrames(data: Float32Array, sampleRate: number): Frame[] {
  const bass = onePoleLowPass(data, sampleRate, 250);
  const mid = onePoleLowPass(onePoleHighPass(data, sampleRate, 250), sampleRate, 4000);
  const treble = onePoleHighPass(data, sampleRate, 4000);
  const size = Math.max(1, Math.floor(sampleRate * FRAME_SECONDS));
  const raw: { loud: number; b: number; m: number; t: number }[] = [];
  for (let i = 0; i + size <= data.length; i += size) {
    raw.push({ loud: rms(data, i, i + size), b: rms(bass, i, i + size), m: rms(mid, i, i + size), t: rms(treble, i, i + size) });
  }
  const loudest = Math.max(...raw.map((f) => f.loud), 1e-6);
  return raw.map((f) => {
    const bands = f.b + f.m + f.t || 1e-6;
    return { loud: f.loud / loudest, bass: f.b / bands, treble: f.t / bands };
  });
}

function average(frames: Frame[]): Frame {
  const n = frames.length || 1;
  return {
    loud: frames.reduce((s, f) => s + f.loud, 0) / n,
    bass: frames.reduce((s, f) => s + f.bass, 0) / n,
    treble: frames.reduce((s, f) => s + f.treble, 0) / n,
  };
}

function distance(a: Frame, b: Frame): number {
  return Math.abs(a.loud - b.loud) + Math.abs(a.bass - b.bass) + Math.abs(a.treble - b.treble);
}

export interface ClosestStart {
  /** Seconds into the match's clip to start from. 0 means "start where it starts today". */
  startSec: number;
  /** How far the chosen stretch is from the seed's feel (lower is closer). */
  distance: number;
  /** The same measure for starting at 0:00, so the gain is visible. */
  distanceAtZero: number;
}

/**
 * `seedFrames` is the whole seed clip - what a listener has just heard of it. Its average is the
 * target: most Deezer previews are cut from the middle of a track and stay at one level throughout
 * (see MIN_STRUCTURE_SPREAD in audioAnalyzer.ts), so the average is what the clip sounds like.
 */
export function findClosestStart(seedFrames: Frame[], matchFrames: Frame[]): ClosestStart {
  const target = average(seedFrames);
  const win = Math.round(WINDOW_SECONDS / FRAME_SECONDS);
  const lastStart = matchFrames.length - Math.round(MIN_REMAINING_SECONDS / FRAME_SECONDS);
  const at = (i: number) => distance(average(matchFrames.slice(i, i + win)), target);

  const atZero = at(0);
  let best = 0;
  let bestDistance = atZero;
  for (let i = 1; i <= lastStart; i++) {
    const d = at(i);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  // A small win is noise between two similar stretches - keep today's start.
  if (atZero - bestDistance < MIN_IMPROVEMENT * atZero) return { startSec: 0, distance: atZero, distanceAtZero: atZero };
  return { startSec: best * FRAME_SECONDS, distance: bestDistance, distanceAtZero: atZero };
}
