// Sends each save / unsave / "not related" change to the server as it happens, so the server copy
// stays current and follows the tester's pass to other browsers. Kept free of imports from the store
// modules (collections, votes) because they import THIS - the same reason tracking.ts reads the
// device id straight from localStorage.
//
// A change that can't reach the server (offline, server restarting) flips a "dirty" flag. The next
// sync then uploads this browser's lists and merges, instead of replacing them with the server's
// older copy - so a save made offline is never lost.
import axios from 'axios';

const DEVICE_KEY = 'crate.device.v1';
const SYNC_KEY = 'crate.savedSync.v1';

export interface SyncState {
  deviceId: string | null;
  dirty: boolean;
}

export function currentDeviceId(): string | null {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    return raw ? JSON.parse(raw)?.deviceId ?? null : null;
  } catch {
    return null;
  }
}

export function readSyncState(): SyncState {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return { deviceId: typeof parsed?.deviceId === 'string' ? parsed.deviceId : null, dirty: !!parsed?.dirty };
  } catch {
    return { deviceId: null, dirty: false };
  }
}

export function writeSyncState(state: SyncState): void {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable - sync just redoes the merge next time, which is safe
  }
}

export function clearSyncState(): void {
  try {
    localStorage.removeItem(SYNC_KEY);
  } catch {
    // nothing to clear
  }
}

function markDirty(): void {
  const s = readSyncState();
  writeSyncState({ deviceId: s.deviceId ?? currentDeviceId(), dirty: true });
}

function send(path: string, body: Record<string, unknown>): void {
  const deviceId = currentDeviceId();
  if (!deviceId) return;
  axios.post(path, { deviceId, ...body }).catch(markDirty);
}

export function pushSave(item: unknown): void {
  send('/api/saved/add', { item });
}

export function pushUnsave(itemId: string): void {
  send('/api/saved/remove', { itemId });
}

/** The order the Saved list was dragged into (CRATE_PLAYLISTS only). The time rides along so the server keeps the newest drag if two arrive out of order. */
export function pushSavedOrder(itemIds: string[]): void {
  send('/api/saved/order', { itemIds, updatedAt: new Date().toISOString() });
}

export function pushDislike(key: string, on: boolean): void {
  send('/api/saved/dislike', { key, on });
}
