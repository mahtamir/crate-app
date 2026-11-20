import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { X, Loader2, Search, Play, Pause, Disc, VolumeX, ArrowUpDown, ChevronDown } from 'lucide-react';
import type { Track } from '../types';
import { LabelLink } from './LabelLink';
import { SIZE_TEXT, type ArtistSize } from '../lib/artistSize';
import { useDragToDismiss } from '../lib/useDragToDismiss';
import { cn } from '../lib/utils';

/**
 * An artist's page: their playable tracks in Crate's library as plain
 * rows (play/pause, title, BPM/key, label), the labels they appear on, their fan count where
 * known, and MusicBrainz scene tags where Crate has asked (about half of artists - see
 * engine/db.ts artistTagMap). No profile picture - there's no real artist photo on file, only
 * album covers, and a fake one was worse than none (Mahta, 2026-11-15). Opens and drags down to
 * dismiss the same way the track player does (useDragToDismiss). See engine/db.ts artistPage and
 * the /api/artist route.
 *
 * With CRATE_ARTIST_CATALOGUE=1 the server also sends Deezer's list for the artist - the SAME list the search screen shows (engine/artistList.ts).
 * Songs Crate has analysed are the rows above; the rest are "Not in Crate yet" below them (a tap analyses and saves them): they play Deezer's own clip, and a tap digs from the song
 * (Crate analyses it then). "Show older releases" asks for the next ten albums. Without the switch none of this appears and nothing changes.
 */

const LABEL_PREVIEW_COUNT = 6;
const TRACK_SEARCH_THRESHOLD = 10;

export interface CatalogueRow {
  deezerId: number;
  title: string;
  artists: string[];
  queryArtist: string;
  album: string | null;
  year: string | null;
  released: string | null;
  cover: string | null;
  preview: string | null;
}

interface ArtistData {
  name: string;
  size: ArtistSize | null;
  fans: number | null;
  tags: string[];
  labels: string[];
  totalTracks: number;
  tracks: Track[];
  /** Only with CRATE_ARTIST_CATALOGUE=1: Deezer's songs that Crate has not analysed yet. null when Deezer's list could not be had (see catalogueNote). */
  catalogue?: { rows: CatalogueRow[]; hasMore: boolean; offset: number } | null;
  catalogueNote?: 'busy' | 'unavailable' | null;
}

// One color for every tier - green is Crate's own accent (same as a selected filter chip), not a
// traffic-light scale across hidden gem / rising / established.
const SIZE_BADGE = { bg: 'bg-[#2ebd54]/15', border: 'border-[#1F6131]', text: 'text-[#2ebd54]' };

