import React, { useState, useEffect, useRef } from 'react';
import { ExternalLink, Disc, Volume2, Search, X, Play, Pause, Loader2, VolumeX } from 'lucide-react';
import { Track, SeedTrackData } from '../types';
import { audioEngine } from '../lib/audioEngine';
import type { TrackSections, BandPeaks } from '../lib/audioAnalyzer';
import { WaveformPlayhead } from './WaveformPlayhead';
import { useSegmentZoom } from '../lib/useSegmentZoom';
import { Score } from './ScoreBadges';
import { BookmarkButton } from './BookmarkButton';
import { MatchVote } from './MatchVote';
import { useHideScores } from '../lib/uiFlags';
import { CopyTrackButton } from './CopyTrackButton';
import { LabelLink } from './LabelLink';
import { ArtistLink } from './ArtistLink';
import { MixPanel } from './MixPanel';
import { trackToSavedItem } from '../lib/collections';
import { logTrackEvent } from '../lib/tracking';
import { displayArtist } from '../lib/trackDisplay';
import { cn } from '../lib/utils';

interface FullScreenPlayerProps {
  track: Track | null;
  isOpen: boolean;
  isPlaying: boolean;
  isLoading?: boolean;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onClose: () => void;
  onTogglePlay: () => void;
  onSelectPhase?: (phase: 'intro' | 'drop' | 'outro') => void;
  /** Plays the whole 30-second clip start to finish - the only thing on offer for a clip with no
   *  internal shape, and what the main play button does for every clip. */
  onPlayFullClip?: () => void;
  /** Drag/tap-to-seek on the waveform - only meaningful during continuous (whole-preview) playback. */
  onSeek?: (ratio: number) => void;
  /** Overrides track.id when saving - needed for the transient "now playing seed" track, whose id is a sentinel, not a stable identity. */
  saveId?: string;
  /** The search text active when this opened, if any - attached to the track if saved from here. */
  searchQuery?: string;
  /** Runs a fresh search using this track as the seed - offered when there's no active search to
   *  compare it against (e.g. opened straight from Saved). */
  onFindMatches?: (track: Track) => void;
  /** Sit above the label and artist pages (z-index), for when a track was opened from one of them. */
  elevated?: boolean;
  /** The searched track, when this one is a match for it: the stat grid becomes a comparison with it. */
  against?: SeedTrackData | null;
}

function formatPercent(v: number | undefined): string {
  return typeof v === 'number' ? `${Math.round(v * 100)}%` : '—';
}

/** One cell of the BPM/Key/Energy/Danceability grid - same shape and weight for all four, on purpose. */
const StatTile: React.FC<{ label: string; value: string | number; unit?: string; sub?: string }> = ({ label, value, unit, sub }) => (
  <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-2.5 flex flex-col justify-between min-w-0">
    <span className="text-[9px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">{label}</span>
    <div className="mt-1 flex items-baseline gap-1.5 min-w-0">
      <span className="text-lg font-black tracking-tight text-white tabular-nums font-sans truncate">{value}</span>
      {unit && <span className="text-[11px] text-[#A8A8B8] font-sans shrink-0">{unit}</span>}
      {sub && <span className="text-[11px] text-[#A8A8B8] font-mono ml-auto shrink-0">{sub}</span>}
    </div>
  </div>
);

