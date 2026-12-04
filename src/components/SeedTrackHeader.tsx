import React from 'react';
import { Disc, Activity, Play, Pause, Loader2 } from 'lucide-react';
import { SeedTrackData, Track } from '../types';
import { cn } from '../lib/utils';
import { CopyTrackButton } from './CopyTrackButton';
import { LabelLink } from './LabelLink';
import { ArtistLink } from './ArtistLink';

interface SeedTrackHeaderProps {
  seedTrack: SeedTrackData;
  isPlaying?: boolean;
  isLoading?: boolean;
  auditionProgress?: number;
  onTogglePlay?: () => void;
  /** Opens the full-screen detail view for this track - same as tapping any match card. */
  onOpenFullScreen?: () => void;
}

export const SeedTrackHeader: React.FC<SeedTrackHeaderProps> = ({
  seedTrack,
  isPlaying = false,
  isLoading = false,
  onTogglePlay,
  onOpenFullScreen
}) => {
  const hasPreview = !!seedTrack.previewUrl;

  // The artwork toggles audition; tapping anywhere else on the card opens the detail view -
  // same split TrackCard uses, so this behaves consistently with every other track card.
  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onTogglePlay) {
      onTogglePlay();
    }
  };

  return (
    <div
      onClick={onOpenFullScreen}
      className={cn(
        "w-full bg-[#13091e] rounded-[4px] p-3 mb-3 shadow-lg relative overflow-hidden transition-all select-none border-[1.5px]",
        onOpenFullScreen ? "cursor-pointer" : "cursor-default",
        isPlaying ? "border-[#1F6131] bg-[#160d24]" : "border-[#7424A9] hover:border-[#9b39df]"
      )}
    >
      {/* Visual glowing accent */}
      <div className="absolute top-0 right-0 w-28 h-28 bg-[#7424A9]/15 blur-2xl pointer-events-none rounded-full" />
      
      {/* Top Banner Row: Small "YOUR SEARCH" Tag */}
      <div className="flex items-center justify-between mb-2 relative z-10">
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded-[2px] bg-[#7424A9] text-white text-[9px] comfort:text-[10.5px] font-sans font-black uppercase tracking-widest border border-[#9b39df]">
            Your Search
          </span>
          <span className="text-[10px] comfort:text-[11.5px] font-mono font-bold text-[#A8A8B8] uppercase tracking-wider">
            Reference Point
          </span>
        </div>
        {seedTrack.genre_inferred && (
          <span className="text-[9.5px] comfort:text-[10.5px] font-mono text-[#2ebd54] font-bold uppercase truncate max-w-[160px]">
            {seedTrack.genre_inferred}
          </span>
        )}
      </div>

      {/* Main Seed Info Row: Large Cover Artwork with Play/Pause button + Track Title & Artist + Sonic DNA Badges */}
      <div className="flex items-center gap-3 relative z-10">
        {/* Large Album Artwork with Play/Pause Audition Trigger */}
        <div
          onClick={handlePlayClick}
          className="relative w-14 h-14 rounded-[4px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#7424A9] shrink-0 flex items-center justify-center shadow-md cursor-pointer group/seedart"
          title={hasPreview ? (isPlaying ? "Pause reference preview" : "Play reference preview") : "Search Reference Track"}
        >
          {seedTrack.coverArt ? (
            <img
              src={seedTrack.coverArt}
              alt=""
              className="w-full h-full object-cover transition-transform duration-200 group-hover/seedart:scale-105"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#1a1a2e] text-[#A8A8B8]">
              <Disc className="w-7 h-7 stroke-[1.5]" />
            </div>
          )}

          {/* Persistent/Hover Play Overlay on Artwork */}
          <div
            className={cn(
              "absolute inset-0 flex items-center justify-center transition-all",
              isPlaying
                ? "bg-[#041208]/85 text-white"
                : "bg-black/35 text-white/90 group-hover/seedart:bg-black/60 group-hover/seedart:text-white"
            )}
          >
            {isLoading ? (
              <Loader2 className="w-5 h-5 text-white animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current text-white stroke-[1.5]" />
            ) : (
              <Play className="w-5 h-5 fill-current text-white ml-0.5 stroke-[1.5]" />
            )}
          </div>
        </div>

        {/* Artist Name & Track Title */}
        <div className="flex-1 min-w-0 pr-1">
          <h3 className="text-[14px] comfort:text-[15px] font-black text-white tracking-tight truncate uppercase font-sans">
            {seedTrack.title}
          </h3>
          <p className="text-[12px] comfort:text-[13px] text-[#A8A8B8] font-medium font-sans min-w-0">
            <ArtistLink name={seedTrack.artist} trackId={seedTrack.id} />
          </p>
          {/* The record label, in the same purple as on the match cards. Nothing is drawn when it is not known. */}
          {seedTrack.label && seedTrack.label.trim() && (
            <p className="text-[10.5px] comfort:text-[11.5px] font-mono uppercase tracking-wide text-[#c99ee8] mt-0.5 min-w-0">
              <LabelLink label={seedTrack.label} />
            </p>
          )}

          {/* Sonic Dimensions: BPM, Key & Copy */}
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            {/* BPM */}
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#041208] border border-[#47106B] text-[10px] comfort:text-[11.5px] font-mono font-bold text-white">
              <Activity className="w-3 h-3 text-[#1F6131]" />
              <span>{seedTrack.bpm} BPM</span>
            </div>

            {/* Key - shown even when it isn't known, because a search with no key can't be
                checked for harmonic compatibility at all, and silently omitting it made a blind
                search look the same as a fully measured one. */}
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#041208] border border-[#47106B] text-[10px] comfort:text-[11.5px] font-mono font-bold text-[#A8A8B8]">
              {seedTrack.key ? (
                <span>KEY: <strong className="text-white">{seedTrack.key}</strong></span>
              ) : (
                <span title="This track was measured from a 30-second preview, which doesn't detect key. Matches can't be checked for harmonic mixing.">KEY: UNKNOWN</span>
              )}
            </div>


            {/* Copy the searched track itself - the Spotify way out lives on the details screen. */}
            <CopyTrackButton artist={seedTrack.artist} title={seedTrack.title} variant="chip" />
          </div>
        </div>
      </div>
    </div>
  );
};
