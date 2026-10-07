// Finds a track's real sections from its decoded audio: the loudest sustained stretch is the drop,
// what comes before it is the intro and what comes after it is the outro. Nothing is placed by
// fixed percentages; a section that isn't in the audio is reported as missing.

export interface Section {
  start: number;     // seconds into the audio
  duration: number;  // seconds
}

export interface TrackSections {
  drop: Section;
  intro: Section | null;
  outro: Section | null;
  /** False when the clip is loud start to end, so there is no drop to find and nothing to split. */
  hasStructure: boolean;
}

// Shorter than this isn't worth auditioning, so the section counts as absent
const MIN_SECTION_SECONDS = 2;

// An intro is the run-up to the drop, not "everything before it". Past this the label stops meaning
// anything: an 18-second "intro" on a 30-second clip is just the clip with a wrong name on it.
const MAX_FLANK_SECONDS = 8;

// How far the loudest stretch has to stand above the quietest before the clip counts as having a
// shape worth splitting. A Deezer preview is cut from the MIDDLE of a track, so it is usually all
// hook and no build. Measured on real clips: Zeds Dead - Rude Boy 6% apart, Bicep - Glue 11%,
// Filthy Habits - Abandoned 12%, against Skream - Midnight Request Line at 60%. Below this the
// "loudest window" is a coin toss, and splitting on it invents an intro and an outro that are not
// in the audio - which is what testers were hearing as a misplaced drop.
const MIN_STRUCTURE_SPREAD = 0.25;

/** RMS loudness of each 1-second slice, averaged over all channels. */
export function energyPerSecond(buffer: AudioBuffer): number[] {
  const windowSize = buffer.sampleRate;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const energies: number[] = [];
  for (let i = 0; i < buffer.length; i += windowSize) {
    const end = Math.min(i + windowSize, buffer.length);
    let sum = 0;
    for (const data of channels) {
      for (let j = i; j < end; j++) sum += data[j] * data[j];
    }
    energies.push(Math.sqrt(sum / ((end - i) * channels.length)));
  }
  return energies;
}

/** Start (in seconds) of the `windowSeconds`-long stretch with the most total energy. */
export function findLoudestWindow(energies: number[], windowSeconds: number): number {
  let best = 0;
  let bestEnergy = -1;
  let running = 0;
  for (let i = 0; i < energies.length; i++) {
    running += energies[i];
    if (i >= windowSeconds) running -= energies[i - windowSeconds];
    if (i >= windowSeconds - 1 && running > bestEnergy) {
      bestEnergy = running;
      best = i - windowSeconds + 1;
    }
  }
  return best;
}

/**
 * How far the loudest `windowSeconds` stretch stands above the quietest, as a share of the loudest.
 * 0 means every stretch of the clip is equally loud, so no window is meaningfully "the drop".
 */
export function structureSpread(energies: number[], windowSeconds: number): number {
  if (energies.length <= windowSeconds) return 0;
  let loudest = -Infinity;
  let quietest = Infinity;
  let running = 0;
  for (let i = 0; i < energies.length; i++) {
    running += energies[i];
    if (i >= windowSeconds) running -= energies[i - windowSeconds];
    if (i >= windowSeconds - 1) {
      if (running > loudest) loudest = running;
      if (running < quietest) quietest = running;
    }
  }
  return loudest > 0 ? (loudest - quietest) / loudest : 0;
}

export interface BandPeaks {
  bass: number[];
  mid: number[];
  treble: number[];
}

/** Simple one-pole low-pass filter (RC circuit model) - gentle roll-off, fine for visual band splitting. */
function onePoleLowPass(data: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = dt / (rc + dt);
  const out = new Float32Array(data.length);
  out[0] = data[0];
  for (let i = 1; i < data.length; i++) {
    out[i] = out[i - 1] + alpha * (data[i] - out[i - 1]);
  }
  return out;
}

/** Complementary one-pole high-pass filter. */
function onePoleHighPass(data: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / sampleRate;
  const alpha = rc / (rc + dt);
  const out = new Float32Array(data.length);
  out[0] = data[0];
  for (let i = 1; i < data.length; i++) {
    out[i] = alpha * (out[i - 1] + data[i] - data[i - 1]);
  }
  return out;
}

