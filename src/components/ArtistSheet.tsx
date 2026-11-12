import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, Loader2, Play, Pause, Disc, VolumeX } from 'lucide-react';
import type { Track } from '../types';
import { cn } from '../lib/utils';
import { LabelLink } from './LabelLink';

/**
 * An artist's page: their playable tracks in Crate's library (not their whole catalogue) with BPM, key and label, the labels
 * they appear on, and their fan count where known. Tap the cover to play or pause a clip; tap the title to open the track
 * full-screen (where "Search for matches" lives). See engine/db.ts artistPage and the /api/artist route.
 */

interface ArtistData {
  id: number | null;
  name: string;
  fans: number | null;
  labels: { name: string; tracks: number }[];
  totalTracks: number;
  tracks: Track[];
}
type SortKey = 'newest' | 'bpm' | 'title';

const SORTS: { key: SortKey; text: string }[] = [
  { key: 'newest', text: 'Newest' },
  { key: 'bpm', text: 'BPM' },
  { key: 'title', text: 'A–Z' },
];

function fansText(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  return String(n);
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
  onTogglePlay: (track: Track) => void;
}> = ({ name, artistId, trackId, deviceId, active, onClose, onOpenTrack, playingTrackId, loadingTrackId, isPaused, onTogglePlay }) => {
  const [data, setData] = useState<ArtistData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('newest');

  useEffect(() => {
    let cancelled = false;
    setData(null); setError(null);
    axios.get('/api/artist', { params: { artistId, trackId, deviceId } })
      .then((r) => { if (!cancelled) setData(r.data); })
      .catch((e) => { if (!cancelled) setError(e?.response?.status === 404 ? 'No playable tracks from this artist are in Crate yet.' : "Couldn't load this artist. Check your connection and try again."); });
    return () => { cancelled = true; };
  }, [artistId, trackId, deviceId]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onClose]);

  const tracks = data
    ? sort === 'newest' ? data.tracks // the server sends them newest first
      : [...data.tracks].sort((a, b) => sort === 'bpm' ? a.bpm - b.bpm || a.title.localeCompare(b.title) : a.title.localeCompare(b.title))
    : [];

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
          <h2 className="mt-1 text-[22px] leading-tight font-sans font-black tracking-tight text-white break-words">{data?.name ?? name}</h2>
          {data && (
            <p className="mt-1 text-[11.5px] font-sans text-[#A8A8B8] tabular-nums">
              {data.fans !== null ? `${fansText(data.fans)} fans · ` : ''}{data.totalTracks} playable {data.totalTracks === 1 ? 'track' : 'tracks'} in Crate
            </p>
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
            {data.labels.length > 0 && (
              <div className="pt-3">
                <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mb-1.5">Labels</div>
                <div className="flex flex-wrap gap-1.5">
                  {data.labels.map((l) => (
                    <LabelLink
                      key={l.name} label={l.name}
                      className="inline-flex items-center rounded-[4px] border-[1.5px] border-[#47106B]/70 px-2 py-1.5 text-[10.5px] font-mono uppercase tracking-wide text-[#c99ee8]"
                    >
                      {l.name}<span className="ml-1.5 text-[#A8A8B8]">{l.tracks}</span>
                    </LabelLink>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center gap-1.5 py-3" role="group" aria-label="Sort the tracks">
              {SORTS.map((s) => (
                <button
                  key={s.key} type="button" onClick={() => setSort(s.key)} aria-pressed={sort === s.key}
                  className={cn(
                    'h-8 px-3 rounded-[4px] border-[1.5px] text-[10.5px] font-sans font-bold uppercase tracking-wider transition-colors',
                    sort === s.key ? 'border-[#7424A9] bg-[#7424A9]/20 text-white' : 'border-[#47106B]/60 text-[#A8A8B8] hover:text-white'
                  )}
                >{s.text}</button>
              ))}
            </div>
            <ul className="flex flex-col gap-1.5">
              {tracks.map((t) => {
                const hasPreview = !!t.previewUrl;
                const isPlaying = playingTrackId === t.id && !isPaused;
                const isLoading = loadingTrackId === t.id;
                return (
                  <li key={t.id} className="flex items-center gap-3 rounded-[4px] border-[1.5px] border-[#47106B] bg-[#041208]/80 p-2">
                    <button
                      type="button" onClick={() => onTogglePlay(t)} disabled={!hasPreview}
                      aria-label={`${isPlaying ? 'Pause' : 'Play'} ${t.title}`}
                      className="relative w-12 h-12 shrink-0 rounded-[3px] overflow-hidden border-[1.5px] border-[#47106B] bg-[#1a1a2e] flex items-center justify-center text-white cursor-pointer disabled:cursor-default"
                    >
                      {t.coverArt ? <img src={t.coverArt} alt="" className="absolute inset-0 w-full h-full object-cover opacity-70" referrerPolicy="no-referrer" loading="lazy" /> : <Disc className="w-5 h-5 text-[#A8A8B8]" />}
                      <span className="relative bg-black/60 rounded-full p-1.5">
                        {!hasPreview ? <VolumeX className="w-4 h-4" /> : isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                      </span>
                    </button>
                    <button type="button" onClick={() => onOpenTrack(t)} className="min-w-0 flex-1 text-left cursor-pointer" title="Open this track">
                      <div className="text-[13.5px] font-bold text-white truncate font-sans">{t.title}</div>
                      <div className="text-[11px] text-[#A8A8B8] font-sans tabular-nums truncate">
                        <span className="text-white font-bold">{t.bpm}</span> BPM
                        {t.key ? <> · <span className="text-white font-bold">{t.key}</span> key</> : null}
                        {t.release_year ? ` · ${t.release_year}` : ''}
                      </div>
                      {t.label && t.label.trim() && <div className="text-[10px] font-mono uppercase tracking-wide text-[#c99ee8] truncate">{t.label.trim()}</div>}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-[11px] text-[#A8A8B8]/80 leading-snug">
              Only what Crate has in its library, not their whole catalogue.
              {data.totalTracks > data.tracks.length ? ` Showing the first ${data.tracks.length} of ${data.totalTracks}.` : ''}
            </p>
          </>
        )}
      </div>
    </div>
  );
};
