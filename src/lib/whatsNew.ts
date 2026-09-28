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

export function markNewsSeen(): void {
  try {
    if (CHANGELOG.length > 0) localStorage.setItem(SEEN_KEY, CHANGELOG[0].id);
  } catch {
    // Storage unavailable - the badge will just keep showing, harmless
  }
}
