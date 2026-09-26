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
}

// Shorter than this isn't worth auditioning, so the section counts as absent
const MIN_SECTION_SECONDS = 2;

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

export function detectSections(buffer: AudioBuffer): TrackSections {
  const duration = buffer.duration;
  const energies = energyPerSecond(buffer);

  // A full track gets a 16s drop; a 30s preview gets roughly a quarter of its length (4-8s)
  const dropLength = duration >= 60 ? 16 : Math.max(4, Math.min(8, Math.floor(duration / 4)));
  if (energies.length <= dropLength) {
    return { drop: { start: 0, duration }, intro: null, outro: null };
  }

  const dropStart = findLoudestWindow(energies, dropLength);
  const dropEnd = Math.min(duration, dropStart + dropLength);

  return {
    drop: { start: dropStart, duration: dropEnd - dropStart },
    intro: dropStart >= MIN_SECTION_SECONDS ? { start: 0, duration: dropStart } : null,
    outro: duration - dropEnd >= MIN_SECTION_SECONDS ? { start: dropEnd, duration: duration - dropEnd } : null,
  };
}
