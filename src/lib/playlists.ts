// Playlists: named, ordered lists of saved tracks. Only available when the server was started with CRATE_PLAYLISTS=1 (see uiFlags).
//
// A playlist holds track ids only. The track details come from the Saved list, so a track that is no longer saved simply stops showing in
// its playlists (it is never deleted from Saved by anything in this file, and nothing here writes to the Saved list at all).
//
// Kept in this browser (localStorage) and copied to the server under the tester's login, the same way saved tracks are. The server copy is
// replaced a whole playlist at a time, and the newer copy of a playlist wins. A change that cannot reach the server flips a "dirty" flag, and
// the next sync then uploads this browser's playlists instead of replacing them with the server's older ones.
import { useSyncExternalStore } from 'react';
import axios from 'axios';
import type { SavedTrackItem } from './collections';

export interface Playlist {
  id: string;
  name: string;
  /** Saved-track ids in playing order. */
  itemIds: string[];
  /** ISO time of the last change; the server keeps the newer copy. */
  updatedAt: string;
}

// The server's limits (engine/playlists.ts), checked here too so the app says no before the server has to.
export const MAX_PLAYLISTS = 50;
export const MAX_ITEMS_PER_PLAYLIST = 300;
export const MAX_NAME_LENGTH = 60;

const STORAGE_KEY = 'crate.playlists.v1';
const SYNC_KEY = 'crate.playlistsSync.v1';
const DEVICE_KEY = 'crate.device.v1';

interface Store { version: 1; playlists: Playlist[] }

function isPlaylist(p: unknown): p is Playlist {
  const r = p as Playlist | null;
  return !!r && typeof r.id === 'string' && typeof r.name === 'string' && Array.isArray(r.itemIds) && r.itemIds.every((i) => typeof i === 'string') && typeof r.updatedAt === 'string';
}

function load(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && Array.isArray(parsed.playlists)) return { version: 1, playlists: parsed.playlists.filter(isPlaylist) };
  } catch {
    // Corrupt data or storage unavailable - start empty rather than crash
  }
  return { version: 1, playlists: [] };
}

let store: Store = load();
let snapshot: Playlist[] = store.playlists;
let rev = 0;                       // counts local changes, so a sync that finishes after one never overwrites it
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function commit(next: Playlist[]): void {
  store = { version: 1, playlists: next };
  snapshot = next;
  rev++;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch { /* storage full or unavailable - works for this tab, just won't persist */ }
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  // Keep other open tabs in step
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      store = load();
      snapshot = store.playlists;
      listeners.forEach((l) => l());
    }
  });
}

// ---- server copy -----------------------------------------------------------------------------------------------------------

function deviceId(): string | null {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    return raw ? JSON.parse(raw)?.deviceId ?? null : null;
  } catch {
    return null;
  }
}

interface SyncState { deviceId: string | null; dirty: boolean }

function readSyncState(): SyncState {
  try {
    const parsed = JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null');
    return { deviceId: typeof parsed?.deviceId === 'string' ? parsed.deviceId : null, dirty: !!parsed?.dirty };
  } catch {
    return { deviceId: null, dirty: false };
  }
}

function writeSyncState(s: SyncState): void {
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(s)); } catch { /* the merge is simply redone next time, which is safe */ }
}

function markDirty(): void {
  writeSyncState({ deviceId: readSyncState().deviceId ?? deviceId(), dirty: true });
}

function send(path: string, body: Record<string, unknown>): void {
  const id = deviceId();
  if (!id) return;
  axios.post(path, { deviceId: id, ...body }).catch(markDirty);
}

/** Forget this browser's playlists (and its sync marker): used when a different invite code is redeemed here, like the Saved list. */
export function clearAllPlaylists(): void {
  setOpenPlaylistId(null);
  commit([]);
  try { localStorage.removeItem(SYNC_KEY); } catch { /* nothing to clear */ }
}

/** Runs when the app opens (and the server has playlists on). Never throws; a server that cannot be reached leaves this browser's list as it is. */
export async function syncPlaylistsWithServer(id: string): Promise<void> {
  const state = readSyncState();
  const needsUpload = state.deviceId !== id || state.dirty;
  const startedAt = rev;
  try {
    const res = needsUpload
      ? await axios.post('/api/playlists/merge', { deviceId: id, playlists: snapshot })
      : await axios.get('/api/playlists', { params: { deviceId: id } });
    const list: unknown[] = Array.isArray(res.data?.playlists) ? res.data.playlists : [];
    if (rev !== startedAt) {
      // Something was changed here while this was in flight: keep it, and let the next sync send it
      writeSyncState({ deviceId: id, dirty: true });
      return;
    }
    // Replacing the list is not a local edit, so it must not count as one
    store = { version: 1, playlists: list.filter(isPlaylist) };
    snapshot = store.playlists;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch { /* see commit */ }
    listeners.forEach((l) => l());
    writeSyncState({ deviceId: id, dirty: false });
  } catch {
    // Offline, server busy, or playlists switched off there: keep what this browser has
  }
}

