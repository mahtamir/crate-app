import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { openArtistPage } from '../lib/browse';

/**
 * CRATE_NEW_HOME only. A hand-picked pool (set in the admin Pick tab), up to 10 shown, reshuffled
 * once a day - not an algorithm guessing at "recent": every name here was checked to actually open
 * (engine/db.ts addCuratedArtist validates against artistPage before it can be added). Tapping one
 * opens the artist page that already exists (openArtistPage, the same stack a label page or a
 * card's artist name uses).
 */
export const ArtistsFoundRow: React.FC = () => {
  const [artists, setArtists] = useState<string[]>([]);

  useEffect(() => {
    axios.get('/api/home-artists').then((res) => setArtists(res.data?.artists ?? [])).catch(() => {});
  }, []);

  if (artists.length === 0) return null;

  return (
    <div className="w-full max-w-sm mx-auto mb-5">
      <div className="flex items-center justify-between px-1 mb-2">
        <span className="text-[10px] font-sans font-black uppercase tracking-wider text-[#A8A8B8]">
          Artists worth digging into
        </span>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
        {artists.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => openArtistPage({ name })}
            className="flex flex-col items-center gap-1.5 w-16 shrink-0 cursor-pointer group"
          >
            <div className="w-14 h-14 rounded-full bg-[#1a1a2e] border-[1.5px] border-[#47106B] group-hover:border-[#1F6131] flex items-center justify-center text-[#A8A8B8] group-hover:text-[#2ebd54] font-sans font-black text-[16px] transition-colors">
              {name.trim().charAt(0).toUpperCase() || '?'}
            </div>
            <span className="text-[10.5px] font-sans font-semibold text-white truncate w-full text-center">{name}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
