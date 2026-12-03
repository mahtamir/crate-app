import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Check, Disc, GripVertical, ListMusic, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useSavedItems, savedItemToTrack, type SavedTrackItem } from '../lib/collections';
import {
  MAX_NAME_LENGTH, MAX_PLAYLISTS, MAX_ITEMS_PER_PLAYLIST, addToPlaylist, createPlaylist, deletePlaylist, moveInList, playlistSize,
  removeFromPlaylist, renamePlaylist, resolvePlaylistItems, setOpenPlaylistId, setPlaylistOrder, usePlaylists,
} from '../lib/playlists';
import { displayArtist } from '../lib/trackDisplay';
import { ArtistLink } from './ArtistLink';
import { cn } from '../lib/utils';
import type { Track } from '../types';

/**
 * Playlists inside Saved (only when the server has CRATE_PLAYLISTS=1): a named list of saved tracks in an order the DJ sets by dragging.
 * Nothing here changes the Saved list or any ranking - a playlist only holds track ids, and removing a track from one leaves it saved.
 */

const label = 'text-[10.5px] comfort:text-[11.5px] font-sans font-black uppercase tracking-widest';
const inputClass = 'flex-1 min-w-0 h-9 comfort:h-10 px-2.5 rounded-[4px] bg-[#041208] border-[1.5px] border-[#47106B] text-[12.5px] comfort:text-[13px] text-white font-sans placeholder:text-[#A8A8B8]/60 outline-none focus:border-[#7424A9]';

const trackWord = (n: number) => `${n} ${n === 1 ? 'track' : 'tracks'}`;

/** A name box with Create / Cancel, used on the Playlists tab and in the add-to-playlist sheet. */
const NewPlaylistForm: React.FC<{ onCreate: (name: string) => void; onCancel: () => void }> = ({ onCreate, onCancel }) => {
  const [name, setName] = useState('');
  const submit = () => { if (name.trim()) onCreate(name); };
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        autoFocus
        value={name}
        maxLength={MAX_NAME_LENGTH}
        onChange={(e) => setName(e.target.value)}
        placeholder="Playlist name"
        aria-label="Playlist name"
        className={inputClass}
      />
      <button
        type="submit"
        disabled={!name.trim()}
        className="h-9 comfort:h-10 px-3 rounded-[4px] border-[1.5px] border-[#1F6131] bg-[#1F6131]/20 text-[#2ebd54] text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40 disabled:cursor-default"
      >
        Create
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="h-9 w-9 comfort:h-10 comfort:w-10 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white cursor-pointer"
        aria-label="Cancel"
      >
        <X className="w-4 h-4" />
      </button>
    </form>
  );
};

// ---- the Playlists tab ----------------------------------------------------------------------------------------------------

export const PlaylistsTab: React.FC = () => {
  const lists = usePlaylists();
  const saved = useSavedItems();
  const [creating, setCreating] = useState(false);
  const atLimit = lists.length >= MAX_PLAYLISTS;

  return (
    <div className="flex flex-col gap-1.5 pb-24">
      {creating ? (
        <div className="p-2.5 rounded-[4px] border-[1.5px] border-[#47106B]/50 bg-[#1a1a2e]/40">
          <NewPlaylistForm onCreate={(n) => { if (createPlaylist(n)) setCreating(false); }} onCancel={() => setCreating(false)} />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setCreating(true)}
          disabled={atLimit}
          className="flex items-center gap-2 h-11 px-3 rounded-[4px] border-[1.5px] border-dashed border-[#47106B] text-[#c99ee8] hover:border-[#7424A9] hover:text-white text-[11.5px] comfort:text-[12px] font-sans font-bold cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >
          <Plus className="w-4 h-4" />
          {atLimit ? `You have ${MAX_PLAYLISTS} playlists, the most there can be` : 'New playlist'}
        </button>
      )}

      {lists.length === 0 && !creating && (
        <p className="px-1 pt-3 text-[11.5px] comfort:text-[12px] text-[#A8A8B8] leading-relaxed font-sans">
          No playlists yet. Make one, then add saved tracks to it with the <span className="text-white font-bold">+</span> on each saved track.
          Drag the handle on a track to put the playlist in the order you would play it.
        </p>
      )}

      {lists.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => setOpenPlaylistId(p.id)}
          className="flex items-center gap-2.5 p-3 rounded-[4px] border-[1.5px] border-[#47106B]/50 bg-[#041208]/80 hover:bg-[#1a1a2e]/50 hover:border-[#7424A9] cursor-pointer text-left transition-colors"
        >
          <div className="w-11 h-11 rounded-[3px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center text-[#c99ee8]">
            <ListMusic className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[12.5px] comfort:text-[13px] font-bold text-white truncate font-sans leading-tight">{p.name}</p>
            <p className="text-[11px] comfort:text-[12px] text-[#A8A8B8] font-sans mt-0.5">{trackWord(playlistSize(p, saved))}</p>
          </div>
          <ChevronRight className="w-4 h-4 text-[#A8A8B8] shrink-0" />
        </button>
      ))}
    </div>
  );
};

