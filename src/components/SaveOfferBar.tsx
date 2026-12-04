import React, { useState } from 'react';
import { Check, ListMusic, X } from 'lucide-react';
import { useIsSaved, type SavedTrackItem } from '../lib/collections';
import { clearOffer, holdOffer, useSaveOffer } from '../lib/saveOffer';
import { usePlaylistsOn } from '../lib/uiFlags';
import { AddToPlaylistSheet } from './PlaylistsPanel';

/**
 * Shown for a few seconds right after a track is saved (playlists on only): "Saved - Add to playlist". Saving is still one tap and goes to
 * All saved as always; this bar only offers a playlist afterwards, and does nothing if it is ignored. It sits above the docked player and
 * left of the feedback bubble, and is mounted once in App so cards, the searched-track card and the full-screen player all share it.
 */
export const SaveOfferBar: React.FC<{ hasDockedPlayer: boolean }> = ({ hasDockedPlayer }) => {
  const playlistsOn = usePlaylistsOn();
  const offer = useSaveOffer();
  const stillSaved = useIsSaved(offer?.id);
  const [adding, setAdding] = useState<SavedTrackItem | null>(null);

  if (!playlistsOn) return null;

  // The list opens above everything, the full-screen player and the artist and label pages included
  if (adding) {
    return <AddToPlaylistSheet item={adding} layer="z-[80]" onClose={() => { setAdding(null); clearOffer(); }} />;
  }
  if (!offer || !stillSaved) return null;

  const bottom = hasDockedPlayer ? 'calc(76px + env(safe-area-inset-bottom, 12px) + 12px)' : 'calc(env(safe-area-inset-bottom, 12px) + 16px)';

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute left-3 right-[84px] z-[75] flex items-center gap-2 h-11 comfort:h-12 pl-3 pr-1.5 rounded-[6px] border-[1.5px] border-[#1F6131] bg-[#0b1a10] shadow-[0_6px_20px_rgba(0,0,0,0.6)]"
      style={{ bottom }}
    >
      <Check className="w-4 h-4 text-[#2ebd54] shrink-0" />
      <span className="text-[11.5px] comfort:text-[12.5px] font-bold text-white font-sans shrink-0">Saved</span>
      <button
        type="button"
        onClick={() => { holdOffer(); setAdding(offer); }}
        className="flex-1 min-w-0 h-8 comfort:h-9 px-2 rounded-[4px] border-[1.5px] border-[#7424A9] bg-[#7424A9]/25 text-white text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <ListMusic className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Add to playlist</span>
      </button>
      <button
        type="button"
        onClick={() => clearOffer()}
        className="w-8 h-8 comfort:w-10 comfort:h-10 shrink-0 flex items-center justify-center rounded-[4px] text-[#A8A8B8] hover:text-white cursor-pointer"
        aria-label="Dismiss"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
