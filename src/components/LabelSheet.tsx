import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, Loader2, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';

/**
 * A label's page: the artists who have playable tracks on it in Crate's library, with their fan count and their newest
 * release date where known. Tapping an artist opens their page (or runs a search for them when the artist pages are off). It only shows what Crate holds - not the label's
 * whole catalogue - and says so.
 */

interface LabelArtist { name: string; id: number | null; fans: number | null; latest: string | null; tracks: number }
interface LabelData { label: string; artists: LabelArtist[]; totalArtists: number; totalTracks: number }
type SortKey = 'newest' | 'fans' | 'name';

const SORTS: { key: SortKey; text: string }[] = [
  { key: 'newest', text: 'Newest' },
  { key: 'fans', text: 'Most fans' },
  { key: 'name', text: 'A–Z' },
];

function fansText(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  return String(n);
}

function dateText(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export const LabelSheet: React.FC<{
  label: string;
  deviceId: string;
  /** Only the top page answers Esc. */
  active: boolean;
  onClose: () => void;
  onPickArtist: (artist: { name: string; id: number | null }) => void;
}> = ({ label, deviceId, active, onClose, onPickArtist }) => {
  const [data, setData] = useState<LabelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('newest');

  useEffect(() => {
    let cancelled = false;
    setData(null); setError(null);
    axios.get('/api/label', { params: { name: label, deviceId } })
      .then((r) => { if (!cancelled) setData(r.data); })
      .catch(() => { if (!cancelled) setError("Couldn't load this label. Check your connection and try again."); });
    return () => { cancelled = true; };
  }, [label, deviceId]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onClose]);

  const artists = data ? [...data.artists].sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'fans') return (b.fans ?? -1) - (a.fans ?? -1) || a.name.localeCompare(b.name);
    // newest first, unknown dates last
    if (a.latest === b.latest) return a.name.localeCompare(b.name);
    if (a.latest === null) return 1;
    if (b.latest === null) return -1;
    return a.latest < b.latest ? 1 : -1;
  }) : [];

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#041208] text-white overscroll-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 16px)', paddingBottom: 'env(safe-area-inset-bottom, 16px)' }}
      role="dialog"
      aria-label={`Artists on ${label}`}
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-3 shrink-0 border-b-[1.5px] border-[#47106B]/30">
        <div className="min-w-0">
          <div className="text-[10px] font-sans font-black uppercase tracking-widest text-[#A8A8B8]">Record label</div>
          <h2 className="mt-1 text-[20px] leading-tight font-mono font-bold uppercase tracking-wide text-[#c99ee8] break-words">{label}</h2>
          {data && (
            <p className="mt-1 text-[11.5px] font-sans text-[#A8A8B8]">
              {data.totalArtists} {data.totalArtists === 1 ? 'artist' : 'artists'} · {data.totalTracks} playable {data.totalTracks === 1 ? 'track' : 'tracks'} in Crate
            </p>
          )}
        </div>
        <button
          type="button" onClick={onClose} aria-label="Close this label"
          className="h-11 w-11 shrink-0 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] flex items-center justify-center hover:text-white hover:border-[#7424A9] hover:bg-[#47106B]/30 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-[#A8A8B8] animate-spin" /></div>}
        {error && <div className="py-10 text-center text-[13px] text-[#C96470]">{error}</div>}
        {data && data.artists.length === 0 && (
          <div className="py-10 text-center text-[13px] text-[#A8A8B8]">No playable tracks from this label are in Crate yet.</div>
        )}
        {data && data.artists.length > 0 && (
          <>
            <div className="flex items-center gap-1.5 py-3" role="group" aria-label="Sort the artists">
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
              {artists.map((a) => (
                <li key={`${a.id ?? 'n'}-${a.name}`}>
                  <button
                    type="button" onClick={() => onPickArtist({ name: a.name, id: a.id })}
                    className="w-full min-h-[52px] flex items-center gap-3 rounded-[4px] border-[1.5px] border-[#47106B] bg-[#041208]/80 hover:border-[#7424A9] hover:bg-[#1a1a2e]/50 px-3 py-2 text-left transition-colors cursor-pointer"
                    title={`${a.name}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-bold text-white truncate font-sans">{a.name}</div>
                      <div className="text-[11px] text-[#A8A8B8] font-sans tabular-nums">
                        {a.fans !== null ? `${fansText(a.fans)} fans` : 'Fans not known'}
                        {a.latest ? ` · ${dateText(a.latest)}` : ''}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 shrink-0 text-[#A8A8B8]" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-[11px] text-[#A8A8B8]/80 leading-snug">
              Only what Crate has in its library, not the label's whole catalogue. The date is the artist's newest release on this label that Crate holds.
              {data.totalArtists > data.artists.length ? ` Showing the first ${data.artists.length} of ${data.totalArtists}.` : ''}
            </p>
          </>
        )}
      </div>
    </div>
  );
};