// ---- one playlist ---------------------------------------------------------------------------------------------------------

interface DragState { id: string; order: string[] }

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export const PlaylistDetail: React.FC<{
  playlistId: string;
  onOpenTrack: (track: Track) => void;
  /** The scrolling box the list sits in, so a drag near its edge can scroll it. */
  scrollRef: React.RefObject<HTMLElement | null>;
}> = ({ playlistId, onOpenTrack, scrollRef }) => {
  const lists = usePlaylists();
  const saved = useSavedItems();
  const playlist = lists.find((p) => p.id === playlistId) ?? null;
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const lastY = useRef(0);
  const rows = useRef(new Map<string, HTMLElement>());

  // A playlist deleted on another browser while it is open: close it
  useEffect(() => { if (!playlist) setOpenPlaylistId(null); }, [playlist]);

  // While a row is being dragged near the top or bottom edge of the screen, keep scrolling that way
  useEffect(() => {
    if (!drag) return;
    const timer = window.setInterval(() => {
      const box = scrollRef.current;
      if (!box) return;
      const r = box.getBoundingClientRect();
      const y = lastY.current;
      if (y < r.top + 56) box.scrollTop -= 10;
      else if (y > r.bottom - 56) box.scrollTop += 10;
    }, 16);
    return () => window.clearInterval(timer);
  }, [!!drag, scrollRef]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!playlist) return null;
  const items = resolvePlaylistItems(playlist, saved);
  const byId = new Map(items.map((i) => [i.id, i]));
  const shown = drag ? drag.order.map((id) => byId.get(id)).filter((i): i is SavedTrackItem => !!i) : items;

  const startDrag = (e: React.PointerEvent<HTMLElement>, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer that cannot be captured still drags while it stays on the handle */ }
    lastY.current = e.clientY;
    const next = { id, order: items.map((i) => i.id) };
    dragRef.current = next;
    setDrag(next);
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    lastY.current = e.clientY;
    // Where the dragged row belongs: after every other row whose middle is above the pointer
    const others = d.order.filter((x) => x !== d.id);
    let target = 0;
    for (const oid of others) {
      const el = rows.current.get(oid);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (e.clientY > r.top + r.height / 2) target++;
    }
    const order = [...others];
    order.splice(target, 0, d.id);
    if (!sameOrder(order, d.order)) {
      const next = { id: d.id, order };
      dragRef.current = next;
      setDrag(next);
    }
  };

  const endDrag = (apply: boolean) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (d && apply) setPlaylistOrder(playlist.id, d.order);
  };

  const keyMove = (e: React.KeyboardEvent<HTMLElement>, index: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const to = e.key === 'ArrowUp' ? index - 1 : index + 1;
    setPlaylistOrder(playlist.id, moveInList(items.map((i) => i.id), index, to));
  };

  const saveName = () => {
    if (draft.trim()) renamePlaylist(playlist.id, draft);
    setRenaming(false);
  };

  return (
    <div className="flex flex-col pb-24">
      <div className="flex items-center gap-1.5 mb-2">
        <button
          type="button"
          onClick={() => setOpenPlaylistId(null)}
          className="w-8 h-8 comfort:w-10 comfort:h-10 shrink-0 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white cursor-pointer"
          aria-label="Back to playlists"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        {renaming ? (
          <form className="flex-1 min-w-0 flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
            <input autoFocus value={draft} maxLength={MAX_NAME_LENGTH} onChange={(e) => setDraft(e.target.value)} aria-label="Playlist name" className={inputClass} />
            <button type="submit" className="h-9 comfort:h-10 px-3 rounded-[4px] border-[1.5px] border-[#1F6131] bg-[#1F6131]/20 text-[#2ebd54] text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider cursor-pointer">Save</button>
          </form>
        ) : (
          <>
            <div className="flex-1 min-w-0">
              <p className="text-[14px] comfort:text-[15px] font-black text-white truncate font-sans leading-tight">{playlist.name}</p>
              <p className="text-[10.5px] comfort:text-[11.5px] text-[#A8A8B8] font-sans">{trackWord(items.length)}</p>
            </div>
            <button
              type="button"
              onClick={() => { setDraft(playlist.name); setRenaming(true); }}
              className="w-8 h-8 comfort:w-10 comfort:h-10 shrink-0 flex items-center justify-center rounded-[4px] border-[1.5px] border-transparent text-[#A8A8B8] hover:text-white hover:border-[#47106B] cursor-pointer"
              aria-label="Rename playlist"
              title="Rename"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="w-8 h-8 comfort:w-10 comfort:h-10 shrink-0 flex items-center justify-center rounded-[4px] border-[1.5px] border-transparent text-[#A8A8B8] hover:text-red-300 hover:border-red-500/50 cursor-pointer"
              aria-label="Delete playlist"
              title="Delete playlist"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>

      {confirmDelete && (
        <div className="mb-2 p-2.5 rounded-[4px] border-[1.5px] border-red-500/50 bg-red-950/30 flex items-center gap-2">
          <p className="flex-1 text-[11px] comfort:text-[12px] text-white font-sans leading-snug">Delete this playlist? The tracks stay in Saved.</p>
          <button
            type="button"
            onClick={() => deletePlaylist(playlist.id)}
            className="h-8 comfort:h-10 px-3 rounded-[4px] border-[1.5px] border-red-500/60 text-red-300 text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider cursor-pointer"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(false)}
            className="h-8 comfort:h-10 px-3 rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider cursor-pointer"
          >
            Keep
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <p className="px-1 pt-3 text-[11.5px] comfort:text-[12px] text-[#A8A8B8] leading-relaxed font-sans">
          Nothing in this playlist yet. Go to All saved and tap the <span className="text-white font-bold">+</span> on a track to add it here.
        </p>
      ) : (
        <>
          <p className="px-1 mb-1.5 text-[10px] comfort:text-[11.5px] text-[#A8A8B8]/80 font-sans">Hold the handle on the left and drag a track to move it.</p>
          <div className="flex flex-col gap-1.5">
            {shown.map((item, index) => {
              const artist = displayArtist(item.artist, item.title);
              const dragging = drag?.id === item.id;
              return (
                <div
                  key={item.id}
                  ref={(el) => { if (el) rows.current.set(item.id, el); else rows.current.delete(item.id); }}
                  onClick={() => onOpenTrack(savedItemToTrack(item))}
                  className={cn(
                    'flex items-center gap-2 p-2.5 rounded-[4px] border-[1.5px] bg-[#041208]/80 cursor-pointer transition-colors',
                    dragging ? 'border-[#7424A9] bg-[#1a1a2e] shadow-lg relative z-10' : 'border-[#47106B]/50 hover:bg-[#1a1a2e]/50 hover:border-[#7424A9]',
                  )}
                >
                  <button
                    type="button"
                    onPointerDown={(e) => startDrag(e, item.id)}
                    onPointerMove={moveDrag}
                    onPointerUp={() => endDrag(true)}
                    onPointerCancel={() => endDrag(false)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => keyMove(e, index)}
                    style={{ touchAction: 'none' }}
                    className="w-8 h-10 comfort:w-10 comfort:h-10 shrink-0 flex items-center justify-center rounded-[3px] text-[#A8A8B8] hover:text-white cursor-grab active:cursor-grabbing"
                    aria-label={`Move ${item.title}. Use the up and down arrow keys, or drag.`}
                    title="Drag to move"
                  >
                    <GripVertical className="w-4 h-4" />
                  </button>
                  <span className="w-4 comfort:w-5 shrink-0 text-center text-[10.5px] comfort:text-[11.5px] font-mono font-bold text-[#c99ee8] tabular-nums">{index + 1}</span>
                  <div className="w-10 h-10 rounded-[3px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
                    {item.coverArt ? (
                      <img src={item.coverArt} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
                    ) : (
                      <Disc className="w-4 h-4 text-[#A8A8B8]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] comfort:text-[13px] font-bold text-white truncate font-sans leading-tight">{item.title}</p>
                    <p className="text-[10.5px] comfort:text-[11.5px] text-[#A8A8B8] font-sans mt-0.5 truncate"><ArtistLink name={artist.name} trackId={item.id} /></p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex flex-col items-center min-w-[26px] comfort:min-w-[36px]">
                      <span className="text-[11px] comfort:text-[12px] font-black text-white tabular-nums leading-none">{item.bpm}</span>
                      <span className="text-[7px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] mt-0.5">BPM</span>
                    </div>
                    {item.key && (
                      <div className="flex flex-col items-center min-w-[26px] comfort:min-w-[36px]">
                        <span className="text-[11px] comfort:text-[12px] font-black text-white tabular-nums leading-none">{item.key}</span>
                        <span className="text-[7px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] mt-0.5">Key</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); removeFromPlaylist(playlist.id, item.id); }}
                      className="w-7 h-7 comfort:w-10 comfort:h-10 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-red-300 hover:border-red-500/50 cursor-pointer"
                      aria-label="Take out of this playlist"
                      title="Take out of this playlist (stays in Saved)"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

// ---- "add to playlist" sheet ----------------------------------------------------------------------------------------------

/** Opens from the + on a saved track. Tap a playlist to put the track in it (a tick shows it is there) or tap again to take it out. */
export const AddToPlaylistSheet: React.FC<{ item: SavedTrackItem; onClose: () => void }> = ({ item, onClose }) => {
  const lists = usePlaylists();
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const atLimit = lists.length >= MAX_PLAYLISTS;

  const toggle = (id: string, has: boolean) => {
    setNote(null);
    if (has) { removeFromPlaylist(id, item.id); return; }
    if (!addToPlaylist(id, item.id)) setNote(`A playlist holds at most ${MAX_ITEMS_PER_PLAYLIST} tracks.`);
  };

  return (
    <div className="fixed inset-0 z-[55] flex items-end justify-center bg-black/60" onClick={onClose} role="dialog" aria-modal="true" aria-label="Add to playlist">
      <div
        className="w-full max-w-md max-h-[75vh] flex flex-col rounded-t-[8px] border-[1.5px] border-b-0 border-[#47106B] bg-[#0b1a10] p-3.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2 mb-2.5">
          <div className="flex-1 min-w-0">
            <p className={cn(label, 'text-white')}>Add to playlist</p>
            <p className="text-[11px] comfort:text-[12px] text-[#A8A8B8] font-sans truncate mt-0.5">{item.title}</p>
          </div>
          <button type="button" onClick={onClose} className="h-8 comfort:h-10 px-3 rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider cursor-pointer">
            Done
          </button>
        </div>

        <div className="flex-1 overflow-y-auto flex flex-col gap-1.5 pb-1">
          {creating ? (
            <div className="p-2.5 rounded-[4px] border-[1.5px] border-[#47106B]/50 bg-[#1a1a2e]/40">
              <NewPlaylistForm
                onCreate={(n) => { if (createPlaylist(n, item.id)) setCreating(false); }}
                onCancel={() => setCreating(false)}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              disabled={atLimit}
              className="flex items-center gap-2 h-11 px-3 rounded-[4px] border-[1.5px] border-dashed border-[#47106B] text-[#c99ee8] hover:border-[#7424A9] hover:text-white text-[11.5px] comfort:text-[12px] font-sans font-bold cursor-pointer disabled:opacity-40 disabled:cursor-default"
            >
              <Plus className="w-4 h-4" />
              {atLimit ? `You have ${MAX_PLAYLISTS} playlists, the most there can be` : 'New playlist with this track'}
            </button>
          )}

          {lists.map((p) => {
            const has = p.itemIds.includes(item.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => toggle(p.id, has)}
                aria-pressed={has}
                className={cn(
                  'flex items-center gap-2.5 h-12 px-3 rounded-[4px] border-[1.5px] text-left cursor-pointer transition-colors',
                  has ? 'border-[#1F6131] bg-[#1F6131]/15' : 'border-[#47106B]/50 bg-[#041208]/80 hover:border-[#7424A9]',
                )}
              >
                <ListMusic className="w-4 h-4 text-[#c99ee8] shrink-0" />
                <span className="flex-1 min-w-0 truncate text-[12.5px] comfort:text-[13px] font-bold text-white font-sans">{p.name}</span>
                <span className="text-[10.5px] comfort:text-[11.5px] text-[#A8A8B8] font-sans shrink-0">{p.itemIds.length}</span>
                <span className={cn('w-5 h-5 shrink-0 rounded-full flex items-center justify-center border-[1.5px]', has ? 'bg-[#1F6131] border-[#2ebd54] text-white' : 'border-[#47106B]')}>
                  {has && <Check className="w-3 h-3" />}
                </span>
              </button>
            );
          })}
          {note && <p className="text-[11px] comfort:text-[12px] text-[#e0b341] font-sans px-1">{note}</p>}
        </div>
      </div>
    </div>
  );
};
