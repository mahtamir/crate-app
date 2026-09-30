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
    id: '2026-09-30-half-time',
    date: '2026-09-30',
    emoji: '⏱️',
    tag: 'Fixed',
    title: 'No more hip hop in your techno search',
    body: 'A 85 BPM track counted as a perfect match for a 170 BPM one. Tracks you can actually beatmatch now rank first, and anything that mixes at half or double time says so under the BPM.',
  },
  {
    id: '2026-09-30-honest-scores',
    date: '2026-09-30',
    emoji: '📊',
    tag: 'Improved',
    title: "Scores dropped. That's the point.",
    body: 'A 9.7 used to mean Crate checked less, not that the match was better. Now the number only counts what it actually measured. Same order, real numbers.',
  },
  {
    id: '2026-09-30-key-unknown',
    date: '2026-09-30',
    emoji: '🔑',
    tag: 'Added',
    title: "You'll see when the key is missing",
    body: "Tracks read from a 30-second clip have no key. It says KEY: UNKNOWN now instead of hiding it — so you know harmonic mixing wasn't checked.",
  },
  {
    id: '2026-09-30-digging-forward',
    date: '2026-09-30',
    emoji: '🧭',
    tag: 'Improved',
    title: 'Digging actually goes somewhere',
    body: 'Tapping a match used to loop you back to the song you came from. Now every step is fresh. Back still gets you anything you skipped.',
  },
  {
    id: '2026-09-30-labels',
    date: '2026-09-30',
    emoji: '🏷️',
    tag: 'Added',
    title: 'Matches know their scene',
    body: "Crate reads the label a track came out on. Tempo can't tell dark wave from techno — a label can. Still filling in, so it keeps getting sharper.",
  },
  {
    id: '2026-09-29-more-tracks',
    date: '2026-09-29',
    emoji: '💿',
    tag: 'Improved',
    title: 'Way more tracks in play',
    body: "84% of the library couldn't be matched — no preview clip. Those are being pulled in now. Results get deeper every day.",
  },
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
