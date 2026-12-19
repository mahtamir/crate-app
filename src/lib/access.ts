// Client side of the beta access system: a random device id kept in localStorage (no accounts),
// plus thin wrappers around the /api/access/* endpoints.
import axios from 'axios';
import { clearAllSaved } from './collections';
import { clearAllPlaylists } from './playlists';
import { clearAllVotes } from './votes';
import { clearSyncState, readSyncState } from './savedPush';
import { syncSavedWithServer } from './savedSync';

const DEVICE_KEY = 'crate.device.v1';

export interface DeviceInfo {
  deviceId: string;
  name: string;
  /** A visitor from the portfolio link (/try). No pass, no invites. See engine/guest.ts. */
  guest?: boolean;
}

export function getStoredDevice(): DeviceInfo | null {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.deviceId === 'string' && typeof parsed?.name === 'string') return parsed;
    return null;
  } catch {
    return null;
  }
}

function storeDevice(device: DeviceInfo): void {
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify(device));
  } catch {
    // Storage unavailable (private browsing) - the session still works, just won't persist
  }
}

/**
 * Saved tracks and marks sit in the browser, so a different person signing in on a browser someone
 * else used - or with leftovers and no identity - must not inherit (or upload into their own account)
 * what someone else saved. Signing back in as the SAME person leaves everything alone.
 */
function wipeIfDifferentPerson(next: DeviceInfo): void {
  const previous = getStoredDevice();
  if (!previous || previous.deviceId !== next.deviceId) {
    clearAllSaved();
    clearAllPlaylists();
    clearAllVotes();
    clearSyncState();
  }
}

function newDeviceId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function checkInviteCode(
  code: string
): Promise<{
  valid: boolean;
  alreadyRedeemed?: boolean;
  kind?: 'personal' | 'referral';
  name?: string | null;
}> {
  const res = await axios.post('/api/access/check-code', { code });
  return res.data;
}

/**
 * Redeems a code and stores the resulting identity for future visits. The name is only needed the
 * very first time a code is used; entering an already-redeemed code hands back the identity it
 * belongs to, which is how someone gets back in after switching browsers.
 */
export async function redeemInviteCode(code: string, name: string): Promise<DeviceInfo> {
  const res = await axios.post('/api/access/redeem', { code, deviceId: newDeviceId(), name });
  // The server decides the id: a returning person keeps the one their code was first redeemed
  // with, so they don't fragment into a new identity every time they open a different browser.
  const device: DeviceInfo = { deviceId: res.data.deviceId, name: res.data.name };
  wipeIfDifferentPerson(device);
  storeDevice(device);
  // Only wipe for a genuinely first-time redemption, so a fresh tester doesn't inherit whatever a
  // previous one saved on a shared browser. Someone re-entering their own code keeps their saves.
  if (!res.data.returning) { clearAllSaved(); clearAllPlaylists(); }
  return device;
}

/** True on the portfolio link's address, /try. */
export function isGuestLinkUrl(): boolean {
  return window.location.pathname === '/try';
}

/**
 * Lets a visitor from the portfolio link straight in as their own guest. Throws when the server has the link
 * switched off (404) or is busy (429); the caller then shows the normal invite screen.
 */
export async function startGuest(): Promise<DeviceInfo> {
  const res = await axios.post('/api/access/guest');
  const device: DeviceInfo = { deviceId: res.data.deviceId, name: res.data.name, guest: true };
  wipeIfDifferentPerson(device);
  storeDevice(device);
  return device;
}

/** Sets the short numeric pass this tester will use to get back in on any other browser. */
export async function setDevicePass(deviceId: string, pass: string): Promise<void> {
  await axios.post('/api/access/set-pass', { deviceId, pass });
}

/** Signs back in from a pass alone - the whole point being that it's short enough to remember. */
export async function loginWithPass(pass: string): Promise<DeviceInfo> {
  const res = await axios.post('/api/access/login-pass', { pass });
  const device: DeviceInfo = { deviceId: res.data.deviceId, name: res.data.name };
  wipeIfDifferentPerson(device);
  storeDevice(device);
  return device;
}

export async function fetchMyPass(deviceId: string): Promise<string | null> {
  return (await fetchPassStatus(deviceId)).pass;
}

/** The pass, and whether this device is a guest from the portfolio link (who is never asked for one). */
export async function fetchPassStatus(deviceId: string): Promise<{ pass: string | null; guest: boolean }> {
  const res = await axios.get('/api/access/my-pass', { params: { deviceId } });
  return { pass: res.data.pass ?? null, guest: res.data.guest === true };
}

export function pingDevice(deviceId: string): void {
  axios.post('/api/access/ping', { deviceId }).catch(() => {});
}

export interface InviteStatus {
  slotsTotal: number;
  slotsUsed: number;
  invites: { code: string; redeemedName: string | null; redeemedAt: string | null }[];
}

export async function fetchInviteStatus(deviceId: string): Promise<InviteStatus> {
  const res = await axios.get('/api/access/invite-status', { params: { deviceId } });
  return res.data;
}

/** Always builds from the origin, never the current page's path - so a link generated while on
 *  /admin (or anywhere else) still points at the app's real entrance, not wherever it was made. */
export function buildInviteUrl(code: string): string {
  return `${window.location.origin}/invite/${code}`;
}

export async function generateInviteLink(deviceId: string): Promise<string> {
  const res = await axios.post('/api/access/generate-invite', { deviceId });
  const code = res.data.code as string;
  return buildInviteUrl(code);
}

/** The invite code from a shared link, if present - either the clean `/invite/CODE` path or the
 *  older `?invite=CODE` query param. */
export function inviteCodeFromUrl(): string | null {
  const pathMatch = window.location.pathname.match(/^\/invite\/([^/]+)$/);
  if (pathMatch) return decodeURIComponent(pathMatch[1]);
  return new URLSearchParams(window.location.search).get('invite');
}

/**
 * One last upload of anything that never reached the server (a save made offline), so signing out
 * cannot lose it. True when nothing unsynced is left; false when the server could not be reached.
 */
export async function flushBeforeSignOut(deviceId: string): Promise<boolean> {
  await syncSavedWithServer(deviceId);
  return !readSyncState().dirty;
}

/**
 * Signs this browser out. Saved tracks and "not a match" marks live on the server under the login,
 * so clearing this browser's copy loses nothing - it only stops the next person on a shared browser
 * from seeing them. Getting back in is the beta pass (or the invite code) as ever. Nothing is sent
 * to the server: clearing the local lists never pushes a delete.
 */
export function signOut(): void {
  try {
    localStorage.removeItem(DEVICE_KEY);
    localStorage.removeItem('crate.searchHistory.v1');
  } catch {
    // Storage unavailable - the reload that follows starts from the sign-in screen anyway
  }
  clearAllSaved();
  clearAllPlaylists();
  clearAllVotes();
  clearSyncState();
}
