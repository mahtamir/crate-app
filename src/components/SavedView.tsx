import React, { useRef, useState } from 'react';
import { Bookmark, Disc, ListPlus } from 'lucide-react';
import { useSavedItems, toggleSaved, savedItemToTrack, setSavedOrder, SavedTrackItem } from '../lib/collections';
import { displayArtist } from '../lib/trackDisplay';
import { ArtistLink } from './ArtistLink';
import { usePlaylistsOn } from '../lib/uiFlags';
import { setOpenPlaylistId, useOpenPlaylistId, usePlaylists } from '../lib/playlists';
import { AddToPlaylistSheet, DragHandle, PlaylistDetail, PlaylistsTab, TempoKeyLine } from './PlaylistsPanel';
import { useDragReorder, type DragHandleProps } from '../lib/useDragReorder';
import { cn } from '../lib/utils';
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
  // Playlists (CRATE_PLAYLISTS=1). Off, none of the below shows and this screen is exactly the plain list it was.
  const playlistsOn = usePlaylistsOn();
  const lists = usePlaylists();
  const openPlaylistId = useOpenPlaylistId();
  const [tab, setTab] = useState<'all' | 'playlists'>('all');
  const [adding, setAdding] = useState<SavedTrackItem | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Drag a saved track up or down to put the list in the order you would play it - the same drag as inside a playlist. Only with playlists on.
  // Before the early returns below, like every hook.
  const dnd = useDragReorder({ ids: items.map((i) => i.id), scrollRef, onReorder: setSavedOrder });
  const byId = new Map(items.map((i) => [i.id, i]));
  const shown = playlistsOn ? dnd.shownIds.map((id) => byId.get(id)).filter((i): i is SavedTrackItem => !!i) : items;

  if (items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12">
        <div className="w-12 h-12 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center text-[#1F6131] mx-auto mb-2.5 shadow-md">
          <Bookmark className="w-6 h-6 stroke-[2]" />
        </div>
        <h2 className="text-[15px] comfort:text-[15px] font-black uppercase text-white tracking-tighter font-sans">
          Nothing Saved Yet
        </h2>
        <p className="text-[11.5px] comfort:text-[12px] text-[#A8A8B8] leading-relaxed max-w-xs mx-auto font-sans mt-1.5">
          Tap the bookmark icon on any track to save it here for later.
        </p>
      </div>
    );
  }

  // An open playlist replaces the whole screen, with its own back button
  if (playlistsOn && openPlaylistId) {
    return (
      <div ref={scrollRef} className="flex-1 flex flex-col h-full bg-[#041208] overflow-y-auto px-3.5 py-2.5 select-none">
        <PlaylistDetail playlistId={openPlaylistId} onOpenTrack={onOpenTrack} scrollRef={scrollRef} />
      </div>
    );
  }

  const tabClass = (on: boolean) =>
    cn(
      'flex items-center gap-1.5 px-2.5 h-7 comfort:h-10 rounded-[4px] text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider cursor-pointer border-[1.5px]',
      on ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'bg-transparent border-transparent text-[#A8A8B8] hover:text-white',
    );

  return (
    <div ref={scrollRef} className="flex-1 flex flex-col h-full bg-[#041208] overflow-y-auto px-3.5 py-2.5 select-none">
      {playlistsOn ? (
        <div className="flex items-center gap-1.5 px-0.5 mb-2">
          <button type="button" onClick={() => setTab('all')} className={tabClass(tab === 'all')}>
            All saved
            <span className="font-mono text-[9.5px] comfort:text-[10.5px] text-[#2ebd54]">{items.length}</span>
          </button>
          <button type="button" onClick={() => { setOpenPlaylistId(null); setTab('playlists'); }} className={tabClass(tab === 'playlists')}>
            Playlists
            <span className="font-mono text-[9.5px] comfort:text-[10.5px] text-[#c99ee8]">{lists.length}</span>
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between px-1 mb-1.5">
          <span className="text-[10.5px] comfort:text-[11.5px] font-sans font-black uppercase tracking-widest text-white">
            Saved
          </span>
          <span className="px-2 py-0.5 rounded-[2px] bg-[#1F6131]/20 border border-[#1F6131] text-[9.5px] comfort:text-[10.5px] font-mono font-bold text-[#2ebd54]">
            {items.length}
          </span>
        </div>
      )}

      {playlistsOn && tab === 'playlists' ? (
        <PlaylistsTab />
      ) : (
        <div className="flex flex-col gap-1.5 pb-24">
          {shown.map((item, index) => (
            <SavedRow
              key={item.id}
              item={item}
              onOpen={() => onOpenTrack(savedItemToTrack(item))}
              onAddToPlaylist={playlistsOn ? () => setAdding(item) : undefined}
              rowRef={playlistsOn ? dnd.rowRef(item.id) : undefined}
              drag={playlistsOn ? dnd.handleProps(item.id, index) : undefined}
              dragging={dnd.draggingId === item.id}
            />
          ))}
        </div>
      )}

      {playlistsOn && adding && <AddToPlaylistSheet item={adding} onClose={() => setAdding(null)} />}
    </div>
  );
};

