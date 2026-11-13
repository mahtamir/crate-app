import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { openArtistPage } from '../lib/browse';

/** CRATE_NEW_HOME only. A short, changing row of underground artists Crate has recently added -
 *  not curated by hand, just what's real in the pool right now. Tapping one opens the artist page
 *  that already exists (openArtistPage, the same stack a label page or a card's artist name uses). */
export const ArtistsFoundRow: React.FC = () => {
  const [artists, setArtists] = useState<{ artist: string; fans: number | null }[]>([]);

  useEffect(() => {
    axios.get('/api/home-artists').then((res) => setArtists(res.data?.artists ?? [])).catch(() => {});
  }, []);

  if (artists.length === 0) return null;

  return (
    <div className="w-full max-w-sm mx-auto mb-5">
      <div className="flex items-center justify-between px-1 mb-2">
        <span className="text-[10px] font-sans font-black uppercase tracking-wider text-[#A8A8B8]">
          Artists Crate found this week
        </span>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
        {artists.slice(0, 12).map((a) => (
          <button
            key={a.artist}
            type="button"
            onClick={() => openArtistPage({ name: a.artist })}
            className="flex flex-col items-center gap-1.5 w-16 shrink-0 cursor-pointer group"
          >
            <div className="w-14 h-14 rounded-full bg-[#1a1a2e] border-[1.5px] border-[#47106B] group-hover:border-[#1F6131] flex items-center justify-center text-[#A8A8B8] group-hover:text-[#2ebd54] font-sans font-black text-[16px] transition-colors">
              {a.artist.trim().charAt(0).toUpperCase() || '?'}
            </div>
            <span className="text-[10.5px] font-sans font-semibold text-white truncate w-full text-center">{a.artist}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
