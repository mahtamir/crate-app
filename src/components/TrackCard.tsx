import React, { useState, useEffect } from 'react';
import { Play, Pause, Disc, Loader2, VolumeX, ExternalLink } from 'lucide-react';
import { Track, SeedTrackData } from '../types';
import { audioEngine } from '../lib/audioEngine';
import type { TrackSections, BandPeaks } from '../lib/audioAnalyzer';
import { WaveformPlayhead } from './WaveformPlayhead';
import { useSegmentZoom } from '../lib/useSegmentZoom';
import { Score } from './ScoreBadges';
import { MatchVote } from './MatchVote';
import { BookmarkButton } from './BookmarkButton';
import { CopyTrackButton } from './CopyTrackButton';
import { trackToSavedItem } from '../lib/collections';
import { displayArtist } from '../lib/trackDisplay';
import { logTrackEvent } from '../lib/tracking';
import { useHideScores } from '../lib/uiFlags';
import { LabelLink } from './LabelLink';
import { ArtistLink } from './ArtistLink';
import { pitchGap, keyRelation, TONE_DOT } from '../lib/mix';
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
  /** A tap on the waveform: jump there, or start this track from there. */
  onSeek?: (ratio: number) => void;
  /** The searched track, so the card can show how this one mixes with it (tempo gap, key relation). Left out: nothing extra is drawn. */
  against?: { bpm: number; key?: string | null } | null;
  /** The searched track itself, drawn as this same card (comfort mode): a "your search" banner on top, a save button where a match has save and the
   *  not-a-match flag, and nothing about matching. `track` is the seed turned into a Track; its play and seek go through the same handlers as any card. */
  seed?: SeedTrackData | null;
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
  onSeek,
  against,
  seed = null,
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
  // With scores hidden, the save and flag buttons take the score's place at the top right instead of sitting in
  // the bottom row. The score is still on the track (match_score); it is only not drawn.
  const hideScores = useHideScores();
  // The searched track is saved under its real library id (its Track form carries a stand-in id), and it is not a match, so there is no flag.
  const vote = seed ? (
    <BookmarkButton item={trackToSavedItem(track, seed.id, searchQuery)} size="sm" />
  ) : (
    <MatchVote
      item={trackToSavedItem(track, undefined, searchQuery)}
      query={searchQuery}
      artist={track.artist}
      title={track.title}
    />
  );

  // How this track mixes with the searched one: the pitch fader gap and how the keys relate. Display only; ranking is untouched.
  const gap = against ? pitchGap(against.bpm, track.bpm, track.tempo_relation) : null;
  const keyRel = against ? keyRelation(against.key, track.key) : null;

  // Confident AI-inferred genre tags (only display if 2+ confident tags exist)
  const confidentGenreTags = track.genre_tags && track.genre_tags.length >= 2 ? track.genre_tags : null;

  return (
    <div
      onClick={onCardTap}
      className={cn(
        "group relative flex flex-col p-3 md:p-4 md:gap-0.5 rounded-[4px] border-[1.5px] transition-all cursor-pointer bg-[#041208]",
        isPlaying
          ? "border-[#1F6131] bg-[#1a1a2e]/90 shadow-md"
          : seed
            ? "border-[#7424A9] hover:border-[#9b39df] bg-[#13091e]"
            : "border-[#47106B] hover:border-[#7424A9] bg-[#041208]/80 hover:bg-[#1a1a2e]/50"
      )}
    >
      {/* The searched track: say so, the way the old reference header did */}
      {seed && (
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded-[2px] bg-[#7424A9] text-white text-[9px] comfort:text-[10.5px] font-sans font-black uppercase tracking-widest border border-[#9b39df] whitespace-nowrap">
              Your Search
            </span>
            <span className="text-[10px] comfort:text-[11.5px] font-mono font-bold text-[#A8A8B8] uppercase tracking-wider whitespace-nowrap">
              Reference Point
            </span>
          </div>
          {seed.genre_inferred && (
            <span className="text-[9.5px] comfort:text-[10.5px] font-mono text-[#2ebd54] font-bold uppercase truncate max-w-[130px]">
              {seed.genre_inferred}
            </span>
          )}
        </div>
      )}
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
          <h4 className="text-[13px] comfort:text-[14px] md:text-[15px] font-bold text-white tracking-tight truncate leading-tight font-sans">
            {track.title}
          </h4>
          <p className="text-[11.5px] comfort:text-[12px] md:text-[12.5px] text-[#A8A8B8] mt-0.5 font-sans min-w-0">
            <ArtistLink name={artist.name} trackId={seed ? seed.id : track.id} />
          </p>

          {/* Confident AI-Inferred Genre Tags (Only displayed if high confidence) */}
          {confidentGenreTags && (
            <p className="text-[9.5px] comfort:text-[10.5px] text-[#A8A8B8]/90 font-mono truncate mt-1 tracking-tight">
              {confidentGenreTags.join(', ')}
            </p>
          )}

          {/* The searched track with scores showing: the right-hand columns have no room for the label, so it sits under the artist */}
          {seed && !hideScores && track.label && track.label.trim() && (
            <p className="text-[10.5px] comfort:text-[11.5px] font-mono uppercase tracking-wide text-[#c99ee8] mt-0.5 min-w-0">
              <LabelLink label={track.label} />
            </p>
          )}

          {/* Scores hidden: the two numbers DJs mix by (tempo and key) sit under the title, top left, in one quiet line,
              with the record label on the right of that line. A key or label that was not measured is left out, not shown as a dash. */}
          {hideScores && (
            <div className="flex items-center gap-x-2.5 mt-1.5 min-h-[15px] min-w-0 font-sans tabular-nums whitespace-nowrap">
              <span className="text-[12px] comfort:text-[13px] font-black text-white leading-none">
                {track.bpm}
                <span className="ml-1 text-[8px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8]">BPM</span>
                {gap && gap.pct !== 0 && <span className="ml-1 text-[9.5px] comfort:text-[10.5px] font-semibold text-[#A8A8B8]" title={`${gap.text} than your track`}>{gap.short}</span>}
              </span>
              {(track.tempo_relation === 'half' || track.tempo_relation === 'double') && (
                <span
                  className="text-[8px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#c99ee8]"
                  title={`Mixes at ${track.tempo_relation === 'half' ? 'half' : 'double'} time, not at the same tempo`}
                >
                  {track.tempo_relation === 'half' ? '½ time' : '2× time'}
                </span>
              )}
              {track.key && (
                <span className="text-[12px] comfort:text-[13px] font-black text-white leading-none" title={keyRel ? `Key: ${keyRel.label}` : undefined}>
                  {/* Only a key that is risky or clashes gets a dot: on page one about nine in ten mix with yours, so a dot on those said little. */}
                  {keyRel && keyRel.tone !== 'good' && <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle ${TONE_DOT[keyRel.tone]}`} aria-hidden="true" />}
                  {track.key}
                  <span className="ml-1 text-[8px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8]">Key</span>
                </span>
              )}
              {/* The record label, right side of the same line so the card does not grow. A long name is cut with "…"
                  (the full name is the hover title). Nothing is drawn when the label is not known. */}
              {track.label && track.label.trim() && (
                <LabelLink label={track.label} hit="py-3 -my-3 pl-3 pr-2 -mr-2" className="ml-auto min-w-0 text-[10px] comfort:text-[11.5px] font-mono uppercase tracking-wide text-[#2ebd54]" />
              )}
            </div>
          )}
        </div>

        {/* Right Stats: BPM, Key & Match Score. With scores hidden they moved under the title and this block is gone. */}
        {!hideScores && (
        <div className="flex items-center gap-2 shrink-0">
          {/* BPM. A half/double-time match is still a real mix, but not a straight beatmatch - the
              label under the number says which, so no chip means "just beatmatch it". */}
          <div className="flex flex-col items-center justify-center min-w-[34px] comfort:min-w-[36px] text-right">
            <span className="text-[13.5px] comfort:text-[14px] font-sans font-black text-white leading-none tabular-nums">
              {track.bpm}
            </span>
            {track.tempo_relation === 'half' || track.tempo_relation === 'double' ? (
              <span
                className="text-[8px] comfort:text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#c99ee8] mt-1 whitespace-nowrap"
                title={`Mixes at ${track.tempo_relation === 'half' ? 'half' : 'double'} time, not at the same tempo`}
              >
                {track.tempo_relation === 'half' ? '½ time' : '2× time'}
              </span>
            ) : (
              <span className="text-[8px] comfort:text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mt-1">
                BPM
              </span>
            )}
          </div>

          {/* Key, same visual weight as BPM (absent when the key wasn't measured) */}
          {track.key && (
            <div className="flex flex-col items-center justify-center min-w-[34px] comfort:min-w-[36px] text-right">
              <span className="text-[13.5px] comfort:text-[14px] font-sans font-black text-white leading-none tabular-nums">
                {track.key}
              </span>
              <span className="text-[8px] comfort:text-[10.5px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mt-1">
                Key
              </span>
            </div>
          )}

          {/* Match score: sonic closeness to the searched track. */}
          <Score label="Match" value={track.match_score} title={track.match_reasoning} />
        </div>
        )}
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
          onSeek={hasPreview ? onSeek : undefined}
        />
      </div>

      {/* Bottom Row: Copy, Spotify and Save. The intro/drop/outro buttons that sat on the right were
          removed 2026-10-12 - a tap on the waveform above jumps anywhere in the clip instead. */}
      <div
        onClick={(e) => e.stopPropagation()}
        // One row on every card, never wrapped: a wrapped row is what made some cards taller than others.
        className="flex items-center justify-between gap-1.5 pt-0.5"
      >
        {/* Copy + Save */}
        <div className="flex items-center gap-1.5">
          <CopyTrackButton artist={artist.name} title={track.title} trackId={seed ? undefined : track.id} query={searchQuery} variant="card" />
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
          {!hideScores && vote}
        </div>
        {/* Scores hidden: flag and save sit here, under the waveform, on the right, with the "why this matched" text as their hover title. */}
        {hideScores && (
          <div className="flex items-center gap-1.5" title={track.match_reasoning}>
            {vote}
          </div>
        )}
      </div>
    </div>
  );
};
