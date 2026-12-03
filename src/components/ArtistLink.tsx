import React from 'react';
import { cn } from '../lib/utils';
import { useArtistPages } from '../lib/uiFlags';
import { openArtistPage } from '../lib/browse';

/**
 * An artist's name. With the artist pages switched on (CRATE_ARTIST_PAGES=1) it is a button that opens that artist's
 * page (found from the track it sits on, or from the artist's own id); with them off it is plain text, exactly as before.
 * The tap never reaches the card or sheet it sits in.
 *
 * The button is a big finger's target, not just the words: it has 10px of padding above and below and 8px at each side, cancelled by
 * the same negative margins, so the name sits exactly where it did and the card does not grow. (Its parent must not clip overflow.)
 *
 * `wrap` shows the WHOLE name on as many lines as it needs (the track's own page) instead of cutting it with "...". Its parent must be a
 * block that is as wide as the page: in a row that shrinks to its content, the 16px of side padding takes the room the text needs.
 */
export const ArtistLink: React.FC<{ name: string; trackId?: string; artistId?: number | null; className?: string; wrap?: boolean }> = ({ name, trackId, artistId, className, wrap = false }) => {
  const on = useArtistPages();
  // The searched track has no stable id of its own on a card ('seed-track-reference'), so it passes its real one or none.
  const usable = artistId != null || (!!trackId && trackId.startsWith('db-'));
  const base = wrap ? 'inline-block max-w-full whitespace-normal break-words align-top' : 'inline-block max-w-full truncate align-top';
  if (!on || !usable) return <span className={cn(base, className)}>{name}</span>;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); openArtistPage({ name, trackId, artistId }); }}
      className={cn(base, 'py-3 -my-3 comfort:py-3.5 comfort:-my-3.5 px-2 -mx-2 cursor-pointer', wrap ? 'text-center' : 'text-left', 'underline decoration-dotted decoration-[#A8A8B8]/40 underline-offset-[3px] hover:decoration-white hover:text-white', className)}
      title={`See ${name}'s tracks`}
      aria-label={`See ${name}'s tracks`}
    >
      {name}
    </button>
  );
};