// ---- which playlist is open ------------------------------------------------------------------------------------------------
// Kept here (not inside the Saved screen) so the browser's Back button, which App owns, can close an open playlist first.

let openId: string | null = null;
const openListeners = new Set<() => void>();

export function setOpenPlaylistId(id: string | null): void {
  if (openId === id) return;
  openId = id;
  openListeners.forEach((l) => l());
}

export function useOpenPlaylistId(): string | null {
  return useSyncExternalStore((fn) => { openListeners.add(fn); return () => openListeners.delete(fn); }, () => openId, () => null);
}

// ---- reading ---------------------------------------------------------------------------------------------------------------

export function usePlaylists(): Playlist[] {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

export function getPlaylists(): Playlist[] {
  return snapshot;
}

/** A playlist's tracks in playing order, taken from the Saved list. A track that is no longer saved is left out. */
export function resolvePlaylistItems(playlist: Playlist, savedItems: SavedTrackItem[]): SavedTrackItem[] {
  const byId = new Map(savedItems.map((i) => [i.id, i]));
  const out: SavedTrackItem[] = [];
  for (const id of playlist.itemIds) {
    const item = byId.get(id);
    if (item) out.push(item);
  }
  return out;
}

/** How many of a playlist's tracks are still saved - what the playlist list shows as its size. */
export function playlistSize(playlist: Playlist, savedItems: SavedTrackItem[]): number {
  return resolvePlaylistItems(playlist, savedItems).length;
}

// ---- changing --------------------------------------------------------------------------------------------------------------

function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}

function newId(): string {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Replaces one playlist with an edited copy, stamps it, and sends it to the server. */
function update(id: string, edit: (p: Playlist) => Playlist | null): void {
  const current = snapshot.find((p) => p.id === id);
  if (!current) return;
  const next = edit(current);
  if (!next) return;
  const stamped: Playlist = { ...next, updatedAt: new Date().toISOString() };
  commit(snapshot.map((p) => (p.id === id ? stamped : p)));
  send('/api/playlists/save', { playlist: stamped });
}

/** Makes a playlist, optionally starting with one saved track. Returns it, or null when the name is empty or the limit is reached. */
export function createPlaylist(name: string, firstItemId?: string): Playlist | null {
  const clean = cleanName(name);
  if (!clean || snapshot.length >= MAX_PLAYLISTS) return null;
  const playlist: Playlist = { id: newId(), name: clean, itemIds: firstItemId ? [firstItemId] : [], updatedAt: new Date().toISOString() };
  commit([...snapshot, playlist]);
  send('/api/playlists/save', { playlist });
  return playlist;
}

export function renamePlaylist(id: string, name: string): void {
  const clean = cleanName(name);
  if (!clean) return;
  update(id, (p) => (p.name === clean ? null : { ...p, name: clean }));
}

/** Deletes the playlist only. The tracks stay in Saved. */
export function deletePlaylist(id: string): void {
  if (!snapshot.some((p) => p.id === id)) return;
  if (openId === id) setOpenPlaylistId(null);
  commit(snapshot.filter((p) => p.id !== id));
  send('/api/playlists/delete', { id });
}

/** Adds a saved track to the end of a playlist. Returns false when it is already there or the playlist is full. */
export function addToPlaylist(id: string, itemId: string): boolean {
  const p = snapshot.find((x) => x.id === id);
  if (!p || p.itemIds.includes(itemId) || p.itemIds.length >= MAX_ITEMS_PER_PLAYLIST) return false;
  update(id, (cur) => ({ ...cur, itemIds: [...cur.itemIds, itemId] }));
  return true;
}

export function removeFromPlaylist(id: string, itemId: string): void {
  update(id, (p) => (p.itemIds.includes(itemId) ? { ...p, itemIds: p.itemIds.filter((i) => i !== itemId) } : null));
}

/**
 * Puts the playlist's tracks in a new order. `orderedIds` is the order of the tracks that are showing; ids in the playlist that are not
 * showing (tracks no longer saved) keep their place at the end, so nothing is lost if the track is saved again.
 */
export function setPlaylistOrder(id: string, orderedIds: string[]): void {
  update(id, (p) => {
    const showing = new Set(orderedIds);
    const next = [...orderedIds.filter((i) => p.itemIds.includes(i)), ...p.itemIds.filter((i) => !showing.has(i))];
    return next.length === p.itemIds.length && next.every((v, i) => v === p.itemIds[i]) ? null : { ...p, itemIds: next };
  });
}

/** Moves the track at `from` to `to` (both positions among the tracks showing). */
export function moveInList<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
