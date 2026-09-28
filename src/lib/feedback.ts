// Client side of the in-app feedback system: send a bug/idea/note (with an optional photo or
// voice-note attachment) straight from the app, and check for Mahta's replies on it later.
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

// Tracks the newest reply timestamp a tester has actually seen, so the feedback bubble can show an
// unread badge when Mahta replies - same idea as the What's New "seen" tracking, just per-reply.
const SEEN_REPLY_KEY = 'crate.feedback.lastSeenReplyAt.v1';

function getLastSeenReplyAt(): string {
  try {
    return localStorage.getItem(SEEN_REPLY_KEY) || '';
  } catch {
    return '';
  }
}

export function markRepliesSeen(messages: MyFeedbackMessage[]): void {
  const latest = messages.reduce((max, m) => (m.repliedAt && m.repliedAt > max ? m.repliedAt : max), '');
  if (!latest) return;
  try {
    localStorage.setItem(SEEN_REPLY_KEY, latest);
  } catch {
    // Storage unavailable - the badge will just keep showing, harmless
  }
}

export function hasUnreadReply(messages: MyFeedbackMessage[]): boolean {
  const lastSeen = getLastSeenReplyAt();
  return messages.some((m) => m.repliedAt && m.repliedAt > lastSeen);
}
