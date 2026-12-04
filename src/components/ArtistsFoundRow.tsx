import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Disc } from 'lucide-react';
import { openArtistPage } from '../lib/browse';

interface CuratedArtist {
  artist: string;
  /** A real cover from one of this artist's own tracks in Crate (engine/db.ts dailyArtistPicks) -
   *  null only when none of their tracks happens to have cover art on file, which falls back to a
   *  plain disc icon rather than a blank circle with a letter in it. */
  coverUrl: string | null;
}

/**
 * CRATE_NEW_HOME only. A hand-picked pool (set in the admin Pick tab), up to 10 shown, reshuffled
 * once a day - not an algorithm guessing at "recent": every name here was checked to actually open
 * (engine/db.ts addCuratedArtist validates against artistPage before it can be added). Tapping one
 * opens the artist page that already exists (openArtistPage, the same stack a label page or a
 * card's artist name uses).
 */
export const ArtistsFoundRow: React.FC = () => {
  const [artists, setArtists] = useState<CuratedArtist[]>([]);
  // A url that 404s or times out falls back to the disc icon instead of a broken image.
  const [broken, setBroken] = useState<Set<string>>(new Set());

  useEffect(() => {
    axios.get('/api/home-artists').then((res) => setArtists(res.data?.artists ?? [])).catch(() => {});
  }, []);

  if (artists.length === 0) return null;

  return (
    <div data-home="artists" className="w-full">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] comfort:text-[11.5px] font-sans font-black uppercase tracking-wider text-[#A8A8B8]">
          Artists in Rotation
        </span>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-1 -ml-1 -mr-1 pr-1">
        {artists.map(({ artist: name, coverUrl }) => (
          <button
            key={name}
            type="button"
            onClick={() => openArtistPage({ name })}
            className="flex flex-col items-center gap-1.5 w-16 comfort:w-20 shrink-0 cursor-pointer group"
          >
            <div className="w-14 h-14 comfort:w-16 comfort:h-16 rounded-[4px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] group-hover:border-[#1F6131] flex items-center justify-center transition-colors">
              {coverUrl && !broken.has(name) ? (
                <img
                  src={coverUrl}
                  alt=""
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  onError={() => setBroken((b) => new Set(b).add(name))}
                />
              ) : (
                <Disc className="w-5 h-5 text-[#A8A8B8] group-hover:text-[#2ebd54] transition-colors" />
              )}
            </div>
            <span className="text-[10.5px] comfort:text-[11.5px] font-sans font-semibold text-white truncate w-full text-center">{name}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
