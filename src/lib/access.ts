// Client side of the beta access system: a random device id kept in localStorage (no accounts),
// plus thin wrappers around the /api/access/* endpoints.
import axios from 'axios';

const DEVICE_KEY = 'crate.device.v1';

export interface DeviceInfo {
  deviceId: string;
  name: string;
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

function newDeviceId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function checkInviteCode(code: string): Promise<{ valid: boolean; alreadyRedeemed?: boolean }> {
  const res = await axios.post('/api/access/check-code', { code });
  return res.data;
}

/** Redeems a code for a brand new device, storing the result for future visits. */
export async function redeemInviteCode(code: string, name: string): Promise<DeviceInfo> {
  const deviceId = newDeviceId();
  const res = await axios.post('/api/access/redeem', { code, deviceId, name });
  const device: DeviceInfo = { deviceId, name: res.data.name };
  storeDevice(device);
  return device;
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

export async function generateInviteLink(deviceId: string): Promise<string> {
  const res = await axios.post('/api/access/generate-invite', { deviceId });
  const code = res.data.code as string;
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('invite', code);
  return url.toString();
}

/** The `?invite=CODE` param from a shared link, if present. */
export function inviteCodeFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get('invite');
}
