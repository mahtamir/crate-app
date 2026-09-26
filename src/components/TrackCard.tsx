import React, { useState, useEffect } from 'react';
import { Play, Pause, ExternalLink, Disc, Radio } from 'lucide-react';
import { Track } from '../types';
import { audioEngine } from '../lib/audioEngine';
import { WaveformPlayhead } from './WaveformPlayhead';
import { cn } from '../lib/utils';

interface TrackCardProps {
  track: Track;
  isPlaying: boolean;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onTapAudition: () => void;
  onCardTap: () => void;
  onSelectPhase?: (phase: 'intro' | 'drop' | 'outro') => void;
}

export const TrackCard: React.FC<TrackCardProps> = ({
  track,
  isPlaying,
  auditionPhase,
  auditionProgress,
  onTapAudition,
  onCardTap,
  onSelectPhase,
}) => {
  // Dynamic waveform calculation
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>(() => {
    return audioEngine.getDeterministicWaveform(`${track.artist}-${track.title}-${track.bpm}`, 28);
  });

  useEffect(() => {
    let isCancelled = false;
    if (track.previewUrl) {
      audioEngine.getTrackAnalysis(track.previewUrl, `${track.artist}-${track.title}`)
        .then(analysis => {
          if (!isCancelled && analysis.waveformPeaks && analysis.waveformPeaks.length > 0) {
            setWaveformPeaks(analysis.waveformPeaks.slice(0, 28));
          }
        })
        .catch(() => {});
    }
    return () => {
      isCancelled = true;
    };
  }, [track.previewUrl, track.artist, track.title]);

  const visitUrl = track.spotify_url || track.full_track_url || `https://open.spotify.com/search/${encodeURIComponent(`${track.artist} ${track.title}`)}`;
  const visitLabel = track.full_track_link || "Visit on Spotify";

  // Confident AI-inferred genre tags (only display if 2+ confident tags exist)
  const confidentGenreTags = track.genre_tags && track.genre_tags.length >= 2 ? track.genre_tags : null;

  return (
    <div
      onClick={onCardTap}
      className={cn(
        "group relative flex flex-col p-3 rounded-[4px] border-[1.5px] transition-all cursor-pointer bg-[#041208]",
        isPlaying
          ? "border-[#1F6131] bg-[#1a1a2e]/90 shadow-md"
          : "border-[#47106B] hover:border-[#7424A9] bg-[#041208]/80 hover:bg-[#1a1a2e]/50"
      )}
    >
      {/* Top Main Row: Artwork + Title/Artist/Label + Right BPM & Minimal Confidence Radar */}
      <div className="flex items-center gap-2.5">
        {/* Album Art with Play/Pause Audition Trigger */}
        <div
          onClick={(e) => {
            e.stopPropagation();
            onTapAudition();
          }}
          className="relative w-12 h-12 rounded-[3px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center cursor-pointer shadow-sm group/art"
          title={isPlaying ? "Pause audition" : "Audition full track"}
        >
          {track.coverArt ? (
            <img
              src={track.coverArt}
              alt=""
              className="w-full h-full object-cover transition-transform duration-200 group-hover/art:scale-105"
              referrerPolicy="no-referrer"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#1a1a2e] text-[#A8A8B8]">
              <Disc className="w-6 h-6 stroke-[1.5]" />
            </div>
          )}

          {/* Persistent/Hover Play Overlay */}
          <div
            className={cn(
              "absolute inset-0 flex items-center justify-center transition-all",
              isPlaying
                ? "bg-[#041208]/85 text-white"
                : "bg-black/40 text-white/90 group-hover/art:bg-black/60 group-hover/art:text-white"
            )}
          >
            {isPlaying ? (
              <Pause className="w-5 h-5 fill-current text-white stroke-[1.5]" />
            ) : (
              <Play className="w-5 h-5 fill-current text-white ml-0.5 stroke-[1.5]" />
            )}
          </div>
        </div>

        {/* Track Title, Artist, Label, and Status Badge in Sharp Geometric Sans */}
        <div className="flex-1 min-w-0 pr-1">
          <h4 className="text-[13px] font-bold text-white tracking-tight truncate leading-tight font-sans">
            {track.title}
          </h4>
          <p className="text-[11.5px] text-[#A8A8B8] truncate mt-0.5 font-sans">
            {track.artist}
          </p>
          <div className="flex items-center gap-1.5 mt-0.5">
            <p className="text-[10px] text-[#A8A8B8]/70 truncate font-sans uppercase tracking-wider">
              {track.label || track.label_name || "Underground White"}
            </p>
            {track.track_status && (
              <span className="shrink-0 px-1 py-0.2 text-[8.5px] font-bold uppercase tracking-wider rounded-[2px] bg-[#1F6131]/20 border border-[#1F6131] text-[#2ebd54] font-sans">
                {track.track_status === 'hidden_gem' ? 'Hidden Gem' :
                 track.track_status === 'underground' ? 'Underground' :
                 track.track_status === 'emerging' ? 'Emerging' : 'Mainstream'}
              </span>
            )}
          </div>

          {/* Confident AI-Inferred Genre Tags (Only displayed if high confidence) */}
          {confidentGenreTags && (
            <p className="text-[9.5px] text-[#A8A8B8]/90 font-mono truncate mt-1 tracking-tight">
              {confidentGenreTags.join(', ')}
            </p>
          )}
        </div>

        {/* Right Stats: BPM & Minimalist Confidence Radar Indicator */}
        <div className="flex items-center gap-2 shrink-0">
          {/* BPM */}
          <div className="flex flex-col items-center justify-center min-w-[34px] text-right">
            <span className="text-[13.5px] font-sans font-black text-white leading-none tabular-nums">
              {track.bpm || 128}
            </span>
            <span className="text-[8px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mt-1">
              BPM
            </span>
          </div>

          {/* Minimal Confidence Radar Point (Clean, Minimal, No Big Number) */}
          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#1F6131] text-[#2ebd54] min-w-[42px] justify-center shadow-sm">
            <Radio className="w-3 h-3 text-[#2ebd54] animate-pulse" />
            <span className="text-[9.5px] font-black uppercase tracking-wider font-sans">
              MATCH
            </span>
          </div>
        </div>
      </div>

      {/* Waveform cutting through the full width of the card with no padding */}
      <div className="-mx-3 my-2 w-[calc(100%+24px)] border-y-[1.5px] border-[#47106B]/20 overflow-hidden">
        <WaveformPlayhead
          progress={isPlaying ? auditionProgress : 0}
          isPlaying={isPlaying}
          phase={isPlaying ? auditionPhase : null}
          customPeaks={waveformPeaks}
          height={26}
          barCount={28}
          className="border-none rounded-none bg-[#0a0a14]"
        />
      </div>

      {/* Bottom Row: Intro / Drop / Outro Preview Buttons & Visit Button */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center justify-between gap-1.5 pt-0.5"
      >
        {/* Visit Artist / Label Page Button */}
        <a
          href={visitUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="min-h-[28px] px-2 rounded-[4px] text-[10px] font-sans font-bold uppercase tracking-wider transition-colors cursor-pointer border-[1.5px] border-[#1F6131]/60 bg-[#1F6131]/20 text-[#2ebd54] hover:bg-[#1F6131] hover:text-white flex items-center gap-1"
          title={visitLabel}
        >
          <span>Visit</span>
          <ExternalLink className="w-2.5 h-2.5" />
        </a>

        {/* Audition Segment Buttons */}
        <div className="flex items-center gap-1.5">
          {(['intro', 'drop', 'outro'] as const).map((segment) => {
            const isActivePhase = isPlaying && auditionPhase === segment;
            return (
              <button
                key={segment}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPhase?.(segment);
                }}
                className={cn(
                  "min-h-[28px] px-2.5 rounded-[4px] text-[9.5px] font-sans font-bold uppercase tracking-wider transition-colors cursor-pointer border-[1.5px]",
                  isActivePhase
                    ? "bg-[#47106B] text-white border-[#7424A9] shadow-sm"
                    : "bg-[#041208] text-[#A8A8B8] border-[#47106B]/40 hover:text-white hover:border-[#1F6131] active:bg-[#47106B]"
                )}
                title={`Preview ${segment}`}
              >
                {segment}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
