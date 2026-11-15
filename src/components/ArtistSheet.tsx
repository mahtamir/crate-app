import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, Loader2, Disc } from 'lucide-react';
import type { Track } from '../types';
import { LabelLink } from './LabelLink';
import { TrackCard } from './TrackCard';
import { SIZE_TEXT, type ArtistSize } from '../lib/artistSize';

/**
 * An artist's page: a profile picture (one of their own covers - there's no separate artist photo
 * on file), their playable tracks in Crate's library (not their whole catalogue) as the same
 * TrackCard a real match uses, the labels they appear on, and their fan count where known. See
 * engine/db.ts artistPage and the /api/artist route.
 */

interface ArtistData {
  name: string;
  size: ArtistSize | null;
  labels: string[];
  totalTracks: number;
  tracks: Track[];
}

export const ArtistSheet: React.FC<{
  name: string;
  artistId?: number;
  trackId?: string;
  deviceId: string;
  /** Only the top page answers Esc. */
  active: boolean;
  onClose: () => void;
  onOpenTrack: (track: Track) => void;
  playingTrackId: string | null;
  loadingTrackId: string | null;
  isPaused: boolean;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onTogglePlay: (track: Track) => void;
  onSeekTrack?: (track: Track, ratio: number) => void;
}> = ({
  name, artistId, trackId, deviceId, active, onClose, onOpenTrack,
  playingTrackId, loadingTrackId, isPaused, auditionPhase, auditionProgress, onTogglePlay, onSeekTrack,
}) => {
  const [data, setData] = useState<ArtistData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null); setError(null);
    axios.get('/api/artist', { params: { name, artistId, trackId, deviceId } })
      .then((r) => { if (!cancelled) setData(r.data); })
      .catch((e) => { if (!cancelled) setError(e?.response?.status === 404 ? 'No playable tracks from this artist are in Crate yet.' : "Couldn't load this artist. Check your connection and try again."); });
    return () => { cancelled = true; };
  }, [name, artistId, trackId, deviceId]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onClose]);

  // The server sends the tracks newest release first.
  const tracks = data ? data.tracks : [];
  // Not a separate artist photo - there isn't one on file - just the first cover among their own
  // tracks here, same trick the home-screen avatars and the label picture below both use.
  const profileCover = tracks.find((t) => t.coverArt)?.coverArt ?? null;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#041208] text-white overscroll-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 16px)', paddingBottom: 'env(safe-area-inset-bottom, 16px)' }}
      role="dialog"
      aria-label={`${name}'s tracks`}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-3 shrink-0 border-b-[1.5px] border-[#47106B]/30">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-14 h-14 rounded-full overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
            {profileCover ? (
              <img src={profileCover} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
            ) : (
              <Disc className="w-6 h-6 text-[#A8A8B8]" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-sans font-black uppercase tracking-widest text-[#A8A8B8]">Artist</div>
            <h2 className="mt-0.5 text-[20px] leading-tight font-sans font-black tracking-tight text-white break-words">{data?.name ?? name}</h2>
            {data && (
              <p className="mt-1 text-[11.5px] font-sans text-[#A8A8B8] tabular-nums">
                {data.size ? `${SIZE_TEXT[data.size]} · ` : ''}{data.totalTracks} {data.totalTracks === 1 ? 'track' : 'tracks'} in Crate
              </p>
            )}
          </div>
        </div>
        <button
          type="button" onClick={onClose} aria-label="Close this artist"
          className="h-11 w-11 shrink-0 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] flex items-center justify-center hover:text-white hover:border-[#7424A9] hover:bg-[#47106B]/30 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-[#A8A8B8] animate-spin" /></div>}
        {error && <div className="py-10 text-center text-[13px] text-[#A8A8B8]">{error}</div>}
        {data && (
          <>
            {data.labels.length > 0 && (
              <div className="pt-3">
                <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mb-1.5">Labels</div>
                <div className="flex flex-wrap gap-1.5">
                  {data.labels.map((l) => (
                    <LabelLink
                      key={l} label={l} variant="chip"
                      className="inline-flex items-center rounded-[4px] border-[1.5px] border-[#47106B]/70 px-2 py-1.5 text-[10.5px] font-mono uppercase tracking-wide text-[#c99ee8]"
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-col gap-2 pt-3">
              {tracks.map((t) => (
                <TrackCard
                  key={t.id}
                  track={t}
                  searchQuery={`${data.name}'s page`}
                  isPlaying={playingTrackId === t.id && !isPaused}
                  isLoading={loadingTrackId === t.id}
                  auditionPhase={playingTrackId === t.id ? auditionPhase : null}
                  auditionProgress={auditionProgress}
                  onTapAudition={() => onTogglePlay(t)}
                  onCardTap={() => onOpenTrack(t)}
                  onSeek={onSeekTrack ? (ratio) => onSeekTrack(t, ratio) : undefined}
                />
              ))}
            </div>
            <p className="mt-4 text-[11px] text-[#A8A8B8]/80 leading-snug">
              Only what's in Crate's library.
              {data.totalTracks > data.tracks.length ? ` Showing the first ${data.tracks.length} of ${data.totalTracks}.` : ''}
            </p>
          </>
        )}
      </div>
    </div>
  );
};
