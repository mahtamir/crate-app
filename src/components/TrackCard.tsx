import React, { useState, useEffect } from 'react';
import { Play, Pause, Disc, Loader2, VolumeX, ExternalLink } from 'lucide-react';
import { Track } from '../types';
import { audioEngine } from '../lib/audioEngine';
import type { TrackSections, BandPeaks } from '../lib/audioAnalyzer';
import { WaveformPlayhead } from './WaveformPlayhead';
import { useSegmentZoom } from '../lib/useSegmentZoom';
import { Score } from './ScoreBadges';
import { MatchVote } from './MatchVote';
import { CopyTrackButton } from './CopyTrackButton';
import { trackToSavedItem } from '../lib/collections';
import { displayArtist } from '../lib/trackDisplay';
import { logTrackEvent } from '../lib/tracking';
import { missingSectionLabel, missingSectionNote } from '../lib/sectionNote';
import { cn } from '../lib/utils';

interface TrackCardProps {
  track: Track;
  searchQuery?: string;
  isPlaying: boolean;
  isLoading?: boolean;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onTapAudition: () => void;
  onCardTap: () => void;
  onSelectPhase?: (phase: 'intro' | 'drop' | 'outro') => void;
}

export const TrackCard: React.FC<TrackCardProps> = ({
  track,
  searchQuery,
  isPlaying,
  isLoading = false,
  auditionPhase,
  auditionProgress,
  onTapAudition,
  onCardTap,
  onSelectPhase,
}) => {
  // Dynamic waveform calculation
  // Empty until the real preview audio has been decoded; nothing is drawn from made-up data
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [bandPeaks, setBandPeaks] = useState<BandPeaks | undefined>(undefined);
  // Intro/drop/outro measured from the preview's audio energy; null until analyzed
  const [sections, setSections] = useState<TrackSections | null>(null);

  useEffect(() => {
    let isCancelled = false;
    setWaveformPeaks([]);
    setBandPeaks(undefined);
    setSections(null);
    if (track.previewUrl) {
      audioEngine.getTrackAnalysis(track.previewUrl)
        .then(analysis => {
          if (isCancelled) return;
          if (analysis.waveformPeaks.length > 0) setWaveformPeaks(analysis.waveformPeaks);
          if (analysis.bandPeaks) setBandPeaks(analysis.bandPeaks);
          setSections(analysis.segments);
        })
        .catch(() => {});
    }
    return () => {
      isCancelled = true;
    };
  }, [track.previewUrl, track.artist, track.title]);

  const { peaks: zoomedPeaks, bandPeaks: zoomedBandPeaks } = useSegmentZoom(
    track.previewUrl, sections, isPlaying ? auditionPhase : null, 110
  );

  const artist = displayArtist(track.artist, track.title);
  // Some tracks genuinely have no preview clip licensed on the source catalog - shown upfront
  // instead of only failing with a toast after someone taps play.
  const hasPreview = !!track.previewUrl;

  // Confident AI-inferred genre tags (only display if 2+ confident tags exist)
  const confidentGenreTags = track.genre_tags && track.genre_tags.length >= 2 ? track.genre_tags : null;

  return (
    <div
      onClick={onCardTap}
      className={cn(
        "group relative flex flex-col p-3 md:p-4 md:gap-0.5 rounded-[4px] border-[1.5px] transition-all cursor-pointer bg-[#041208]",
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
            if (hasPreview) onTapAudition();
          }}
          className={cn(
            "relative w-12 h-12 rounded-[3px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center shadow-sm group/art",
            hasPreview ? "cursor-pointer" : "cursor-default"
          )}
          title={!hasPreview ? "No preview available for this track" : isPlaying ? "Pause audition" : "Audition full track"}
        >
          {track.coverArt ? (
            <img
              src={track.coverArt}
              alt=""
              className={cn(
                "w-full h-full object-cover transition-transform duration-200",
                hasPreview && "group-hover/art:scale-105",
                !hasPreview && "opacity-50 grayscale"
              )}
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
              !hasPreview
                ? "bg-black/50 text-white/60"
                : isPlaying
                  ? "bg-[#041208]/85 text-white"
                  : "bg-black/40 text-white/90 group-hover/art:bg-black/60 group-hover/art:text-white"
            )}
          >
            {!hasPreview ? (
              <VolumeX className="w-5 h-5 stroke-[1.5]" />
            ) : isLoading ? (
              <Loader2 className="w-5 h-5 text-white animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current text-white stroke-[1.5]" />
            ) : (
              <Play className="w-5 h-5 fill-current text-white ml-0.5 stroke-[1.5]" />
            )}
          </div>
        </div>

        {/* Track Title, Artist, Label, and Status Badge in Sharp Geometric Sans */}
        <div className="flex-1 min-w-0 pr-1">
          <h4 className="text-[13px] md:text-[15px] font-bold text-white tracking-tight truncate leading-tight font-sans">
            {track.title}
          </h4>
          <p className="text-[11.5px] md:text-[12.5px] text-[#A8A8B8] truncate mt-0.5 font-sans">
            {artist.name}
          </p>

          {/* Confident AI-Inferred Genre Tags (Only displayed if high confidence) */}
          {confidentGenreTags && (
            <p className="text-[9.5px] text-[#A8A8B8]/90 font-mono truncate mt-1 tracking-tight">
              {confidentGenreTags.join(', ')}
            </p>
          )}
        </div>

        {/* Right Stats: BPM, Key & Match Score */}
        <div className="flex items-center gap-2 shrink-0">
          {/* BPM. A half/double-time match is still a real mix, but not a straight beatmatch - the
              label under the number says which, so no chip means "just beatmatch it". */}
          <div className="flex flex-col items-center justify-center min-w-[34px] text-right">
            <span className="text-[13.5px] font-sans font-black text-white leading-none tabular-nums">
              {track.bpm}
            </span>
            {track.tempo_relation === 'half' || track.tempo_relation === 'double' ? (
              <span
                className="text-[8px] font-sans font-bold uppercase tracking-wider text-[#c99ee8] mt-1 whitespace-nowrap"
                title={`Mixes at ${track.tempo_relation === 'half' ? 'half' : 'double'} time, not at the same tempo`}
              >
                {track.tempo_relation === 'half' ? '½ time' : '2× time'}
              </span>
            ) : (
              <span className="text-[8px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mt-1">
                BPM
              </span>
            )}
          </div>

          {/* Key, same visual weight as BPM (absent when the key wasn't measured) */}
          {track.key && (
            <div className="flex flex-col items-center justify-center min-w-[34px] text-right">
              <span className="text-[13.5px] font-sans font-black text-white leading-none tabular-nums">
                {track.key}
              </span>
              <span className="text-[8px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mt-1">
                Key
              </span>
            </div>
          )}

          {/* Match score: sonic closeness to the searched track */}
          <Score label="Match" value={track.match_score} title={track.match_reasoning} />
        </div>
      </div>

      {/* Waveform cutting through the full width of the card with no padding */}
      <div className="-mx-3 md:-mx-4 my-2 md:my-2.5 w-[calc(100%+24px)] md:w-[calc(100%+32px)] border-y-[1.5px] border-[#47106B]/20 overflow-hidden">
        <WaveformPlayhead
          progress={isPlaying ? auditionProgress : 0}
          isPlaying={isPlaying}
          phase={isPlaying ? auditionPhase : null}
          customPeaks={zoomedPeaks ?? waveformPeaks}
          bandPeaks={zoomedBandPeaks ?? bandPeaks}
          height={26}
          barCount={110}
          className="border-none rounded-none bg-[#0a0a14]"
        />
      </div>

      {/* Bottom Row: Intro / Drop / Outro Preview Buttons & Copy Button */}
      <div
        onClick={(e) => e.stopPropagation()}
        // Wraps because the Spotify link made this row a button too wide on a phone: a card whose
        // outro is missing says "NO OUTRO" rather than "OUTRO", and that one extra word pushed the
        // last button off the screen edge. Wrapping drops the section buttons to their own line
        // instead of cutting one in half.
        className="flex flex-wrap items-center justify-between gap-1.5 gap-y-2 pt-0.5"
      >
        {/* Copy + Save */}
        <div className="flex items-center gap-1.5">
          <CopyTrackButton artist={artist.name} title={track.title} trackId={track.id} query={searchQuery} variant="card" />
          {/* Straight to Spotify from the list, next to COPY: the two ways to leave with the track.
              Desktop only. On a phone this row is already full, and a fourth button pushed the last
              section button off the screen edge - the phone keeps Spotify where it was, in the track's
              own screen. The server always sends a usable link (the recording when it knows it, an
              artist-and-title search when it doesn't), so it is never a dead end. */}
          {track.spotify_url && (
            <a
              href={track.spotify_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.stopPropagation();
                logTrackEvent('spotify_exit', JSON.stringify({ q: searchQuery.slice(0, 60), artist: track.artist.slice(0, 50), title: track.title.slice(0, 60) }));
              }}
              title="Open on Spotify"
              aria-label={`Open ${track.title} on Spotify`}
              className="min-h-[28px] px-2 hidden md:flex items-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white hover:border-[#47106B] transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 stroke-[1.75]" />
            </a>
          )}
          <MatchVote
            item={trackToSavedItem(track, undefined, searchQuery)}
            query={searchQuery}
            artist={track.artist}
            title={track.title}
          />
        </div>

        {/* Audition Segment Buttons */}
        <div className="flex items-center gap-1.5">
          {(['intro', 'drop', 'outro'] as const).map((segment) => {
            const isActivePhase = isPlaying && auditionPhase === segment;
            const section = sections ? sections[segment] : undefined;
            // Only disabled once analysis has shown the section isn't in the preview
            const sectionMissing = section === null;
            const isDisabled = !hasPreview || sectionMissing;
            // A missing intro/outro just means the loudest part starts right away or runs to the
            // end — expected for a short, punchy clip, not a broken button. The note under the row says so.
            const label = !hasPreview ? 'No preview' : sectionMissing ? missingSectionLabel(segment) : segment;
            const title = !hasPreview
              ? "No preview available for this track"
              : section
                ? `Preview ${segment}: ${Math.round(section.start)}s–${Math.round(section.start + section.duration)}s of the clip`
                : sectionMissing
                  ? segment === 'intro'
                    ? "No intro: this preview's loudest part starts right away"
                    : "No outro: this preview's loudest part runs to the end"
                  : `Preview ${segment}`;
            return (
              <button
                key={segment}
                type="button"
                disabled={isDisabled}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPhase?.(segment);
                }}
                className={cn(
                  "min-h-[28px] px-2.5 rounded-[4px] text-[9.5px] font-sans font-bold uppercase tracking-wider transition-colors border-[1.5px] whitespace-nowrap",
                  isDisabled
                    ? "bg-[#041208] text-[#A8A8B8]/60 border-[#47106B]/20 cursor-default"
                    : isActivePhase
                      ? "bg-[#47106B] text-white border-[#7424A9] shadow-sm cursor-pointer"
                      : "bg-[#041208] text-[#A8A8B8] border-[#47106B]/40 hover:text-white hover:border-[#1F6131] active:bg-[#47106B] cursor-pointer"
                )}
                title={title}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {hasPreview && missingSectionNote(sections) && (
        <p className="text-[9.5px] text-[#A8A8B8]/80 font-sans mt-1.5 leading-snug">{missingSectionNote(sections)}</p>
      )}
    </div>
  );
};
