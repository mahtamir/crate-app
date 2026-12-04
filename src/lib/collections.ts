// Generic saved-items store, backed by localStorage (per-browser, no account needed).
// "Saved" below is just the one built-in collection; a later phase can add user-created
// playlists as more entries in `collections` without changing this module's shape.
import { useSyncExternalStore } from 'react';
import type { Track } from '../types';
import { logTrackEvent } from './tracking';
import { pushSave, pushUnsave, pushSavedOrder } from './savedPush';

export interface SavedTrackItem {
  id: string;                  // stable identity (a Track's id); used to dedupe within a collection
  artist: string;
  title: string;
  bpm: number;
  key?: string;
  key_name?: string;
  energy?: number;
  danceability?: number;
  valence?: number;
  loudness?: number;
  album_title?: string;
  /** The record label, when it was known at the time. Without it a track opened from Saved would show no label badge. */
  label?: string;
  coverArt: string | null;
  previewUrl: string | null;
  spotify_url?: string;
  full_track_url?: string;
  full_track_link?: string;
  savedAt: string;
  /** The search that was active when this was saved (e.g. "Ignez - Euphoria"), if any - lets
   *  someone reopen the Saved list and remember why they saved a given track. */
  savedFromQuery?: string;
}

export interface Collection {
  id: string;
  name: string;
  createdAt: string;
  itemIds: string[];           // newest saved first
}

interface Store {
  version: 1;
  items: Record<string, SavedTrackItem>;      // itemId -> item, shared across collections
  collections: Record<string, Collection>;    // collectionId -> collection
}

const STORAGE_KEY = 'crate.collections.v1';
export const SAVED_COLLECTION_ID = 'saved';

function emptyStore(): Store {
  return {
    version: 1,
    items: {},
    collections: {
      [SAVED_COLLECTION_ID]: { id: SAVED_COLLECTION_ID, name: 'Saved', createdAt: new Date().toISOString(), itemIds: [] },
    },
  };
}

function load(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<Store>;
    const base = emptyStore();
    return {
      version: 1,
      items: parsed.items ?? base.items,
      collections: { ...base.collections, ...parsed.collections },
    };
  } catch {
    // Corrupt data or storage unavailable (e.g. private browsing) - start fresh rather than crash
    return emptyStore();
  }
}

let store = load();
const listeners = new Set<() => void>();

// Cached snapshots so useSyncExternalStore sees a stable reference between actual changes
let savedIdsCache = new Set(store.collections[SAVED_COLLECTION_ID].itemIds);
let savedItemsCache: SavedTrackItem[] = rebuildItems();

function rebuildItems(): SavedTrackItem[] {
  return store.collections[SAVED_COLLECTION_ID].itemIds
    .map((id) => store.items[id])
    .filter((i): i is SavedTrackItem => !!i);
}

function refreshCaches() {
  savedIdsCache = new Set(store.collections[SAVED_COLLECTION_ID].itemIds);
  savedItemsCache = rebuildItems();
}

function notifyListeners() {
  listeners.forEach((l) => l());
}

/** Call after a local mutation: persists, refreshes cached snapshots, and notifies subscribers. */
function commit() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage full or unavailable - the toggle still works for this tab, just won't persist
  }
  refreshCaches();
  notifyListeners();
}

