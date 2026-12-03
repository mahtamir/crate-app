import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Disc, Pause, Play } from 'lucide-react';
import { ArtistOption, TitleCandidate } from '../types';
import { audioEngine } from '../lib/audioEngine';
import { artistSize, SIZE_TEXT, type ArtistSize } from '../lib/artistSize';

type ArtistSort = 'popular' | 'newest' | 'album';

const PREVIEW_COUNT_TITLES = 6;
const PREVIEW_COUNT_ARTIST = 10;

interface Props {
  candidates: TitleCandidate[];
  /** Artists the search text could mean - shown first, so a song with the same name never hides them. */
  artistOptions?: ArtistOption[];
  /** CRATE_NOTFOUND_FALLBACK only: the exact track wasn't found, so this list is the searched
   *  artist's catalogue offered instead - the banner must say so, not "tap one to dig from" as if
   *  an artist name was all that was searched for. */
  notFoundFallback?: boolean;
  onSelectArtist?: (artist: ArtistOption) => void;
  onSelect: (candidate: TitleCandidate) => void;
}

export const CandidatePicker: React.FC<Props> = ({ candidates, artistOptions = [], notFoundFallback = false, onSelectArtist, onSelect }) => {
  const singleArtist =
    candidates.length > 0 && candidates[0].catalogArtist && candidates.every((c) => c.catalogArtist === candidates[0].catalogArtist)
      ? candidates[0].catalogArtist
      : null;

  const [sort, setSort] = useState<ArtistSort>('popular');
  const [showAll, setShowAll] = useState(false);

  // One clip at a time, through the app's own audio engine (the one with the phone-audio fixes).
  // Tapping the cover plays it; tapping the text digs from the track.
  const activeKey = useRef<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  function stop() {
    if (activeKey.current !== null) audioEngine.stop();
    activeKey.current = null;
    setPlayingKey(null);
    setProgress(0);
  }

  useEffect(() => {
    setSort('popular');
    setShowAll(false);
    stop();
  }, [candidates]);
  useEffect(() => stop, []);

  const toggle = (key: string, url: string) => {
    if (activeKey.current === key) return stop();
    activeKey.current = key;
    setPlayingKey(key);
    setProgress(0);
    // Callbacks from a clip that was already replaced or stopped are ignored.
    const mine = () => activeKey.current === key;
    audioEngine
      .playContinuousTrack(url, {
        onProgress: (p) => { if (mine()) setProgress(p); },
        onEnded: () => { if (mine()) { activeKey.current = null; setPlayingKey(null); setProgress(0); } },
        onError: () => { if (mine()) { activeKey.current = null; setPlayingKey(null); setProgress(0); } },
      })
      .catch(() => { if (mine()) stop(); });
  };

  const list = useMemo(() => {
    if (!singleArtist) return candidates;
    let out = candidates.map((c, i) => ({ c, i }));
    if (sort === 'newest') {
      out = [...out].sort((a, b) => (b.c.released ?? '').localeCompare(a.c.released ?? '') || a.i - b.i);
    } else if (sort === 'album') {
      const order = new Map<string, number>();
      for (const { c } of out) if (!order.has(c.album ?? '')) order.set(c.album ?? '', order.size);
      out = [...out].sort((a, b) => (order.get(a.c.album ?? '')! - order.get(b.c.album ?? '')!) || a.i - b.i);
    }
    return out.map(({ c }) => c);
  }, [candidates, singleArtist, sort]);

  const previewCount = singleArtist ? PREVIEW_COUNT_ARTIST : PREVIEW_COUNT_TITLES;
  const visible = showAll ? list : list.slice(0, previewCount);
  const hidden = list.length - previewCount;

  const chip = (on: boolean) =>
    `text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider px-2.5 py-1.5 comfort:min-h-[40px] comfort:px-3.5 rounded-[4px] border-[1.5px] transition-colors ${
      on ? 'border-[#7424A9] bg-[#2a0f45] text-white' : 'border-[#47106B] text-[#A8A8B8] hover:text-white'
    }`;

  return (
    <div className="mb-3">
      <div className="p-3 bg-[#1a1a2e] border-[1.5px] border-[#7424A9]/50 text-white/90 rounded-[4px] text-xs comfort:text-[13px] flex items-center gap-2 mb-2 font-sans">
        <AlertCircle className="w-4 h-4 shrink-0 text-[#9b39df]" />
        <p className="leading-snug">
          {singleArtist && notFoundFallback ? (
            <>Didn't find that exact track. Here's what <span className="font-bold text-white">{singleArtist}</span> has:</>
          ) : singleArtist ? (
            <>{candidates.length} tracks by <span className="font-bold text-white">{singleArtist}</span> · tap one to dig from</>
          ) : artistOptions.length > 0 ? (
            'Which did you mean?'
          ) : (
            'Pick the track you meant:'
          )}
        </p>
      </div>

      {artistOptions.length > 0 && (
        <div className="mb-3">
          <p className="text-[10px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-widest text-[#6f7f75] mb-1.5">Artists</p>
          <div className="flex flex-col gap-1.5">
            {artistOptions.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onSelectArtist?.(a)}
                className="group p-2.5 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 text-left transition-all cursor-pointer flex items-center gap-2.5 active:scale-[0.99]"
              >
                <div className="w-11 h-11 rounded-full overflow-hidden bg-[#041208] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
                  {a.picture ? (
                    <img src={a.picture} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <Disc className="w-4 h-4 text-[#A8A8B8]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs comfort:text-[13px] font-sans font-bold text-white group-hover:text-[#2ebd54] transition-colors truncate">{a.name}</p>
                  <p className="text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8] truncate">
                    {[artistSize(a.fans) ? SIZE_TEXT[artistSize(a.fans) as ArtistSize] : null, a.albums ? `${a.albums} albums` : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </button>
            ))}
          </div>
          {candidates.length > 0 && (
            <p className="text-[10px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-widest text-[#6f7f75] mt-3 -mb-0.5">Songs with this name</p>
          )}
        </div>
      )}

      {singleArtist && (
        <div className="flex gap-1.5 mb-2 flex-wrap">
          <button type="button" className={chip(sort === 'popular')} onClick={() => setSort('popular')}>Popular</button>
          <button type="button" className={chip(sort === 'newest')} onClick={() => setSort('newest')}>Newest</button>
          <button type="button" className={chip(sort === 'album')} onClick={() => setSort('album')}>By album</button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        {visible.map((candidate) => {
          const key = `${candidate.artist}|${candidate.title}|${candidate.album ?? ''}`;
          const isPlaying = playingKey === key;
          return (
            <div
              key={key}
              className="relative group rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 transition-all flex items-center gap-2.5 p-2.5 shadow-sm"
            >
              <div className="relative w-10 h-10 comfort:w-10 comfort:h-10 rounded-[3px] overflow-hidden bg-[#041208] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
                {candidate.coverArt ? (
                  <img src={candidate.coverArt} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <Disc className="w-4 h-4 text-[#A8A8B8]" />
                )}
                {candidate.preview && (
                  <button
                    type="button"
                    aria-label={isPlaying ? `Pause ${candidate.title}` : `Play a clip of ${candidate.title}`}
                    onClick={() => toggle(key, candidate.preview!)}
                    className="absolute inset-0 bg-black/45 flex items-center justify-center cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-4 h-4 text-white" fill="currentColor" /> : <Play className="w-4 h-4 text-white" fill="currentColor" />}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelect(candidate)}
                className="min-w-0 flex-1 text-left cursor-pointer active:scale-[0.99]"
              >
                <p className="text-xs comfort:text-[13px] font-sans font-bold text-white group-hover:text-[#2ebd54] transition-colors truncate">
                  {candidate.title}
                </p>
                <p className="text-[11px] comfort:text-[12px] font-sans text-white/80 truncate">{candidate.artist}</p>
                {(candidate.album || candidate.year) && (
                  <p className="text-[10px] comfort:text-[11.5px] font-sans text-[#A8A8B8] truncate">
                    {candidate.album}{candidate.album && candidate.year ? ' · ' : ''}{candidate.year ? `released ${candidate.year}` : ''}
                  </p>
                )}
              </button>
              {isPlaying && (
                <div className="absolute left-[62px] right-3 bottom-1 h-[2px] bg-white/10 rounded">
                  <div className="h-full bg-[#2ebd54] rounded" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!showAll && hidden > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="w-full mt-1.5 py-2 comfort:min-h-[40px] rounded-[4px] border-[1.5px] border-dashed border-[#47106B] text-[11px] comfort:text-[12px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] hover:text-white hover:border-[#7424A9] transition-colors"
        >
          Show {hidden} more
        </button>
      )}
    </div>
  );
};
