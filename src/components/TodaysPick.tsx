import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Disc, Play, Pause, Loader2, VolumeX } from 'lucide-react';
import type { Track } from '../types';
import { displayArtist } from '../lib/trackDisplay';
import { trackToSavedItem, toggleSaved, useIsSaved } from '../lib/collections';
import { currentDeviceId } from '../lib/savedPush';
import { KitHeart, KitHeartFilled } from './KitIcons';
import { cn } from '../lib/utils';

const PICK_QUERY = "Mahta's pick";

interface TodaysPickProps {
  playingTrackId: string | null;
  loadingTrackId: string | null;
  auditionProgress: number;
  onToggleAudition: (track: Track) => void;
  onOpenFullScreen: (track: Track) => void;
}

/**
 * CRATE_NEW_HOME only. Mahta's own pick, a slim banner that appears at the top of home now and then (it shows only while she has one set, for
 * 24 hours): a header with her peeking cat and "Mahta's pick", a thin line, then the cover (its play button plays right here), "Artist - Title" with her note
 * (a short comment, two lines at most), and the heart with its small count at the right end. The heart is the one save. A tap anywhere else opens the track's own page,
 * where everything else about it is. Not a seed, just an offer. Reads /api/daily-pick, which already returns null once it is past 24h, so
 * this renders nothing and needs no expiry logic of its own.
 *
 * The count under the heart comes from the server (engine/pickLikes.ts): a base number for the day plus other people's saves, not counting
 * this device's own. This device's own save is added here, so it moves the moment the heart is tapped.
 */
export const TodaysPick: React.FC<TodaysPickProps> = ({
  playingTrackId, loadingTrackId, auditionProgress, onToggleAudition, onOpenFullScreen,
}) => {
  const [pick, setPick] = useState<{ track: Track; note: string | null; likes: number } | null>(null);
  // Before the early return below, like every hook.
  const saved = useIsSaved(pick?.track.id);

  useEffect(() => {
    const deviceId = currentDeviceId();
    axios.get('/api/daily-pick', { params: deviceId ? { deviceId } : {} }).then((res) => {
      const p = res.data?.pick;
      if (p?.track) setPick({ track: p.track, note: (p.note ?? '').trim() || null, likes: typeof p.likes === 'number' ? p.likes : 0 });
    }).catch(() => {});
  }, []);

  if (!pick) return null;
  const { track, note } = pick;
  const artist = displayArtist(track.artist, track.title);
  const hasPreview = !!track.previewUrl;
  const isPlaying = playingTrackId === track.id;
  const isLoading = loadingTrackId === track.id;
  const item = trackToSavedItem(track, undefined, PICK_QUERY);
  const count = pick.likes + (saved ? 1 : 0);

  return (
    <div
      data-home="pick"
      onClick={() => onOpenFullScreen(track)}
      className={cn(
        'relative w-full rounded-[4px] border-[1.5px] bg-[#041208] cursor-pointer transition-colors overflow-hidden',
        isPlaying ? 'border-[#2ebd54]' : 'border-[#1F6131] hover:border-[#2ebd54]/70'
      )}
    >
      {/* Header: her cat and the name, a thin line under it */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-[#1F6131]/50">
        <img src="/kit/cat-peek.svg" alt="" className="h-[17px] w-[29px] shrink-0" />
        <span className="text-[10px] font-sans font-black uppercase tracking-[0.18em] text-[#A8A8B8]">Mahta's pick</span>
      </div>

      {/* Body: cover with play, the song and her note, then the heart with its small count at the right end */}
      <div className="flex items-center gap-2.5 px-3 py-3">
        <div
          onClick={(e) => { e.stopPropagation(); if (hasPreview) onToggleAudition(track); }}
          className={cn('relative w-14 h-14 rounded-[3px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center', hasPreview ? 'cursor-pointer' : 'cursor-default')}
          title={!hasPreview ? 'No preview available for this track' : isPlaying ? 'Pause audition' : 'Audition full track'}
        >
          {track.coverArt
            ? <img src={track.coverArt} alt="" className={cn('w-full h-full object-cover', !hasPreview && 'opacity-50 grayscale')} referrerPolicy="no-referrer" loading="lazy" />
            : <Disc className="w-6 h-6 text-[#A8A8B8] stroke-[1.5]" />}
          <div className={cn('absolute inset-0 flex items-center justify-center', !hasPreview ? 'bg-black/50 text-white/60' : isPlaying ? 'bg-[#041208]/85 text-white' : 'bg-black/40 text-white/90 hover:bg-black/60')}>
            {!hasPreview ? <VolumeX className="w-5 h-5 stroke-[1.5]" />
              : isLoading ? <Loader2 className="w-5 h-5 animate-spin" />
              : isPlaying ? <Pause className="w-5 h-5 fill-current stroke-[1.5]" />
              : <Play className="w-5 h-5 fill-current ml-0.5 stroke-[1.5]" />}
          </div>
        </div>


        <div className="flex-1 min-w-0">
          <h4 className="text-[14px] font-bold text-white tracking-tight leading-tight font-sans break-words">
            {artist.name} <span className="text-[#A8A8B8] font-medium">–</span> {track.title}
          </h4>
          {note && <p className="mt-1 text-[12px] leading-snug font-sans italic text-white/65 break-words line-clamp-2">{note}</p>}
        </div>

        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); if (item) toggleSaved(item); }}
          className="shrink-0 w-8 py-2 -my-2 -mr-1 flex flex-col items-center gap-0.5 text-crate-pink cursor-pointer hover:opacity-80 transition-opacity"
          title={saved ? 'Saved' : 'Save track'}
          aria-label={saved ? 'Remove from Saved' : 'Save track'}
          aria-pressed={saved}
        >
          {saved ? <KitHeartFilled className="w-[22px] h-[22px]" /> : <KitHeart className="w-[22px] h-[22px]" />}
          <span data-home="pick-likes" className="text-[10px] leading-none font-sans font-semibold tabular-nums text-[#A8A8B8]/80">{count}</span>
        </button>
      </div>

      {/* A thin line fills along the bottom edge while it plays */}
      {isPlaying && <div className="absolute left-0 bottom-0 h-[2px] bg-[#2ebd54]" style={{ width: `${Math.round(Math.max(0, Math.min(1, auditionProgress)) * 100)}%` }} />}
    </div>
  );
};