const SavedRow: React.FC<{
  item: SavedTrackItem; onOpen: () => void; onAddToPlaylist?: () => void;
  /** Playlists on: the row can be dragged by its handle. */
  rowRef?: (el: HTMLElement | null) => void; drag?: DragHandleProps; dragging?: boolean;
}> = ({ item, onOpen, onAddToPlaylist, rowRef, drag, dragging }) => {
  const artist = displayArtist(item.artist, item.title);
  return (
  <div
    ref={rowRef}
    onClick={onOpen}
    className={cn(
      'flex items-center gap-2.5 p-3 rounded-[4px] border-[1.5px] cursor-pointer transition-colors',
      dragging ? 'border-[#7424A9] bg-[#1a1a2e] shadow-lg relative z-10' : 'border-[#47106B]/50 bg-[#041208]/80 hover:bg-[#1a1a2e]/50 hover:border-[#7424A9]',
      drag && 'gap-2 pl-1.5',
    )}
  >
    {drag && <DragHandle title={item.title} drag={drag} />}
    <div className="w-11 h-11 rounded-[3px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
      {item.coverArt ? (
        <img src={item.coverArt} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
      ) : (
        <Disc className="w-4 h-4 text-[#A8A8B8]" />
      )}
    </div>

    <div className="flex-1 min-w-0">
      <p className="text-[12.5px] comfort:text-[13px] font-bold text-white truncate font-sans leading-tight">{item.title}</p>
      {/* The artist's name opens their page, like everywhere else. The paragraph must not clip: the link has a bigger tap area than its words. */}
      <p className="text-[11px] comfort:text-[12px] text-[#A8A8B8] font-sans mt-0.5">
        <ArtistLink name={artist.name} trackId={item.id} />
      </p>
      <TempoKeyLine bpm={item.bpm} keyName={item.key} />
      {item.savedFromQuery && (
        <p className="text-[9.5px] comfort:text-[10.5px] text-[#c99ee8]/80 font-sans mt-0.5 leading-snug line-clamp-2">
          via search: {item.savedFromQuery}
        </p>
      )}
    </div>

    <div className="flex items-center gap-1.5 shrink-0">
      <div className="flex flex-col items-center min-w-[28px] comfort:hidden">
        <span className="text-[11px] comfort:text-[12px] font-black text-white tabular-nums leading-none">{item.bpm}</span>
        <span className="text-[7px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] mt-0.5">BPM</span>
      </div>
      {item.key && (
        <div className="flex flex-col items-center min-w-[28px] comfort:hidden">
          <span className="text-[11px] comfort:text-[12px] font-black text-white tabular-nums leading-none">{item.key}</span>
          <span className="text-[7px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] mt-0.5">Key</span>
        </div>
      )}
      {onAddToPlaylist && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAddToPlaylist();
          }}
          className="w-7 h-7 comfort:w-10 comfort:h-10 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 bg-[#041208] text-[#c99ee8] cursor-pointer hover:text-white hover:border-[#7424A9] transition-colors"
          title="Add to a playlist"
          aria-label="Add to a playlist"
        >
          <ListPlus className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggleSaved(item);
        }}
        className="w-7 h-7 comfort:w-10 comfort:h-10 flex items-center justify-center rounded-[4px] border-[1.5px] bg-[#1F6131]/20 border-[#1F6131] text-[#2ebd54] cursor-pointer hover:bg-red-950/40 hover:border-red-500/50 hover:text-red-300 transition-colors"
        title="Remove from Saved"
        aria-label="Remove from Saved"
      >
        <Bookmark className="w-3.5 h-3.5 fill-current" />
      </button>
    </div>
  </div>
  );
};
