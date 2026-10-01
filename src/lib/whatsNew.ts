// Tracks which What's New entry a tester has last seen, so the star icon can show an unread badge.
import { CHANGELOG } from '../content/changelog';

const SEEN_KEY = 'crate.whatsnew.seen.v1';

export function hasUnreadNews(): boolean {
  try {
    const seenId = localStorage.getItem(SEEN_KEY);
    return CHANGELOG.length > 0 && CHANGELOG[0].id !== seenId;
  } catch {
    return false;
  }
}

/**
 * Every entry newer than the last one this tester read. The sheet marks those with a dot, so someone
 * opening it after a few days can see which lines are actually new to them rather than re-reading.
 */
export function unseenIds(): Set<string> {
  try {
    const seenId = localStorage.getItem(SEEN_KEY);
    if (!seenId) return new Set(CHANGELOG.map((e) => e.id));
    const seenAt = CHANGELOG.findIndex((e) => e.id === seenId);
    return new Set((seenAt === -1 ? CHANGELOG : CHANGELOG.slice(0, seenAt)).map((e) => e.id));
  } catch {
    return new Set();
  }
}

export function markNewsSeen(): void {
  try {
    if (CHANGELOG.length > 0) localStorage.setItem(SEEN_KEY, CHANGELOG[0].id);
  } catch {
    // Storage unavailable - the badge will just keep showing, harmless
  }
}
