import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { X, Loader2, Search } from 'lucide-react';
import type { Track } from '../types';
import { LabelLink } from './LabelLink';
import { TrackCard } from './TrackCard';
import { SIZE_TEXT, type ArtistSize } from '../lib/artistSize';

/**
 * An artist's page: their playable tracks in Crate's library (not their whole catalogue) as the
 * same TrackCard a real match uses, the labels they appear on, their fan count where known, and
 * MusicBrainz genre tags where Crate has asked (about half of artists - see engine/db.ts
 * artistTagMap). No profile picture - there's no real artist photo on file, only album covers, and
 * a fake one was worse than none (Mahta, 2026-11-15). See engine/db.ts artistPage and /api/artist.
 */

const LABEL_PREVIEW_COUNT = 6;
const TRACK_SEARCH_THRESHOLD = 10;

interface ArtistData {
  name: string;
  size: ArtistSize | null;
  fans: number | null;
  tags: string[];
  labels: string[];
  totalTracks: number;
  tracks: Track[];
}

const SIZE_BADGE: Record<ArtistSize, { bg: string; border: string; text: string }> = {
  hidden_gem: { bg: 'bg-[#2ebd54]/15', border: 'border-[#1F6131]', text: 'text-[#2ebd54]' },
  rising: { bg: 'bg-[#9b39df]/15', border: 'border-[#7424A9]', text: 'text-[#c99ee8]' },
  established: { bg: 'bg-[#A8A8B8]/15', border: 'border-[#47106B]', text: 'text-[#A8A8B8]' },
};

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
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [trackSearch, setTrackSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    setData(null); setError(null); setShowAllLabels(false); setTrackSearch('');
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
  const allTracks = data ? data.tracks : [];
  const tracks = useMemo(() => {
    const q = trackSearch.trim().toLowerCase();
    if (!q) return allTracks;
    return allTracks.filter((t) => t.title.toLowerCase().includes(q));
  }, [allTracks, trackSearch]);

  const labels = data?.labels ?? [];
  const visibleLabels = showAllLabels ? labels : labels.slice(0, LABEL_PREVIEW_COUNT);
  const hiddenLabelCount = labels.length - visibleLabels.length;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#041208] text-white overscroll-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 16px)', paddingBottom: 'env(safe-area-inset-bottom, 16px)' }}
      role="dialog"
      aria-label={`${name}'s tracks`}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-3 shrink-0 border-b-[1.5px] border-[#47106B]/30">
        <div className="min-w-0">
          <div className="text-[10px] font-sans font-black uppercase tracking-widest text-[#A8A8B8]">Artist</div>
          <h2 className="mt-0.5 text-[20px] leading-tight font-sans font-black tracking-tight text-white break-words">{data?.name ?? name}</h2>
          {data && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 mt-1.5">
              {data.size && (
                <span className={`inline-flex items-center rounded-[4px] border-[1.5px] px-1.5 py-0.5 text-[9.5px] font-sans font-black uppercase tracking-wider ${SIZE_BADGE[data.size].bg} ${SIZE_BADGE[data.size].border} ${SIZE_BADGE[data.size].text}`}>
                  {SIZE_TEXT[data.size]}
                </span>
              )}
              <span className="text-[11.5px] font-sans text-[#A8A8B8] tabular-nums">
                {data.totalTracks} {data.totalTracks === 1 ? 'track' : 'tracks'} in Crate
                {typeof data.fans === 'number' ? ` · ${data.fans.toLocaleString()} followers on Deezer` : ''}
              </span>
            </div>
          )}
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
            {data.tags.length > 0 && (
              <div className="pt-3">
                <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mb-1.5">Scene</div>
                <div className="flex flex-wrap gap-1.5">
                  {data.tags.map((t) => (
                    <span key={t} className="inline-flex items-center rounded-[4px] border-[1.5px] border-[#1F6131]/60 bg-[#1F6131]/10 px-2 py-1 text-[10.5px] font-mono uppercase tracking-wide text-[#2ebd54]">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {labels.length > 0 && (
              <div className="pt-3">
                <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mb-1.5">Labels</div>
                <div className="flex flex-wrap gap-1.5">
                  {visibleLabels.map((l) => (
                    <LabelLink
                      key={l} label={l} variant="chip"
                      className="inline-flex items-center rounded-[4px] border-[1.5px] border-[#47106B]/70 px-2 py-1.5 text-[10.5px] font-mono uppercase tracking-wide text-[#c99ee8]"
                    />
                  ))}
                  {!showAllLabels && hiddenLabelCount > 0 && (
                    <button
                      type="button" onClick={() => setShowAllLabels(true)}
                      className="inline-flex items-center rounded-[4px] border-[1.5px] border-dashed border-[#47106B] px-2 py-1.5 text-[10.5px] font-mono uppercase tracking-wide text-[#A8A8B8] hover:text-white hover:border-[#7424A9] transition-colors"
                    >
                      +{hiddenLabelCount} more
                    </button>
                  )}
                </div>
              </div>
            )}

            {data.totalTracks > TRACK_SEARCH_THRESHOLD && (
              <div className="flex items-center gap-2.5 mt-4 bg-[#1a1a2e]/70 border-[1.5px] border-[#47106B] rounded-[4px] px-3 py-2">
                <Search className="w-4 h-4 text-[#A8A8B8] shrink-0" />
                <input
                  type="text"
                  value={trackSearch}
                  onChange={(e) => setTrackSearch(e.target.value)}
                  placeholder={`Search ${data.name}'s tracks…`}
                  className="flex-1 min-w-0 bg-transparent outline-none text-[13px] font-sans text-white placeholder:text-[#6f7f75]"
                />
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
              {trackSearch.trim() && tracks.length === 0 && (
                <p className="py-8 text-center text-[12.5px] text-[#A8A8B8]">No track titles match "{trackSearch.trim()}".</p>
              )}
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