if (typeof window !== 'undefined') {
  // Keep other open tabs in sync when one of them saves/unsaves something
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      store = load();
      refreshCaches();
      notifyListeners();
    }
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Wipes every saved item, on every collection - used only when a brand-new invite code is
 * redeemed on this browser, so a fresh tester doesn't inherit whatever was saved here before
 * (a previous tester on the same shared/family device, or the admin's own testing).
 */
export function clearAllSaved(): void {
  store = emptyStore();
  commit();
}

/** The saved list as it is now - what the sync uploads the first time a browser syncs. */
export function getSavedItems(): SavedTrackItem[] {
  return [...savedItemsCache];
}

/**
 * Replaces the Saved list with the server's copy (newest first). Used by the login sync, so it
 * writes no usage events: nothing here is something the tester just did.
 */
export function replaceSavedFromServer(items: SavedTrackItem[]): void {
  const saved = store.collections[SAVED_COLLECTION_ID];
  const keep = new Set(Object.entries(store.collections).filter(([id]) => id !== SAVED_COLLECTION_ID).flatMap(([, c]) => c.itemIds));
  const nextItems: Record<string, SavedTrackItem> = {};
  for (const id of keep) if (store.items[id]) nextItems[id] = store.items[id];
  for (const item of items) nextItems[item.id] = item;
  store.items = nextItems;
  saved.itemIds = items.map((i) => i.id);
  commit();
}

/**
 * Puts the Saved list in the order the tester dragged it to (CRATE_PLAYLISTS only). `orderedIds` is the whole list as dragged; any saved
 * track it leaves out keeps its place after the others, and an id that is not saved is ignored, so nothing can be added or lost here.
 */
export function setSavedOrder(orderedIds: string[]): void {
  const saved = store.collections[SAVED_COLLECTION_ID];
  const have = new Set(saved.itemIds);
  const listed = orderedIds.filter((id, i) => have.has(id) && orderedIds.indexOf(id) === i);
  const listedSet = new Set(listed);
  const next = [...listed, ...saved.itemIds.filter((id) => !listedSet.has(id))];
  if (next.length === saved.itemIds.length && next.every((v, i) => v === saved.itemIds[i])) return;
  saved.itemIds = next;
  commit();
  pushSavedOrder(next);
}

export function isSaved(id: string, collectionId: string = SAVED_COLLECTION_ID): boolean {
  return store.collections[collectionId]?.itemIds.includes(id) ?? false;
}

/** Adds/removes an item from a collection (default: the built-in Saved collection). Returns the new saved state. */
export function toggleSaved(item: SavedTrackItem, collectionId: string = SAVED_COLLECTION_ID): boolean {
  const collection = store.collections[collectionId];
  if (!collection) return false;
  const already = collection.itemIds.includes(item.id);
  if (already) {
    collection.itemIds = collection.itemIds.filter((id) => id !== item.id);
    const stillReferenced = Object.values(store.collections).some((c) => c.itemIds.includes(item.id));
    if (!stillReferenced) delete store.items[item.id];
  } else {
    store.items[item.id] = item;
    collection.itemIds = [item.id, ...collection.itemIds];
  }
  commit();
  logTrackEvent(already ? 'unsave' : 'save');
  // Mirror to the server so the list follows the tester's login to other browsers
  if (collectionId === SAVED_COLLECTION_ID) {
    if (already) pushUnsave(item.id);
    else pushSave(item);
  }
  return !already;
}

export function useIsSaved(id: string | undefined | null): boolean {
  return useSyncExternalStore(subscribe, () => (id ? savedIdsCache.has(id) : false));
}

export function useSavedItems(): SavedTrackItem[] {
  return useSyncExternalStore(subscribe, () => savedItemsCache);
}

export function useSavedCount(): number {
  return useSyncExternalStore(subscribe, () => savedItemsCache.length);
}

/**
 * Builds a saveable snapshot from a Track. Returns null when the track has no stable id to save
 * under (the live "currently playing seed" placeholder uses a transient id; callers pass an
 * explicit idOverride - the seed's real database id - to save it anyway).
 */
export function trackToSavedItem(
  track: Pick<Track, 'id' | 'artist' | 'title' | 'bpm' | 'key' | 'key_name' | 'energy' | 'danceability' | 'valence' | 'loudness' | 'album_title' | 'label' | 'coverArt' | 'previewUrl' | 'spotify_url' | 'full_track_url' | 'full_track_link'>,
  idOverride?: string,
  savedFromQuery?: string,
): SavedTrackItem | null {
  const id = idOverride ?? track.id;
  if (!id || id === 'seed-track-reference') return null;
  return {
    id,
    artist: track.artist,
    title: track.title,
    bpm: track.bpm,
    key: track.key,
    key_name: track.key_name,
    energy: track.energy,
    danceability: track.danceability,
    valence: track.valence,
    loudness: track.loudness,
    album_title: track.album_title,
    label: track.label?.trim() || undefined,
    coverArt: track.coverArt,
    previewUrl: track.previewUrl,
    spotify_url: track.spotify_url,
    full_track_url: track.full_track_url,
    full_track_link: track.full_track_link,
    savedAt: new Date().toISOString(),
    savedFromQuery: savedFromQuery?.trim() || undefined,
  };
}

/** Turns a saved snapshot back into a Track so it can be opened in the same full-screen player. */
export function savedItemToTrack(item: SavedTrackItem): Track {
  return {
    id: item.id,
    track_id: item.id,
    artist: item.artist,
    title: item.title,
    label: item.label ?? '',
    bpm: item.bpm,
    key: item.key,
    key_name: item.key_name,
    energy: item.energy,
    danceability: item.danceability,
    valence: item.valence,
    loudness: item.loudness,
    album_title: item.album_title,
    coverArt: item.coverArt,
    previewUrl: item.previewUrl,
    preview_url: item.previewUrl,
    spotify_url: item.spotify_url,
    full_track_url: item.full_track_url,
    full_track_link: item.full_track_link,
    savedFromQuery: item.savedFromQuery,
  };
}
