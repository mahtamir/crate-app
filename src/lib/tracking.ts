// Fire-and-forget usage pings for the admin dashboard's per-tester activity counts (searches were
// already logged server-side; this adds saves and plays). Reads the device id straight out of
// localStorage rather than importing from lib/access - that module imports back from
// lib/collections, and this needs to be callable from inside collections.ts without a cycle.
import axios from 'axios';

const DEVICE_KEY = 'crate.device.v1';

function currentDeviceId(): string | null {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    if (!raw) return null;
    return JSON.parse(raw)?.deviceId ?? null;
  } catch {
    return null;
  }
}

export type TrackEventType = 'save' | 'unsave' | 'play' | 'like' | 'unlike' | 'dislike' | 'undislike';

/** `detail` is only kept for votes: which search the track was a match for, and which track. */
export function logTrackEvent(eventType: TrackEventType, detail?: string): void {
  const deviceId = currentDeviceId();
  if (!deviceId) return;
  axios.post('/api/track-event', { deviceId, eventType, detail }).catch(() => {});
}