type TrackSort = 'recent' | 'az';
const SORT_LABEL: Record<TrackSort, string> = { recent: 'Newest', az: 'A–Z' };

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
  /** Play Deezer's clip for a song Crate has not analysed yet (key = its own, so it never clashes with a track's id). */
  onPlayClip: (key: string, url: string) => void;
  /** Dig from a song Crate has not analysed yet: the pages close and the search runs on it. */
  onDigFrom: (row: CatalogueRow) => void;
}> = ({
  name, artistId, trackId, deviceId, active, onClose, onOpenTrack,
  playingTrackId, loadingTrackId, isPaused, onTogglePlay, onPlayClip, onDigFrom,
}) => {
  const [data, setData] = useState<ArtistData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [trackSearch, setTrackSearch] = useState('');
  const [sort, setSort] = useState<TrackSort>('recent');
  const [sortOpen, setSortOpen] = useState(false);
  // "Show older releases": what the next pages added, and where the next one starts.
  const [moreRows, setMoreRows] = useState<CatalogueRow[]>([]);
  const [moreTracks, setMoreTracks] = useState<Track[]>([]);
  const [moreState, setMoreState] = useState<{ hasMore: boolean; offset: number } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const { dragY, isDragging, handlers: dragHandlers, style: dragStyle } = useDragToDismiss(active, onClose);

  useEffect(() => {
    let cancelled = false;
    setData(null); setError(null); setShowAllLabels(false); setTrackSearch(''); setSort('recent'); setSortOpen(false);
    setMoreRows([]); setMoreTracks([]); setMoreState(null); setLoadingMore(false); setMoreFailed(false);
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

  // The server sends the tracks newest release first; "A-Z" re-sorts that same filtered list by title.
  const allTracks = useMemo(() => {
    if (!data) return [] as Track[];
    const have = new Set(data.tracks.map((t) => t.id));
    return [...data.tracks, ...moreTracks.filter((t) => !have.has(t.id))];
  }, [data, moreTracks]);
  const tracks = useMemo(() => {
    const q = trackSearch.trim().toLowerCase();
    const filtered = q ? allTracks.filter((t) => t.title.toLowerCase().includes(q)) : allTracks;
    return sort === 'az' ? [...filtered].sort((a, b) => a.title.localeCompare(b.title)) : filtered;
  }, [allTracks, trackSearch, sort]);

  // Songs Crate has not analysed yet (Deezer's list). Newest release first, or A-Z, the same two orders as the tracks above.
  const allRows = useMemo(() => {
    if (!data?.catalogue) return [] as CatalogueRow[];
    const have = new Set(data.catalogue.rows.map((r) => r.deezerId));
    return [...data.catalogue.rows, ...moreRows.filter((r) => !have.has(r.deezerId))];
  }, [data, moreRows]);
  const rows = useMemo(() => {
    const q = trackSearch.trim().toLowerCase();
    const filtered = q ? allRows.filter((r) => r.title.toLowerCase().includes(q)) : allRows;
    return sort === 'az'
      ? [...filtered].sort((a, b) => a.title.localeCompare(b.title))
      : [...filtered].sort((a, b) => (b.released ?? '').localeCompare(a.released ?? ''));
  }, [allRows, trackSearch, sort]);
  const hasMore = (moreState ?? data?.catalogue ?? null)?.hasMore ?? false;
  const shownTotal = data ? data.totalTracks + (allRows.length - (data.catalogue?.rows.length ?? 0)) + (allTracks.length - data.tracks.length) : 0;

  const loadOlder = () => {
    if (!data?.catalogue || loadingMore) return;
    const next = (moreState ?? data.catalogue).offset + 10;
    setLoadingMore(true); setMoreFailed(false);
    axios.get('/api/artist', { params: { name, artistId, trackId, deviceId, albumsOffset: next } })
      .then((r) => {
        const cat = r.data?.catalogue;
        if (!cat) { setMoreFailed(true); return; }
        setMoreRows((prev) => [...prev, ...cat.rows]);
        setMoreTracks((prev) => [...prev, ...(r.data.tracks as Track[])]);
        setMoreState({ hasMore: !!cat.hasMore, offset: cat.offset });
      })
      .catch(() => setMoreFailed(true))
      .finally(() => setLoadingMore(false));
  };

  const labels = data?.labels ?? [];
  const visibleLabels = showAllLabels ? labels : labels.slice(0, LABEL_PREVIEW_COUNT);
  const hiddenLabelCount = labels.length - visibleLabels.length;

  return (
    <div
      className={cn(
        "fixed inset-0 md:mx-auto md:w-full md:max-w-[680px] z-[60] flex flex-col bg-[#041208] text-white overscroll-none",
        !isDragging && "transition-transform duration-200"
      )}
      style={{ paddingTop: 'env(safe-area-inset-top, 16px)', paddingBottom: 'env(safe-area-inset-bottom, 16px)', ...dragStyle }}
      role="dialog"
      aria-label={`${name}'s tracks`}
    >
      {/* Drag handle: swipe down anywhere on this grip or the header to dismiss, same as the track player */}
      <div className="w-full flex justify-center pt-1 pb-1 shrink-0 cursor-grab active:cursor-grabbing touch-none" {...dragHandlers}>
        <div className="w-12 h-1.5 rounded-full bg-[#7424A9]" />
      </div>

      <div
        className="flex items-start justify-between gap-3 px-4 pt-2 pb-3 shrink-0 border-b-[1.5px] border-[#47106B]/30 cursor-grab active:cursor-grabbing touch-none"
        {...dragHandlers}
      >
        <div className="min-w-0">
          <div className="text-[10px] font-sans font-black uppercase tracking-widest text-[#A8A8B8]">Artist</div>
          <h2 className="mt-0.5 text-[20px] leading-tight font-sans font-black tracking-tight text-white break-words">{data?.name ?? name}</h2>
        </div>
        <button
          type="button" onClick={onClose} aria-label="Close this artist"
          className="h-11 w-11 shrink-0 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] flex items-center justify-center hover:text-white hover:border-[#7424A9] hover:bg-[#47106B]/30 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-[#A8A8B8] animate-spin" /></div>}
        {error && <div className="py-10 text-center text-[13px] text-[#A8A8B8]">{error}</div>}
        {data && (
          <>
            {/* Size tier as a pill badge, follower count as plain text beside it - a number stays a number */}
            <div className="flex flex-wrap items-center gap-2.5 pt-3">
              {data.size && (
                <span className={`inline-flex items-center rounded-full border-[1.5px] px-3 py-1 ${SIZE_BADGE.bg} ${SIZE_BADGE.border}`}>
                  <span className={`text-[12px] font-sans font-black uppercase tracking-wide ${SIZE_BADGE.text}`}>
                    {SIZE_TEXT[data.size]}
                  </span>
                </span>
              )}
              {typeof data.fans === 'number' && (
                <span className="text-[13px] font-sans text-[#A8A8B8]">{data.fans.toLocaleString()} followers on Deezer</span>
              )}
            </div>

            {data.tags.length > 0 && (
              <div className="pt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {data.tags.map((t) => (
                  <span key={t} className="text-[11.5px] font-sans text-[#A8A8B8]">
                    #{t.replace(/\s+/g, '')}
                  </span>
                ))}
              </div>
            )}

            {labels.length > 0 && (
              <div className="pt-3">
                <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mb-1.5">Cooperating labels</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleLabels.map((l) => (
                    <LabelLink
                      key={l} label={l} variant="chip"
                      className="inline-flex items-center rounded-[4px] border-[1.5px] border-[#47106B]/70 px-2 py-1.5 text-[10.5px] font-mono uppercase tracking-wide text-[#c99ee8]"
                    />
                  ))}
                  {!showAllLabels && hiddenLabelCount > 0 && (
                    <button
                      type="button" onClick={() => setShowAllLabels(true)} aria-label={`Show ${hiddenLabelCount} more labels`}
                      className="inline-flex items-center px-1.5 text-[16px] leading-none text-[#A8A8B8] hover:text-white transition-colors cursor-pointer"
                    >
                      &hellip;
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between mt-4 mb-1">
              <div className="flex items-baseline gap-2">
                <span className="text-[16px] font-sans font-black text-white">Tracks</span>
                <span className="text-[13px] font-sans text-[#A8A8B8] tabular-nums">{shownTotal}</span>
              </div>
              {/* Same control as the match list's Order button: an icon that opens chips below it, green once something other than the default is picked. */}
              <button
                type="button"
                onClick={() => setSortOpen((o) => !o)}
                aria-expanded={sortOpen}
                aria-controls="artist-track-order"
                aria-label={`Order: ${SORT_LABEL[sort]}`}
                title={`Order: ${SORT_LABEL[sort]}`}
                className={cn(
                  'w-8 h-8 shrink-0 rounded-[4px] border-[1.5px] flex items-center justify-center transition-colors cursor-pointer',
                  sortOpen ? 'border-[#7424A9] bg-[#7424A9]/20' : sort !== 'recent' ? 'border-[#1F6131] bg-[#1F6131]/15' : 'border-[#47106B] bg-[#1a1a2e]'
                )}
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-[#A8A8B8]" />
              </button>
            </div>

            {sortOpen && (
              <div id="artist-track-order" className="mb-2" role="group" aria-label="Order the tracks">
                <div className="flex flex-wrap gap-1.5">
                  {(['recent', 'az'] as TrackSort[]).map((s) => (
                    <button
                      key={s} type="button" onClick={() => { setSort(s); setSortOpen(false); }} aria-pressed={sort === s}
                      className={cn(
                        'h-7 px-2 rounded-full border-[1.5px] text-[10.5px] font-sans font-bold whitespace-nowrap transition-colors cursor-pointer',
                        sort === s ? 'border-[#2ebd54] bg-[#1F6131]/35 text-white' : 'border-[#47106B]/80 bg-[#041208] text-[#d8d8e4] hover:border-[#7424A9]'
                      )}
                    >
                      {SORT_LABEL[s]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {shownTotal > TRACK_SEARCH_THRESHOLD && (
              <div className="flex items-center gap-2.5 mt-3 mb-3 bg-[#1a1a2e]/70 border-[1.5px] border-[#47106B] rounded-[4px] px-3 py-2">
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

            <ul className="flex flex-col">
              {tracks.map((t) => {
                const hasPreview = !!t.previewUrl;
                const isPlaying = playingTrackId === t.id && !isPaused;
                const isLoading = loadingTrackId === t.id;
                return (
                  <li key={t.id} className="flex items-center gap-3 py-2.5 border-b border-[#47106B]/30 last:border-b-0">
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
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => onOpenTrack(t)} className="block w-full text-left cursor-pointer" title="Open this track">
                        <div className="text-[13.5px] font-bold text-white truncate font-sans">{t.title}</div>
                        <div className="text-[11px] text-[#A8A8B8] font-sans tabular-nums truncate">
                          <span className="text-white font-bold">{t.bpm}</span> BPM
                          {t.key ? <> · <span className="text-white font-bold">{t.key}</span> key</> : null}
                        </div>
                      </button>
                      {/* A sibling of the track button, not inside it (a button cannot hold a button): the label opens the same label page as everywhere else. */}
                      {t.label && t.label.trim() && <LabelLink label={t.label} hit="py-1.5 -my-1.5 px-2 -mx-2" className="text-[10px] font-mono uppercase tracking-wide text-[#c99ee8]" />}
                    </div>
                  </li>
                );
              })}
              {trackSearch.trim() && tracks.length === 0 && rows.length === 0 && (
                <p className="py-8 text-center text-[12.5px] text-[#A8A8B8]">No track titles match "{trackSearch.trim()}".</p>
              )}
            </ul>

            {/* Deezer's songs Crate has not analysed yet. A tap digs from the song; the cover plays Deezer's own clip. */}
            {rows.length > 0 && (
              <div data-artist="not-analysed" className="mt-4">
                <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8]">Not in Crate yet</div>
                <p className="mt-0.5 text-[11px] font-sans text-[#A8A8B8]/80 leading-snug">Tap a song to add it to Crate and find tracks like it.</p>
                <ul className="flex flex-col mt-1">
                  {rows.map((r) => {
                    const key = `dz-${r.deezerId}`;
                    const hasClip = !!r.preview;
                    const isPlaying = playingTrackId === key && !isPaused;
                    const isLoading = loadingTrackId === key;
                    return (
                      <li key={key} className="flex items-center gap-3 py-2.5 border-b border-[#47106B]/30 last:border-b-0">
                        <button
                          type="button" onClick={() => r.preview && onPlayClip(key, r.preview)} disabled={!hasClip}
                          aria-label={`${isPlaying ? 'Pause' : 'Play a clip of'} ${r.title}`}
                          className="relative w-12 h-12 shrink-0 rounded-[3px] overflow-hidden border-[1.5px] border-[#47106B] bg-[#1a1a2e] flex items-center justify-center text-white cursor-pointer disabled:cursor-default"
                        >
                          {r.cover ? <img src={r.cover} alt="" className="absolute inset-0 w-full h-full object-cover opacity-70" referrerPolicy="no-referrer" loading="lazy" /> : <Disc className="w-5 h-5 text-[#A8A8B8]" />}
                          <span className="relative bg-black/60 rounded-full p-1.5">
                            {!hasClip ? <VolumeX className="w-4 h-4" /> : isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                          </span>
                        </button>
                        <button type="button" onClick={() => onDigFrom(r)} className="min-w-0 flex-1 text-left cursor-pointer" title="Add this song to Crate and find tracks like it">
                          <div className="text-[13.5px] font-bold text-white truncate font-sans">{r.title}</div>
                          {(r.album || r.year) && (
                            <div className="text-[11px] text-[#A8A8B8] font-sans truncate">
                              {r.album}{r.album && r.year ? ' · ' : ''}{r.year ? `released ${r.year}` : ''}
                            </div>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {hasMore && (
              <div className="mt-3">
                <button
                  type="button" onClick={loadOlder} disabled={loadingMore}
                  className="w-full py-2.5 rounded-[4px] border-[1.5px] border-dashed border-[#47106B] text-[11px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] hover:text-white hover:border-[#7424A9] transition-colors cursor-pointer disabled:cursor-default flex items-center justify-center gap-1.5"
                >
                  {loadingMore ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading</> : <><ChevronDown className="w-3.5 h-3.5" /> Show older releases</>}
                </button>
                {moreFailed && <p className="mt-1.5 text-center text-[11px] text-[#A8A8B8]">Couldn't load older releases. Try again.</p>}
              </div>
            )}

            {data.catalogueNote && (
              <p className="mt-4 text-center text-[11.5px] text-[#A8A8B8]">
                {data.catalogueNote === 'busy'
                  ? "Deezer is busy right now, so only the songs Crate has analysed are shown. Try again in a few minutes."
                  : "Couldn't get this artist's full list right now, so only the songs Crate has analysed are shown."}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
