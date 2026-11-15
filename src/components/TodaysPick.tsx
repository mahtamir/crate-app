import React, { useEffect, useState } from 'react';
import axios from 'axios';
import type { Track } from '../types';
import { TrackCard } from './TrackCard';

const PICK_QUERY = "Mahta's pick";

interface TodaysPickProps {
  playingTrackId: string | null;
  loadingTrackId: string | null;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onToggleAudition: (track: Track) => void;
  onOpenFullScreen: (track: Track) => void;
  onSeekTrack?: (track: Track, ratio: number) => void;
}

/**
 * CRATE_NEW_HOME only. Mahta's own pick, on home as the same card as every other track (TrackCard): cover with a play button that plays
 * right here, title, artist, tempo, key, label, the waveform, Copy and Save - and a tap anywhere else on the card opens the track's own page.
 * Above it: "Mahta's pick" and her note, in full, when she wrote one. Not a seed, just an offer. Reads /api/daily-pick, which already returns
 * null once it is past 24h, so this renders nothing and needs no expiry logic of its own.
 */
export const TodaysPick: React.FC<TodaysPickProps> = ({
  playingTrackId, loadingTrackId, auditionPhase, auditionProgress, onToggleAudition, onOpenFullScreen, onSeekTrack,
}) => {
  const [pick, setPick] = useState<{ track: Track; note: string | null } | null>(null);

  useEffect(() => {
    axios.get('/api/daily-pick').then((res) => {
      if (res.data?.pick?.track) setPick({ track: res.data.pick.track, note: (res.data.pick.note ?? '').trim() || null });
    }).catch(() => {});
  }, []);

  if (!pick) return null;
  const { track, note } = pick;

  return (
    <div data-home="pick" className="w-full flex flex-col gap-2">
      <div className="px-0.5">
        <span className="text-[10px] font-sans font-black uppercase tracking-[0.18em] text-[#c99ee8]">Mahta's pick</span>
        {note && <p className="mt-1 text-[13px] leading-snug font-sans text-white/90 break-words">{note}</p>}
      </div>
      <TrackCard
        track={track}
        searchQuery={PICK_QUERY}
        isPlaying={playingTrackId === track.id}
        isLoading={loadingTrackId === track.id}
        auditionPhase={playingTrackId === track.id ? auditionPhase : null}
        auditionProgress={auditionProgress}
        onTapAudition={() => onToggleAudition(track)}
        onCardTap={() => onOpenFullScreen(track)}
        onSeek={onSeekTrack ? (ratio) => onSeekTrack(track, ratio) : undefined}
      />
    </div>
  );
};
