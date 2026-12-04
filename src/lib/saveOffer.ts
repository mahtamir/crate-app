// "Saved - add to a playlist?": the track that was just saved, kept for a few seconds so one bar (components/SaveOfferBar) can offer a
// playlist for it. Only used when playlists are on (CRATE_PLAYLISTS=1). Saving itself is unchanged and still one tap: nothing here
// writes to the Saved list or to a playlist, it only remembers what to offer.
import { useSyncExternalStore } from 'react';
import type { SavedTrackItem } from './collections';
import { playlistsEnabled } from './uiFlags';

const SHOW_MS = 5000;

let offer: SavedTrackItem | null = null;
let timer: number | undefined;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const stopTimer = () => { if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; } };

/** Offer a playlist for this just-saved track. A newer save replaces the offer (they never stack). */
export function offerAddToPlaylist(item: SavedTrackItem): void {
  stopTimer();
  offer = item;
  timer = window.setTimeout(() => clearOffer(), SHOW_MS);
  emit();
}

/**
 * Every Save button calls this right after it toggles a track (`nowSaved` is what toggleSaved returned). Playlists off: does nothing at all.
 * Saved: offers a playlist for a few seconds. Unsaved: takes that track's offer away.
 */
export function noteSaveToggle(item: SavedTrackItem, nowSaved: boolean): void {
  if (!playlistsEnabled()) return;
  if (nowSaved) offerAddToPlaylist(item);
  else clearOffer(item.id);
}

/** Keep the offer on screen (no countdown): used while the playlist list is open. */
export function holdOffer(): void {
  stopTimer();
}

/** Take the offer away. With an id, only when the offer is for that track (an unsave of some other track must not close it). */
export function clearOffer(id?: string): void {
  if (id && offer?.id !== id) return;
  stopTimer();
  if (!offer) return;
  offer = null;
  emit();
}

export function useSaveOffer(): SavedTrackItem | null {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => offer, () => null);
}