export const FullScreenPlayer: React.FC<FullScreenPlayerProps> = ({
  track,
  isOpen,
  isPlaying,
  isLoading = false,
  auditionPhase,
  auditionProgress,
  onClose,
  onTogglePlay,
  onPlayFullClip,
  onSelectPhase,
  onSeek,
  saveId,
  searchQuery,
  onFindMatches,
  elevated = false,
  against = null
}) => {
  // Empty until the real preview audio has been decoded
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [bandPeaks, setBandPeaks] = useState<BandPeaks | undefined>(undefined);

  // Sections measured from the preview's audio energy
  const [analysis, setAnalysis] = useState<{ sections: TrackSections; duration: number } | null>(null);
  const [analysisFailed, setAnalysisFailed] = useState(false);

  // iOS-style drag-down-to-dismiss: tracks the current pull distance while dragging from the header.
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);
  // Must sit with the other hooks, above the early return below. True when the server hides match scores.
  const hideScores = useHideScores();
  const DISMISS_THRESHOLD = 110;

  useEffect(() => {
    let isCancelled = false;
    setWaveformPeaks([]);
    setBandPeaks(undefined);
    setAnalysis(null);
    setAnalysisFailed(false);
    if (track?.previewUrl) {
      audioEngine.getTrackAnalysis(track.previewUrl)
        .then(result => {
          if (isCancelled) return;
          setWaveformPeaks(result.waveformPeaks);
          if (result.bandPeaks) setBandPeaks(result.bandPeaks);
          setAnalysis({ sections: result.segments, duration: result.duration });
        })
        .catch(() => {
          if (!isCancelled) setAnalysisFailed(true);
        });
    }
    return () => {
      isCancelled = true;
    };
  }, [track?.previewUrl, track?.artist, track?.title]);

  useEffect(() => {
    if (!isOpen) {
      setDragY(0);
      setIsDragging(false);
      dragStartY.current = null;
    }
  }, [isOpen]);

  // Esc closes it, which is what a keyboard reaches for first.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const handleDragStart = (clientY: number) => {
    dragStartY.current = clientY;
    setIsDragging(true);
  };

  // Mouse drag-to-dismiss. It must leave presses on a button or link alone: capturing the pointer sends
  // the following click to this zone instead of the button, so on a desktop the Copy icon (which sits
  // inside the title zone), and anything else inside a drag zone, never received its click. A finger
  // never hit this because touch uses the touch handlers above, not pointer capture.
  const handlePointerDragStart = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [role="button"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    handleDragStart(e.clientY);
  };

  const handleDragMove = (clientY: number) => {
    if (dragStartY.current === null) return;
    const delta = clientY - dragStartY.current;
    if (delta > 0) setDragY(delta);
  };

  const handleDragEnd = () => {
    dragStartY.current = null;
    setIsDragging(false);
    if (dragY > DISMISS_THRESHOLD) {
      onClose();
    }
    setDragY(0);
  };

  const { peaks: zoomedPeaks, bandPeaks: zoomedBandPeaks } = useSegmentZoom(
    track?.previewUrl, analysis?.sections ?? null, isPlaying ? auditionPhase : null, 150
  );

  if (!isOpen || !track) return null;

  const visitUrl = track.spotify_url || track.full_track_url || `https://open.spotify.com/search/${encodeURIComponent(`${track.artist} ${track.title}`)}`;
  const visitLabel = "Full song on Spotify";

  const confidentGenreTags = track.genre_tags && track.genre_tags.length >= 2 ? track.genre_tags : null;
  const artist = displayArtist(track.artist, track.title);
  const saveItem = trackToSavedItem(track, saveId, searchQuery);
  // Some tracks genuinely have no preview clip licensed on the source catalog - shown upfront
  // instead of only failing with a toast after someone taps play.
  const hasPreview = !!track.previewUrl;
  // The seed/reference track IS the active search - offering to "search for matches" on it would
  // just re-run the exact same search and look like nothing happened.
  const isActiveSeed = track.id === 'seed-track-reference';
  // A single's own "album" title is usually just the track title itself - if they don't match,
  // this is a genuine album/EP release worth naming.
  const albumInfo = track.album_title
    ? track.album_title.trim().toLowerCase() === track.title.trim().toLowerCase()
      ? 'Single Release'
      : `From: ${track.album_title}`
    : null;

  return (
    <div
      className={cn(
        "fixed inset-0 flex flex-col justify-between bg-[#041208] text-white overflow-y-auto overscroll-none",
        elevated ? "z-[70]" : "z-50",
        !isDragging && "transition-transform duration-200 animate-in slide-in-from-bottom"
      )}
      style={{
        paddingTop: 'env(safe-area-inset-top, 16px)',
        paddingBottom: 'env(safe-area-inset-bottom, 24px)',
        transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
        opacity: dragY > 0 ? Math.max(0.5, 1 - dragY / 400) : 1,
      }}
    >
      {/* Drag handle: swipe down anywhere on this grip or the header to dismiss, like an iOS sheet */}
      <div
        className="w-full flex justify-center pt-3 pb-2.5 shrink-0 cursor-grab active:cursor-grabbing touch-none"
        onTouchStart={(e) => handleDragStart(e.touches[0].clientY)}
        onTouchMove={(e) => handleDragMove(e.touches[0].clientY)}
        onTouchEnd={handleDragEnd}
        onPointerDown={handlePointerDragStart}
        onPointerMove={(e) => isDragging && handleDragMove(e.clientY)}
        onPointerUp={handleDragEnd}
      >
        <div className="w-12 h-1.5 rounded-full bg-[#7424A9]" />
      </div>

      {/* Top Bar with Dismiss and Visit Action */}
      <div
        className="flex items-center justify-between px-4 py-3 shrink-0 select-none border-b-[1.5px] border-[#47106B]/30 touch-none"
        onTouchStart={(e) => handleDragStart(e.touches[0].clientY)}
        onTouchMove={(e) => handleDragMove(e.touches[0].clientY)}
        onTouchEnd={handleDragEnd}
        onPointerDown={handlePointerDragStart}
        onPointerMove={(e) => isDragging && handleDragMove(e.clientY)}
        onPointerUp={handleDragEnd}
      >
        <div
          className="text-left"
          onTouchStart={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {onFindMatches && !isActiveSeed && (
            <button
              type="button"
              onClick={() => onFindMatches(track)}
              className="flex items-center gap-1.5 px-2 py-1 rounded-[2px] bg-[#7424A9] text-white text-[9px] font-sans font-black uppercase tracking-widest border border-[#9b39df] hover:bg-[#9b39df] transition-colors"
              aria-label="Search for matches based on this track"
              title="Search for matches based on this track"
            >
              <Search className="w-3 h-3" />
              <span>Search For Matches</span>
            </button>
          )}
        </div>

        <div
          className="flex items-center gap-2"
          onTouchStart={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Dragging the sheet down is natural with a thumb and awkward with a mouse, so the way out
              is also a plain button. Shown everywhere: on a phone it sits beside the drag handle
              rather than replacing it. */}
          <button
            type="button"
            onClick={onClose}
            className="h-11 w-11 shrink-0 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] flex items-center justify-center hover:text-white hover:border-[#7424A9] hover:bg-[#47106B]/30 transition-colors order-last"
            title="Close (Esc)"
            aria-label="Close this track"
          >
            <X className="w-4 h-4" />
          </button>
          {/* The searched track has no match score to sit under, so its save stays up here. Every
              match votes inside the score box instead, where the question "is this a match" belongs. */}
          {isActiveSeed && <BookmarkButton item={saveItem} size="md" />}
          {/* The one place a Spotify link survives: a quiet way out to the full song, not a button
              competing with Copy. Still a 44px target so it's tappable on a phone. */}
          <a
            href={visitUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => logTrackEvent('spotify_exit', track.id)}
            className="h-11 shrink-0 rounded-[4px] border-[1.5px] border-[#47106B] px-3 text-[#A8A8B8] flex items-center justify-center gap-1.5 hover:text-[#2ebd54] hover:border-[#1F6131] transition-colors"
            title={visitLabel}
            aria-label={visitLabel}
          >
            <ExternalLink className="w-4 h-4" />
            <span className="text-[10px] font-sans font-bold uppercase tracking-wider">Spotify</span>
          </a>
        </div>
      </div>

      {/* Main Container */}
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-2 max-w-md mx-auto w-full">
        {/* Artwork + title area is also a drag-to-dismiss zone, with extra padding as a bigger touch
            target - covers most of the upper screen, not just the thin header, without swallowing
            taps on the buttons/waveform/scrubber below. */}
        <div
          className="flex flex-col items-center w-full py-2 touch-none cursor-grab active:cursor-grabbing"
          onTouchStart={(e) => handleDragStart(e.touches[0].clientY)}
          onTouchMove={(e) => handleDragMove(e.touches[0].clientY)}
          onTouchEnd={handleDragEnd}
          onPointerDown={handlePointerDragStart}
          onPointerMove={(e) => isDragging && handleDragMove(e.clientY)}
          onPointerUp={handleDragEnd}
        >
        {/* Album Artwork with Neon Violet Border */}
        <div className="relative w-40 h-40 max-w-[46vw] max-h-[46vw] rounded-[6px] overflow-hidden bg-[#1a1a2e] border-[2px] border-[#47106B] shadow-2xl flex items-center justify-center shrink-0">
          {track.coverArt ? (
            <img
              src={track.coverArt}
              alt=""
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <Disc className="w-16 h-16 text-[#A8A8B8] animate-spin-slow stroke-[2]" />
          )}

          {/* Phase Badge on Cover */}
          {isPlaying && auditionPhase && (
            <div className="absolute bottom-2.5 left-2.5 bg-[#041208]/95 px-2.5 py-1 rounded-[3px] border-[1.5px] border-[#47106B] flex items-center gap-1.5 text-[10px] font-sans font-bold uppercase tracking-wider text-white">
              <Volume2 className="w-3.5 h-3.5 text-[#1F6131]" />
              <span>{auditionPhase} phase</span>
            </div>
          )}
        </div>

        {/* Track Title, Artist, Label & Confident Genre Tags */}
        <div className="text-center w-full mt-3 px-1">
          <h2 className="text-lg font-black text-white tracking-tight truncate font-sans uppercase">
            {track.title}
          </h2>
          <div className="flex items-center justify-center gap-2 mt-1 min-w-0">
            <CopyTrackButton artist={artist.name} title={track.title} trackId={track.id} query={searchQuery} variant="icon" />
            <p className="text-[13px] text-[#A8A8B8] font-medium font-sans min-w-0">
              <ArtistLink name={artist.name} trackId={isActiveSeed ? saveId : track.id} />
            </p>
          </div>
          {(track.label || track.catalog_number) && (
            <p className="text-[11.5px] mt-1 font-mono uppercase tracking-wide text-[#c99ee8] min-w-0">
              {track.label && <LabelLink label={track.label} />}{track.catalog_number ? <span className="text-[#A8A8B8]/70">{track.label ? ' • ' : ''}{track.catalog_number}</span> : null}
            </p>
          )}
          {confidentGenreTags && (
            <p className="text-[11px] text-[#A8A8B8] font-mono mt-1 tracking-tight">
              {confidentGenreTags.join(', ')}
            </p>
          )}
        </div>
        </div>

        {/* Play/pause and the waveform, right under the title so they are on screen without scrolling. Tap anywhere on the
            waveform to play from there. (The intro/drop/outro buttons and the coloured strip marking those sections were
            removed 2026-10-12: they named parts of the clip by guess, and a tap reaches any part of it directly.) */}
        <div className="w-full mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!hasPreview}
            aria-label={!hasPreview ? 'No preview available' : isPlaying ? 'Pause' : 'Play'}
            title={!hasPreview ? 'No preview available for this track' : isPlaying ? 'Pause' : 'Play the preview'}
            className={cn(
              'h-10 w-10 shrink-0 rounded-full border-[1.5px] flex items-center justify-center transition-colors',
              hasPreview
                ? 'border-[#2ebd54]/70 bg-[#1F6131]/15 text-[#2ebd54] hover:bg-[#2ebd54] hover:text-black cursor-pointer'
                : 'border-[#47106B]/60 text-[#A8A8B8]/60 cursor-default'
            )}
          >
            {!hasPreview ? (
              <VolumeX className="w-4 h-4 stroke-[1.75]" />
            ) : isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 fill-current stroke-[1.5]" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5 stroke-[1.5]" />
            )}
          </button>
          <div className="flex-1 min-w-0">
            {(() => {
              const activeSection = isPlaying && auditionPhase && analysis ? analysis.sections[auditionPhase] : null;
              const fmt = (s: number) => `0:${String(Math.round(s)).padStart(2, '0')}`;
              return (
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#A8A8B8] mb-1 px-0.5">
                  <span>{activeSection ? fmt(activeSection.start) : '0:00'}</span>
                  <span className="text-[#1F6131] font-bold truncate">
                    {activeSection ? `${auditionPhase!.toUpperCase()} ZOOMED` : analysisFailed ? 'AUDIO NOT ANALYZED' : hasPreview ? 'TAP ANYWHERE TO PLAY' : 'PREVIEW WAVEFORM'}
                  </span>
                  <span>{activeSection ? fmt(activeSection.start + activeSection.duration) : analysis ? fmt(analysis.duration) : ''}</span>
                </div>
              );
            })()}
            <WaveformPlayhead
              progress={auditionProgress}
              isPlaying={isPlaying}
              phase={auditionPhase}
              customPeaks={zoomedPeaks ?? waveformPeaks}
              bandPeaks={zoomedBandPeaks ?? bandPeaks}
              height={44}
              barCount={110}
              onSeek={hasPreview ? onSeek : undefined}
            />
          </div>
        </div>

        {/* Context: match score, or why this track is being viewed at all */}
        <div className="w-full mt-3">
          {typeof track.match_score === 'number' && hideScores ? (
            // Score hidden: just the save and flag buttons (the score itself stays on the track, unshown).
            !isActiveSeed && saveItem ? (
              <div className="flex items-center justify-between gap-3 bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 py-2.5 w-full" title={track.match_reasoning}>
                <span className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8]">
                  Your call
                </span>
                <div className="flex items-center gap-2.5">
                  <MatchVote item={saveItem} query={searchQuery} artist={track.artist} title={track.title} size="md" />
                </div>
              </div>
            ) : null
          ) : typeof track.match_score === 'number' ? (
            <div className="flex items-stretch gap-2">
              {/* Crate says it is a match; this asks whether you agree. Framed like the score beside
                  it on purpose - two verdicts on the same track, side by side. */}
              {!isActiveSeed && saveItem && (
                <div className="flex items-center gap-2 bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[3px] px-2.5 py-1.5 shrink-0">
                  <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8]">
                    You
                  </span>
                  <MatchVote item={saveItem} query={searchQuery} artist={track.artist} title={track.title} />
                </div>
              )}
              <div className="flex-1 min-w-0 flex">
                <div className="w-full">
                  <Score size="md" label="Match" value={track.match_score} title={track.match_reasoning} />
                </div>
              </div>
            </div>
          ) : track.savedFromQuery ? (
            <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-2.5 flex flex-col justify-center gap-0.5 min-w-0">
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">
                Saved via search
              </span>
              <span className="text-[11.5px] text-[#c99ee8] truncate font-sans" title={track.savedFromQuery}>
                {track.savedFromQuery}
              </span>
            </div>
          ) : !isActiveSeed && saveItem ? (
            // Opened from somewhere with no match to agree or disagree with (an artist page, a
            // label page, Surprise Me) - no score to compare means no flag either, but losing the
            // ability to save here entirely was a real bug: this is the only thing between finding
            // a track and never being able to keep it.
            <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">
                No active search to compare
              </span>
              <BookmarkButton item={saveItem} size="md" />
            </div>
          ) : (
            <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-2.5 flex items-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">
                No active search to compare
              </span>
            </div>
          )}
        </div>

        {/* With a searched track to compare with: how this one mixes with it. Otherwise the plain four numbers matching runs on. */}
        {against && !isActiveSeed ? (
          <MixPanel track={track} against={against} />
        ) : (
          <div className="grid grid-cols-2 gap-2.5 w-full mt-2.5 mb-2.5">
            <StatTile label="Tempo" value={track.bpm} unit="BPM" />
            <StatTile label="Key" value={track.key_name ?? '—'} sub={track.key} />
            <StatTile label="Energy" value={formatPercent(track.energy)} />
            <StatTile label="Danceability" value={formatPercent(track.danceability)} />
          </div>
        )}

        {/* Secondary metadata: quieter than the grid above on purpose - useful context, not the headline */}
        {(track.valence !== undefined || track.loudness !== undefined || albumInfo) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 w-full mt-2 mb-2.5 px-0.5">
            {track.valence !== undefined && !(against && !isActiveSeed) && (
              <span className="text-[10px] font-sans text-[#A8A8B8]">
                Valence <strong className="text-white font-bold">{formatPercent(track.valence)}</strong>
              </span>
            )}
            {track.loudness !== undefined && (
              <span className="text-[10px] font-sans text-[#A8A8B8]">
                Loudness <strong className="text-white font-bold">{track.loudness.toFixed(1)} dB</strong>
              </span>
            )}
            {albumInfo && (
              <span className="text-[10px] font-sans text-[#A8A8B8] truncate max-w-full" title={albumInfo}>
                {albumInfo}
              </span>
            )}
          </div>
        )}
      </div>

    </div>
  );
};
