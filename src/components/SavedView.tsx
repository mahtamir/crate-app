import React from 'react';
import { Bookmark, Disc } from 'lucide-react';
import { useSavedItems, toggleSaved, savedItemToTrack, SavedTrackItem } from '../lib/collections';
import { displayArtist } from '../lib/trackDisplay';
import type { Track } from '../types';

interface SavedViewProps {
  onOpenTrack: (track: Track) => void;
}

/**
 * Saved tracks, as compact rows rather than the full search-result card - there's no active
 * search here to show a match score against, and a heavy card doesn't suit repeated scrolling.
 */
export const SavedView: React.FC<SavedViewProps> = ({ onOpenTrack }) => {
  const items = useSavedItems();

  if (items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12">
        <div className="w-12 h-12 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center text-[#1F6131] mx-auto mb-2.5 shadow-md">
          <Bookmark className="w-6 h-6 stroke-[2]" />
        </div>
        <h2 className="text-[15px] font-black uppercase text-white tracking-tighter font-sans">
          Nothing Saved Yet
        </h2>
        <p className="text-[11.5px] text-[#A8A8B8] leading-relaxed max-w-xs mx-auto font-sans mt-1.5">
          Tap the bookmark icon on any track to save it here for later.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-[#041208] overflow-y-auto px-3.5 py-2.5 select-none">
      <div className="flex items-center justify-between px-1 mb-1.5">
        <span className="text-[10.5px] font-sans font-black uppercase tracking-widest text-white">
          Saved
        </span>
        <span className="px-2 py-0.5 rounded-[2px] bg-[#1F6131]/20 border border-[#1F6131] text-[9.5px] font-mono font-bold text-[#2ebd54]">
          {items.length}
        </span>
      </div>

      <div className="flex flex-col gap-1.5 pb-24">
        {items.map((item) => (
          <SavedRow key={item.id} item={item} onOpen={() => onOpenTrack(savedItemToTrack(item))} />
        ))}
      </div>
    </div>
  );
};

const SavedRow: React.FC<{ item: SavedTrackItem; onOpen: () => void }> = ({ item, onOpen }) => {
  const artist = displayArtist(item.artist, item.title);
  return (
  <div
    onClick={onOpen}
    className="flex items-center gap-2.5 p-2 rounded-[4px] border-[1.5px] border-[#47106B]/50 bg-[#041208]/80 hover:bg-[#1a1a2e]/50 hover:border-[#7424A9] cursor-pointer transition-colors"
  >
    <div className="w-10 h-10 rounded-[3px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
      {item.coverArt ? (
        <img src={item.coverArt} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
      ) : (
        <Disc className="w-4 h-4 text-[#A8A8B8]" />
      )}
    </div>

    <div className="flex-1 min-w-0">
      <p className="text-[12.5px] font-bold text-white truncate font-sans leading-tight">{item.title}</p>
      <p className="text-[11px] text-[#A8A8B8] truncate font-sans mt-0.5 flex items-center gap-1.5">
        <span className="truncate">{artist.name}</span>
        {artist.isRemix && (
          <span className="shrink-0 px-1 py-0.5 text-[7.5px] font-bold uppercase tracking-wider rounded-[2px] bg-[#47106B]/40 border border-[#7424A9]/60 text-[#c99ee8]">
            Remix
          </span>
        )}
      </p>
      {item.savedFromQuery && (
        <p className="text-[9.5px] text-[#c99ee8]/80 truncate font-sans mt-0.5">
          via search: {item.savedFromQuery}
        </p>
      )}
    </div>

    <div className="flex items-center gap-1.5 shrink-0">
      <div className="flex flex-col items-center min-w-[28px]">
        <span className="text-[11px] font-black text-white tabular-nums leading-none">{item.bpm}</span>
        <span className="text-[7px] font-bold uppercase tracking-wider text-[#A8A8B8] mt-0.5">BPM</span>
      </div>
      {item.key && (
        <div className="flex flex-col items-center min-w-[28px]">
          <span className="text-[11px] font-black text-white tabular-nums leading-none">{item.key}</span>
          <span className="text-[7px] font-bold uppercase tracking-wider text-[#A8A8B8] mt-0.5">Key</span>
        </div>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggleSaved(item);
        }}
        className="w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] bg-[#1F6131]/20 border-[#1F6131] text-[#2ebd54] cursor-pointer hover:bg-red-950/40 hover:border-red-500/50 hover:text-red-300 transition-colors"
        title="Remove from Saved"
        aria-label="Remove from Saved"
      >
        <Bookmark className="w-3.5 h-3.5 fill-current" />
      </button>
    </div>
  </div>
  );
};
