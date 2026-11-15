import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { X, Loader2, ChevronRight, Disc } from 'lucide-react';
import { SIZE_TEXT, type ArtistSize } from '../lib/artistSize';

/**
 * A label's page: a picture (one of its own covers - there's no separate label logo on file), a
 * short bio when we have one, place/since and genre/BPM facts laid out clearly, then the artists
 * who have playable tracks on the label in Crate's library, A to Z, each as an elevated card with
 * their own cover and a size title (hidden gem, rising, established) when their fan count is known.
 * Tapping an artist opens their page (or runs a search for them when the artist pages are off). It
 * only shows what Crate holds - not the label's whole catalogue.
 */

interface LabelArtist { name: string; size: ArtistSize | null; cover: string | null }
interface LabelBio { where: string | null; since: number; about: string; checked: string }
interface LabelInfo { place: string | null; since: number | null; tags: string[] }
interface LabelFacts { genres: string[]; bpmLow: number | null; bpmHigh: number | null; fromYear: number | null; toYear: number | null }
interface LabelData { label: string; bio: LabelBio | null; info?: LabelInfo | null; facts: LabelFacts; cover: string | null; artists: LabelArtist[]; totalArtists: number; totalTracks: number }

/** "Dance, Electro · mostly 122–127 BPM · 2019–2024", from the library itself. Empty when nothing is known. */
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
  // "Place" is whatever MusicBrainz or the label's own facts hand over - a city, a country, or
  // both together as one string. There's no separate, structured country field to split it from.
  const place = bio?.where ?? data?.info?.place ?? null;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#041208] text-white overscroll-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 16px)', paddingBottom: 'env(safe-area-inset-bottom, 16px)' }}
      role="dialog"
      aria-label={`Artists on ${label}`}
    >
      <div className="flex-1 overflow-y-auto">
        <div className="flex items-start justify-between gap-3 px-4 pt-3 pb-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-14 h-14 rounded-[6px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
              {data?.cover ? (
                <img src={data.cover} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
              ) : (
                <Disc className="w-6 h-6 text-[#A8A8B8]" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-sans font-black uppercase tracking-widest text-[#A8A8B8]">Record label</div>
              <h2 className="mt-0.5 text-[18px] leading-tight font-mono font-bold uppercase tracking-wide text-[#c99ee8] break-words">{label}</h2>
              {data && (
                <p className="mt-1 text-[11.5px] font-sans text-[#A8A8B8]">
                  {data.totalArtists} {data.totalArtists === 1 ? 'artist' : 'artists'} · {data.totalTracks} {data.totalTracks === 1 ? 'track' : 'tracks'} in Crate
                </p>
              )}
            </div>
          </div>
          <button
            type="button" onClick={onClose} aria-label="Close this label"
            className="h-11 w-11 shrink-0 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] flex items-center justify-center hover:text-white hover:border-[#7424A9] hover:bg-[#47106B]/30 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 pb-6 border-t-[1.5px] border-[#47106B]/30 pt-3">
          {!data && !error && <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 text-[#A8A8B8] animate-spin" /></div>}
          {error && <div className="py-10 text-center text-[13px] text-[#C96470]">{error}</div>}

          {data && (bio || place || factsLine(data.facts)) && (
            <div className="flex flex-col gap-2 mb-4">
              {place && (
                <p className="text-[11px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8]">
                  {[place, bio?.since ?? data?.info?.since ? `since ${bio?.since ?? data?.info?.since}` : null].filter(Boolean).join(' · ')}
                </p>
              )}
              {bio && <p className="text-[13px] leading-snug font-sans text-white/90">{bio.about}</p>}
              {!bio && data?.info?.tags && data.info.tags.length > 0 && <p className="text-[13px] leading-snug font-sans text-white/90">{data.info.tags.join(', ')}</p>}
              {factsLine(data.facts) && (
                <p className="text-[12px] leading-snug font-sans text-white/80" title="From the music Crate holds on this label">{factsLine(data.facts)}</p>
              )}
              {bio && <p className="text-[10px] font-sans text-[#A8A8B8]/70">Checked {checkedText(bio.checked)}</p>}
              {!bio && data?.info && (data.info.place || data.info.since) && <p className="text-[10px] font-sans text-[#A8A8B8]/70">From MusicBrainz</p>}
            </div>
          )}

          {data && data.artists.length === 0 && (
            <div className="py-10 text-center text-[13px] text-[#A8A8B8]">No playable tracks from this label are in Crate yet.</div>
          )}
          {data && data.artists.length > 0 && (
            <>
              <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] mb-2">Artists</div>
              <div className="flex flex-col gap-2">
                {artists.map((a) => (
                  <button
                    key={a.name.toLowerCase()}
                    type="button" onClick={() => onPickArtist({ name: a.name })}
                    className="group w-full flex items-center gap-3 p-2.5 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 text-left cursor-pointer transition-colors"
                  >
                    <div className="w-11 h-11 rounded-full overflow-hidden bg-[#041208] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
                      {a.cover ? (
                        <img src={a.cover} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
                      ) : (
                        <Disc className="w-4 h-4 text-[#A8A8B8]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-bold text-white group-hover:text-[#2ebd54] truncate font-sans transition-colors">{a.name}</div>
                      {a.size && <div className="text-[11px] text-[#A8A8B8] font-sans">{SIZE_TEXT[a.size]}</div>}
                    </div>
                    <ChevronRight className="w-4 h-4 shrink-0 text-[#A8A8B8]" />
                  </button>
                ))}
              </div>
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
