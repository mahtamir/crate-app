import React from 'react';
import { cn } from '../lib/utils';
import { useArtistPages } from '../lib/uiFlags';
import { openArtistPage } from '../lib/browse';

/**
 * An artist's name. With the artist pages switched on (CRATE_ARTIST_PAGES=1) it is a button that opens that artist's
 * page (found from the track it sits on, or from the artist's own id); with them off it is plain text, exactly as before.
 * The tap never reaches the card or sheet it sits in.
 */
export const ArtistLink: React.FC<{ name: string; trackId?: string; artistId?: number | null; className?: string }> = ({ name, trackId, artistId, className }) => {
  const on = useArtistPages();
  // The searched track has no stable id of its own on a card ('seed-track-reference'), so it passes its real one or none.
  const usable = artistId != null || (!!trackId && trackId.startsWith('db-'));
  if (!on || !usable) return <span className={className}>{name}</span>;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); openArtistPage({ name, trackId, artistId }); }}
      className={cn(className, 'cursor-pointer text-left underline decoration-dotted decoration-[#A8A8B8]/40 underline-offset-[3px] hover:decoration-white hover:text-white')}
      title={`See ${name}'s tracks`}
      aria-label={`See ${name}'s tracks`}
    >
      {name}
    </button>
  );
};
