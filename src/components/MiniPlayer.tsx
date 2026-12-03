import React, { useState, useEffect } from 'react';
import { Track } from '../types';
import { Play, Pause, ChevronUp, Disc3, Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { WaveformPlayhead } from './WaveformPlayhead';
import { audioEngine } from '../lib/audioEngine';
import { useSegmentZoom } from '../lib/useSegmentZoom';
import type { BandPeaks, TrackSections } from '../lib/audioAnalyzer';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
  isLoading?: boolean;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onTogglePlay: () => void;
  onExpand: () => void;
  /** A tap on the waveform: jump there, or start the track from there. */
  onSeek?: (ratio: number) => void;
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  track,
  isPlaying,
  isLoading = false,
  auditionPhase,
  auditionProgress,
  onTogglePlay,
  onExpand,
  onSeek
}) => {
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [bandPeaks, setBandPeaks] = useState<BandPeaks | undefined>(undefined);
  const [sections, setSections] = useState<TrackSections | null>(null);

  useEffect(() => {
    let isCancelled = false;
    setWaveformPeaks([]);
    setBandPeaks(undefined);
    setSections(null);
    if (track?.previewUrl) {
      audioEngine.getTrackAnalysis(track.previewUrl)
        .then(analysis => {
          if (isCancelled) return;
          if (analysis.waveformPeaks) setWaveformPeaks(analysis.waveformPeaks);
          if (analysis.bandPeaks) setBandPeaks(analysis.bandPeaks);
          setSections(analysis.segments);
        })
        .catch(() => {});
    }
    return () => {
      isCancelled = true;
    };
  }, [track?.previewUrl, track?.artist, track?.title]);

  const { peaks: zoomedPeaks, bandPeaks: zoomedBandPeaks } = useSegmentZoom(
    track?.previewUrl, sections, isPlaying ? auditionPhase : null, 90
  );

  if (!track) return null;

  return (
    <div
      onClick={onExpand}
      className="w-full bg-[#1a1a2e] border-t-[1.5px] border-[#47106B] px-3 py-2 flex items-center justify-between gap-2.5 shadow-[0_-8px_24px_rgba(0,0,0,0.7)] cursor-pointer select-none z-20"
      style={{
        paddingBottom: 'calc(env(safe-area-inset-bottom, 12px) + 6px)'
      }}
      role="region"
      aria-label="Audio player dock"
    >
      {/* Cover art: sharp rectangle (4px) with 1.5px purple border */}
      <div className="relative w-10 h-10 rounded-[4px] overflow-hidden bg-[#041208] border-[1.5px] border-[#47106B]/50 shrink-0 flex items-center justify-center">
        {track.coverArt ? (
          <img
            src={track.coverArt}
            alt=""
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <Disc3 className={cn("w-4 h-4 text-[#A8A8B8]", isPlaying && "animate-spin-slow")} />
        )}
      </div>

      {/* Title & Artist & Mini Waveform */}
      <div className="flex-1 min-w-0 flex flex-col justify-center">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12.5px] comfort:text-[13px] font-bold text-white tracking-tight truncate block font-sans">
            {track.title}
          </span>
          <span className="text-[10px] comfort:text-[11.5px] font-sans text-[#A8A8B8] tabular-nums shrink-0 font-bold">
            {track.bpm} BPM
          </span>
        </div>

        {/* Mini Waveform with Sharp Angular Peaks */}
        <div className="mt-1">
          <WaveformPlayhead
            progress={auditionProgress}
            isPlaying={isPlaying}
            phase={auditionPhase}
            customPeaks={zoomedPeaks ?? waveformPeaks}
            bandPeaks={zoomedBandPeaks ?? bandPeaks}
            height={16}
            barCount={90}
            onSeek={track.previewUrl ? onSeek : undefined}
          />
        </div>
      </div>

      {/* Play/Pause Button in Deep Purple #47106B with Sharp Corners (4px) and min 44px touch target */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onTogglePlay();
        }}
        className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-[4px] bg-[#47106B] border-[1.5px] border-[#7424A9] text-white flex items-center justify-center shadow-md shrink-0 cursor-pointer active:scale-95 transition-transform"
        aria-label={isPlaying ? "Pause track" : "Play track"}
      >
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : isPlaying ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      {/* Expand Chevron Icon */}
      <div
        className="w-7 h-7 comfort:w-10 comfort:h-10 flex items-center justify-center text-[#A8A8B8] hover:text-white shrink-0"
        title="Expand full player"
      >
        <ChevronUp className="w-4 h-4" />
      </div>
    </div>
  );
};
