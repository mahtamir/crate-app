import React, { useState, useEffect } from 'react';
import { Play, Pause, ExternalLink, Disc } from 'lucide-react';
import { Track } from '../types';
import { audioEngine } from '../lib/audioEngine';
import type { TrackSections } from '../lib/audioAnalyzer';
import { WaveformPlayhead } from './WaveformPlayhead';
import { Score } from './ScoreBadges';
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
  // Empty until the real preview audio has been decoded; nothing is drawn from made-up data
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  // Intro/drop/outro measured from the preview's audio energy; null until analyzed
  const [sections, setSections] = useState<TrackSections | null>(null);

  useEffect(() => {
    let isCancelled = false;
    setWaveformPeaks([]);
    setSections(null);
    if (track.previewUrl) {
      audioEngine.getTrackAnalysis(track.previewUrl)
        .then(analysis => {
          if (isCancelled) return;
          if (analysis.waveformPeaks.length > 0) setWaveformPeaks(analysis.waveformPeaks.slice(0, 28));
          setSections(analysis.segments);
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
          {typeof track.artist_follower_count === 'number' && (
            <p
              className="text-[10px] text-[#A8A8B8]/70 truncate mt-0.5 font-sans uppercase tracking-wider"
              title="Artist's fan count on Deezer"
            >
              {track.artist_follower_count.toLocaleString('en-US')} fans on Deezer
            </p>
          )}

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
              {track.bpm}
            </span>
            <span className="text-[8px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mt-1">
              BPM
            </span>
          </div>

          {/* Real scores: sonic closeness, and how much measured data backs it */}
          <div className="flex flex-col gap-1">
            <Score label="Match" value={track.match_score} title={track.match_reasoning} />
            <Score label="Conf" value={track.confidence} title={track.confidence_reasoning} />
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
            const section = sections ? sections[segment] : undefined;
            // Only disabled once analysis has shown the section isn't in the preview
            const isMissing = section === null;
            const title = section
              ? `Preview ${segment}: ${Math.round(section.start)}s–${Math.round(section.start + section.duration)}s of the clip`
              : isMissing
                ? `No ${segment} in this preview`
                : `Preview ${segment}`;
            return (
              <button
                key={segment}
                type="button"
                disabled={isMissing}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPhase?.(segment);
                }}
                className={cn(
                  "min-h-[28px] px-2.5 rounded-[4px] text-[9.5px] font-sans font-bold uppercase tracking-wider transition-colors border-[1.5px]",
                  isMissing
                    ? "bg-[#041208] text-[#A8A8B8]/30 border-[#47106B]/20 line-through cursor-not-allowed"
                    : isActivePhase
                      ? "bg-[#47106B] text-white border-[#7424A9] shadow-sm cursor-pointer"
                      : "bg-[#041208] text-[#A8A8B8] border-[#47106B]/40 hover:text-white hover:border-[#1F6131] active:bg-[#47106B] cursor-pointer"
                )}
                title={title}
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
