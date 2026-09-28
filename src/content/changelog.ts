// What's New feed content, in Mahta's voice, mirroring CHANGELOG.md. New entries get added to the
// top of this array as features/fixes ship - each id is stable so "seen" tracking never shifts.

export interface ChangelogEntry {
  id: string;
  date: string; // ISO date, used only for the group header
  emoji: string;
  tag: 'Fixed' | 'Added' | 'Improved';
  title: string;
  body: string;
  credit?: string;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-09-28-no-preview',
    date: '2026-09-28',
    emoji: '🐛',
    tag: 'Fixed',
    title: 'Matches with no playable audio are gone',
    body: "If a match showed up but couldn't actually play, it's not shown anymore. Every match you see now has something to listen to.",
  },
  {
    id: '2026-09-28-silent-audio',
    date: '2026-09-28',
    emoji: '🔇',
    tag: 'Fixed',
    title: 'Some previews played with no sound',
    body: 'Two separate bugs, both squashed — including one specific to iPhones with the silent switch flipped on.',
  },
  {
    id: '2026-09-28-filters',
    date: '2026-09-28',
    emoji: '🎚️',
    tag: 'Added',
    title: 'Fine-tune matches by vibe, tempo or energy',
    body: 'Filter results by follower size and sort by how well they match, or tell Crate what matters most to you — BPM, key, energy, vibe or danceability.',
  },
  {
    id: '2026-09-28-saved',
    date: '2026-09-28',
    emoji: '🔖',
    tag: 'Added',
    title: 'Save tracks to come back to later',
    body: 'Found something good mid-dig? Bookmark it — everything you save lives in its own tab so you never lose a track again.',
  },
];
