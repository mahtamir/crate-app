import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, Loader2, ChevronRight } from 'lucide-react';
import { SIZE_TEXT, type ArtistSize } from '../lib/artistSize';

/**
 * A label's page: a short bio when we have one, then the artists who have playable tracks on the label in Crate's library, A to Z,
 * each with a size title (hidden gem, rising, established) when their fan count is known. Tapping an artist opens their page (or
 * runs a search for them when the artist pages are off). It only shows what Crate holds - not the label's whole catalogue.
 */

interface LabelArtist { name: string; size: ArtistSize | null }
interface LabelBio { where: string | null; since: number; about: string; checked: string }
interface LabelInfo { place: string | null; since: number | null; tags: string[] }
interface LabelFacts { genres: string[]; bpmLow: number | null; bpmHigh: number | null; fromYear: number | null; toYear: number | null }
interface LabelData { label: string; bio: LabelBio | null; info?: LabelInfo | null; facts: LabelFacts; artists: LabelArtist[]; totalArtists: number; totalTracks: number }

/** One line about the label's music, from the library itself: "Dance, Electro · mostly 122–127 BPM · 2019–2024". Empty when nothing is known. */
function factsLine(f: LabelFacts | undefined): string {
  if (!f) return '';
  const parts: string[] = [];
  if (f.genres.length) parts.push(f.genres.join(', '));
  if (f.bpmLow !== null && f.bpmHigh !== null) parts.push(`mostly ${f.bpmLow === f.bpmHigh ? f.bpmLow : `${f.bpmLow}–${f.bpmHigh}`} BPM`);
  if (f.fromYear !== null && f.toYear !== null) parts.push(f.fromYear === f.toYear ? String(f.fromYear) : `${f.fromYear}–${f.toYear}`);
  return parts.join(' · ');
}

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

  const artists = data ? [...data.artists].sort((a, b) => a.name.localeCompare(b.name)) : [];
  const bio = data?.bio ?? null;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#041208] text-white overscroll-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 16px)', paddingBottom: 'env(safe-area-inset-bottom, 16px)' }}
      role="dialog"
      aria-label={`Artists on ${label}`}
    >
      <div className="flex-1 overflow-y-auto">
        <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-3">
          <div className="min-w-0">
            <div className="text-[10px] font-sans font-black uppercase tracking-widest text-[#A8A8B8]">Record label</div>
            <h2 className="mt-1 text-[20px] leading-tight font-mono font-bold uppercase tracking-wide text-[#c99ee8] break-words">{label}</h2>
            {bio && (
              <div className="mt-2">
                <p className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8]">
                  {bio.where ? `${bio.where} · ` : ''}since {bio.since}
                </p>
                <p className="mt-1 text-[13px] leading-snug font-sans text-white/90">{bio.about}</p>
                <p className="mt-1 text-[10px] font-sans text-[#A8A8B8]/70">Checked {checkedText(bio.checked)}</p>
              </div>
            )}
            {!bio && data?.info && (data.info.place || data.info.since) && (
              <div className="mt-2">
                <p className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8]">
                  {[data.info.place, data.info.since ? `since ${data.info.since}` : null].filter(Boolean).join(' · ')}
                </p>
                {data.info.tags.length > 0 && <p className="mt-1 text-[13px] leading-snug font-sans text-white/90">{data.info.tags.join(', ')}</p>}
                <p className="mt-1 text-[10px] font-sans text-[#A8A8B8]/70">From MusicBrainz</p>
              </div>
            )}
            {data && factsLine(data.facts) && (
              <p className="mt-2 text-[12px] leading-snug font-sans text-white/80" title="From the music Crate holds on this label">{factsLine(data.facts)}</p>
            )}
            {data && (
              <p className="mt-1 text-[11.5px] font-sans text-[#A8A8B8]">
                {data.totalArtists} {data.totalArtists === 1 ? 'artist' : 'artists'} in Crate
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

        <div className="px-4 pb-6 border-t-[1.5px] border-[#47106B]/30 pt-1">
          {!data && !error && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-[#A8A8B8] animate-spin" /></div>}
          {error && <div className="py-10 text-center text-[13px] text-[#C96470]">{error}</div>}
          {data && data.artists.length === 0 && (
            <div className="py-10 text-center text-[13px] text-[#A8A8B8]">No playable tracks from this label are in Crate yet.</div>
          )}
          {data && data.artists.length > 0 && (
            <>
              <ul className="flex flex-col">
                {artists.map((a) => (
                  <li key={a.name.toLowerCase()} className="border-b border-[#47106B]/30 last:border-b-0">
                    <button
                      type="button" onClick={() => onPickArtist({ name: a.name })}
                      className="w-full min-h-[52px] flex items-center gap-3 py-2.5 text-left cursor-pointer hover:bg-[#1a1a2e]/40 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-bold text-white truncate font-sans">{a.name}</div>
                        {a.size && <div className="text-[11px] text-[#A8A8B8] font-sans">{SIZE_TEXT[a.size]}</div>}
                      </div>
                      <ChevronRight className="w-4 h-4 shrink-0 text-[#A8A8B8]" />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[11px] text-[#A8A8B8]/80 leading-snug">
                Only what's in Crate's library.
                {data.totalArtists > data.artists.length ? ` Showing the first ${data.artists.length} of ${data.totalArtists}.` : ''}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