/** Raw (unnormalized) RMS energy of each of `numBars` equal-sized blocks. */
function blockRms(data: Float32Array, numBars: number): number[] {
  const blockSize = Math.floor(data.length / numBars);
  const peaks: number[] = [];
  for (let i = 0; i < numBars; i++) {
    const start = i * blockSize;
    let sum = 0;
    for (let j = 0; j < blockSize; j++) {
      const val = data[start + j];
      sum += val * val;
    }
    peaks.push(Math.sqrt(sum / blockSize));
  }
  return peaks;
}

export interface WaveformAnalysis {
  waveformPeaks: number[];
  bandPeaks: BandPeaks;
}

/**
 * Splits real decoded PCM samples into bass/mid/treble bands (~250Hz and ~4kHz crossovers, the same
 * rough split DJ software waveforms use) and an overall amplitude envelope, each measured per bar
 * across `numBars` - a real frequency-colored waveform from the actual audio, not a decorative
 * recoloring. Operates on whatever `data` it's given, so the caller can pass a slice of a track's
 * samples (a single intro/drop/outro section) to get a waveform zoomed to just that section, at
 * the same resolution as the full track - not a squashed sub-range of the full-track bars.
 *
 * All three bands are scaled by the SAME factor (not each to its own peak) - a low-pass filter
 * naturally passes more raw energy than a high-pass one, so normalizing each band independently
 * would erase whether a passage is actually bass-heavy or treble-heavy, which is the whole point.
 */
export function analyzeSamples(data: Float32Array, sampleRate: number, numBars: number): WaveformAnalysis {
  const rawAmplitude = blockRms(data, numBars);
  const ampMax = Math.max(...rawAmplitude, 0.01);
  const waveformPeaks = rawAmplitude.map((p) => Math.max(0.14, Math.min(1.0, p / ampMax)));

  const bass = onePoleLowPass(data, sampleRate, 250);
  const midHighPassed = onePoleHighPass(data, sampleRate, 250);
  const mid = onePoleLowPass(midHighPassed, sampleRate, 4000);
  const treble = onePoleHighPass(data, sampleRate, 4000);

  const rawBass = blockRms(bass, numBars);
  const rawMid = blockRms(mid, numBars);
  const rawTreble = blockRms(treble, numBars);

  const sharedMax = Math.max(...rawBass, ...rawMid, ...rawTreble, 0.0001);
  return {
    waveformPeaks,
    bandPeaks: {
      bass: rawBass.map((p) => p / sharedMax),
      mid: rawMid.map((p) => p / sharedMax),
      treble: rawTreble.map((p) => p / sharedMax),
    },
  };
}

/** Convenience wrapper: analyzes an entire decoded buffer (or a [startSec, endSec) slice of it). */
export function analyzeBuffer(buffer: AudioBuffer, numBars: number, range?: { startSec: number; endSec: number }): WaveformAnalysis {
  const full = buffer.getChannelData(0);
  const data = range
    ? full.subarray(Math.max(0, Math.floor(range.startSec * buffer.sampleRate)), Math.min(full.length, Math.ceil(range.endSec * buffer.sampleRate)))
    : full;
  return analyzeSamples(data, buffer.sampleRate, numBars);
}

export function detectSections(buffer: AudioBuffer): TrackSections {
  const duration = buffer.duration;
  const energies = energyPerSecond(buffer);

  // A full track gets a 16s drop; a 30s preview gets roughly a quarter of its length (4-8s)
  const dropLength = duration >= 60 ? 16 : Math.max(4, Math.min(8, Math.floor(duration / 4)));

  // One section covering the whole clip: nothing to audition section by section, so the player
  // offers the clip itself rather than three guesses at where its parts are.
  const wholeClip: TrackSections = { drop: { start: 0, duration }, intro: null, outro: null, hasStructure: false };
  if (energies.length <= dropLength) return wholeClip;
  if (structureSpread(energies, dropLength) < MIN_STRUCTURE_SPREAD) return wholeClip;

  const dropStart = findLoudestWindow(energies, dropLength);
  const dropEnd = Math.min(duration, dropStart + dropLength);
  const introStart = Math.max(0, dropStart - MAX_FLANK_SECONDS);
  const outroEnd = Math.min(duration, dropEnd + MAX_FLANK_SECONDS);

  return {
    drop: { start: dropStart, duration: dropEnd - dropStart },
    intro: dropStart - introStart >= MIN_SECTION_SECONDS ? { start: introStart, duration: dropStart - introStart } : null,
    outro: outroEnd - dropEnd >= MIN_SECTION_SECONDS ? { start: dropEnd, duration: outroEnd - dropEnd } : null,
    hasStructure: true,
  };
}
