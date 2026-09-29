// Client side of the in-app feedback system: send a bug/idea/note (with an optional photo
// attachment) straight from the app, and check for Mahta's replies and announcements on it later.
import axios from 'axios';

export type FeedbackCategory = 'bug' | 'idea' | 'hello';

export interface FeedbackAttachment {
  kind: 'photo' | 'voice';
  dataUrl: string;
}

export async function submitFeedback(
  deviceId: string,
  category: FeedbackCategory,
  message: string,
  attachment?: FeedbackAttachment | null
): Promise<{ ok: true; id: string }> {
  const res = await axios.post('/api/feedback', { deviceId, category, message, attachment: attachment ?? undefined });
  return res.data;
}

export interface MyFeedbackMessage {
  id: string;
  category: FeedbackCategory;
  message: string;
  status: 'new' | 'seen' | 'done';
  adminReply: string | null;
  repliedAt: string | null;
  createdAt: string;
}

export async function fetchMyFeedback(deviceId: string): Promise<MyFeedbackMessage[]> {
  const res = await axios.get('/api/feedback/mine', { params: { deviceId } });
  return res.data.messages;
}

export interface Broadcast {
  id: string;
  message: string;
  createdAt: string;
  deviceId: string | null;
}

export async function fetchBroadcasts(deviceId: string): Promise<Broadcast[]> {
  const res = await axios.get('/api/broadcasts', { params: { deviceId } });
  return res.data.broadcasts;
}

// Once a tester has actually seen a reply or an announcement, it disappears from their inbox for
// good instead of piling up - so this tracks "already shown" ids rather than a single timestamp.
// Pending messages (no reply yet) are never dismissed this way; they stay until they get a reply.
const DISMISSED_KEY = 'crate.feedback.dismissed.v1';

function getDismissedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveDismissedIds(ids: Set<string>): void {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage unavailable - items just won't disappear, harmless
  }
}

export function isDismissed(id: string): boolean {
  return getDismissedIds().has(id);
}

export function dismiss(ids: string[]): void {
  if (ids.length === 0) return;
  const current = getDismissedIds();
  ids.forEach((id) => current.add(id));
  saveDismissedIds(current);
}

export function hasUnseenInbox(messages: MyFeedbackMessage[], broadcasts: Broadcast[]): boolean {
  const dismissed = getDismissedIds();
  const unreadReply = messages.some((m) => m.adminReply && !dismissed.has(m.id));
  const unreadBroadcast = broadcasts.some((b) => !dismissed.has(b.id));
  return unreadReply || unreadBroadcast;
}
