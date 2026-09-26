import { useEffect, useState } from 'react';
import { audioEngine } from './audioEngine';
import type { AuditionPhase } from './audioEngine';
import type { TrackSections, BandPeaks } from './audioAnalyzer';

interface ZoomedWaveform {
  peaks: number[] | null;
  bandPeaks: BandPeaks | undefined;
}

const EMPTY: ZoomedWaveform = { peaks: null, bandPeaks: undefined };

/**
 * When a specific intro/drop/outro phase is actively playing, returns that section's own zoomed
 * waveform - the real audio re-analyzed over just that time range, at full bar resolution -
 * instead of the full-track view. This is what makes each phase look visually distinct and change
 * when switching between them, instead of showing the same full-track waveform with only the
 * playhead moving. Returns nulls (fall back to the full-track waveform) when nothing is playing.
 */
export function useSegmentZoom(
  previewUrl: string | null | undefined,
  sections: TrackSections | null,
  activePhase: AuditionPhase | null,
  barCount: number,
): ZoomedWaveform {
  const [zoomed, setZoomed] = useState<ZoomedWaveform>(EMPTY);

  useEffect(() => {
    let cancelled = false;
    const section = activePhase && sections ? sections[activePhase] : null;
    if (!previewUrl || !activePhase || !section) {
      setZoomed(EMPTY);
      return;
    }
    audioEngine.getSegmentWaveform(previewUrl, activePhase, section, barCount)
      .then((result) => {
        if (cancelled) return;
        setZoomed({ peaks: result.waveformPeaks, bandPeaks: result.bandPeaks });
      })
      .catch(() => {
        if (!cancelled) setZoomed(EMPTY);
      });
    return () => {
      cancelled = true;
    };
  }, [previewUrl, sections, activePhase, barCount]);

  return zoomed;
}
