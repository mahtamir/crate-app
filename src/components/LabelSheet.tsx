import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { X, Loader2, Search } from 'lucide-react';
import { useDragToDismiss } from '../lib/useDragToDismiss';
import { cn } from '../lib/utils';

/**
 * A label's page: place/since, a short bio when we have one, its genre as plain tags, then two
 * library facts (how many artists, what tempo range) and the full artist roster, A to Z, as a
 * plain searchable list. No picture - there's no real label logo on file, only a borrowed track
 * cover, and Mahta didn't want a fake one standing in for it (2026-11-16, matches the stance on
 * artist profile pictures). Opens and drags down to dismiss the same way the track player and the
 * artist page do (useDragToDismiss).
 */

const ARTIST_SEARCH_THRESHOLD = 10;

interface LabelBio { where: string | null; since: number; about: string; checked: string }
interface LabelInfo { place: string | null; since: number | null; tags: string[] }
interface LabelFacts { genres: string[]; bpmLow: number | null; bpmHigh: number | null; fromYear: number | null; toYear: number | null }
interface LabelData { label: string; bio: LabelBio | null; info?: LabelInfo | null; facts: LabelFacts; artists: { name: string }[]; totalArtists: number; totalTracks: number;
  /** CRATE_LABEL_BROWSER=1: the label's styles and home country from Discogs (strong matches only, the same rule as the Label Hunting list). */
  styles?: string[]; country?: string | null }

/** "2026-11" -> "Nov 2026". */
function checkedText(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export const LabelSheet: React.FC<{
  label: string;
  deviceId: string;
  /** Only the top page answers Esc. */
  active: boolean;
  onClose: () => void;
  onPickArtist: (artist: { name: string }) => void;
}> = ({ label, deviceId, active, onClose, onPickArtist }) => {
  const [data, setData] = useState<LabelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [artistSearch, setArtistSearch] = useState('');
  const { dragY, isDragging, handlers: dragHandlers, style: dragStyle } = useDragToDismiss(active, onClose);

  useEffect(() => {
    let cancelled = false;
    setData(null); setError(null); setArtistSearch('');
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

  const allArtists = useMemo(() => (data ? [...data.artists].sort((a, b) => a.name.localeCompare(b.name)) : []), [data]);
  const artists = useMemo(() => {
    const q = artistSearch.trim().toLowerCase();
    return q ? allArtists.filter((a) => a.name.toLowerCase().includes(q)) : allArtists;
  }, [allArtists, artistSearch]);

  const bio = data?.bio ?? null;
  // "Place" is whatever MusicBrainz or the label's own facts hand over - a city, a country, or
  // both together as one string. There's no separate, structured country field to split it from.
  const place = bio?.where ?? data?.info?.place ?? data?.country ?? null;
  const since = bio?.since ?? data?.info?.since ?? null;
  // Discogs' styles are the specific ones (Drum n Bass, Dub Techno); Deezer's genres are coarse ("Electro"). Show Discogs' when we have them, Deezer's otherwise.
  const discogsStyles = data?.styles ?? [];
  const genres = discogsStyles.length > 0 ? discogsStyles : (data?.facts.genres ?? []);
  const bpmRange = data && data.facts.bpmLow !== null && data.facts.bpmHigh !== null
    ? (data.facts.bpmLow === data.facts.bpmHigh ? `${data.facts.bpmLow}` : `${data.facts.bpmLow}–${data.facts.bpmHigh}`)
    : null;

  return (
    <div
      className={cn(
        "fixed inset-0 md:mx-auto md:w-full md:max-w-[680px] z-[60] flex flex-col bg-[#041208] text-white overscroll-none",
        !isDragging && "transition-transform duration-200"
      )}
      style={{ paddingTop: 'env(safe-area-inset-top, 16px)', paddingBottom: 'env(safe-area-inset-bottom, 16px)', ...dragStyle }}
      role="dialog"
      aria-label={`Artists on ${label}`}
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
          <div className="text-[10px] font-sans font-black uppercase tracking-widest text-[#A8A8B8]">Record label</div>
          <h2 className="mt-0.5 text-[20px] leading-tight font-sans font-black tracking-tight text-white break-words">{label}</h2>
        </div>
        <button
          type="button" onClick={onClose} aria-label="Close this label"
          className="h-11 w-11 shrink-0 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] flex items-center justify-center hover:text-white hover:border-[#7424A9] hover:bg-[#47106B]/30 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-6">
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-[#A8A8B8] animate-spin" /></div>}
        {error && <div className="py-10 text-center text-[13px] text-[#C96470]">{error}</div>}

        {data && (
          <>
            {(place || since) && (
              <p className="pt-3 text-[13px] font-sans text-[#A8A8B8]">
                {[place, since ? `Since ${since}` : null].filter(Boolean).join(' · ')}
              </p>
            )}
            {bio && <p className="mt-2 text-[13px] leading-snug font-sans text-white/90">{bio.about}</p>}
            {!bio && data.info?.tags && data.info.tags.length > 0 && <p className="mt-2 text-[13px] leading-snug font-sans text-white/90">{data.info.tags.join(', ')}</p>}
            {bio && <p className="mt-1 text-[10px] font-sans text-[#A8A8B8]/70">Checked {checkedText(bio.checked)}</p>}

            {genres.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {genres.map((g) => (
                  <span key={g} className="inline-flex items-center rounded-[4px] border-[1.5px] border-[#47106B]/70 px-2 py-1.5 text-[10.5px] font-mono uppercase tracking-wide text-[#c99ee8]">
                    {g}
                  </span>
                ))}
              </div>
            )}
            {discogsStyles.length > 0 && <p className="mt-1.5 text-[10px] font-sans text-[#A8A8B8]/70">Styles from Discogs</p>}

            <div className="mt-4 flex items-stretch border-y-[1.5px] border-[#47106B]/30 py-3">
              <div className="flex-1 pr-3">
                <div className="text-[22px] font-sans font-black tracking-tight text-white tabular-nums">{data.totalArtists}</div>
                <div className="text-[10px] font-sans text-[#A8A8B8]">Artists in Crate</div>
              </div>
              {bpmRange && (
                <>
                  <div className="w-[1.5px] bg-[#47106B]/30 shrink-0" />
                  <div className="flex-1 pl-3">
                    <div className="text-[22px] font-sans font-black tracking-tight text-white tabular-nums">{bpmRange}</div>
                    <div className="text-[10px] font-sans text-[#A8A8B8]">BPM range</div>
                  </div>
                </>
              )}
            </div>

            {data.artists.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#A8A8B8]">No playable tracks from this label are in Crate yet.</div>
            ) : (
              <>
                <div className="flex items-baseline gap-2 mt-4 mb-1">
                  <span className="text-[16px] font-sans font-black text-white">Artists</span>
                  <span className="text-[13px] font-sans text-[#A8A8B8] tabular-nums">{data.totalArtists}</span>
                </div>

                {data.totalArtists > ARTIST_SEARCH_THRESHOLD && (
                  <div className="flex items-center gap-2.5 mb-2 bg-[#1a1a2e]/70 border-[1.5px] border-[#47106B] rounded-[4px] px-3 py-2">
                    <Search className="w-4 h-4 text-[#A8A8B8] shrink-0" />
                    <input
                      type="text"
                      value={artistSearch}
                      onChange={(e) => setArtistSearch(e.target.value)}
                      placeholder="Search artists in this label"
                      className="flex-1 min-w-0 bg-transparent outline-none text-[13px] font-sans text-white placeholder:text-[#6f7f75]"
                    />
                  </div>
                )}

                <div className="flex flex-col">
                  {artists.map((a) => (
                    <button
                      key={a.name.toLowerCase()}
                      type="button" onClick={() => onPickArtist({ name: a.name })}
                      className="w-full text-left py-3 border-b border-[#47106B]/30 last:border-b-0 text-[14px] font-sans font-semibold text-white hover:text-[#2ebd54] transition-colors cursor-pointer"
                    >
                      {a.name}
                    </button>
                  ))}
                  {artistSearch.trim() && artists.length === 0 && (
                    <p className="py-8 text-center text-[12.5px] text-[#A8A8B8]">No artist names match "{artistSearch.trim()}".</p>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
