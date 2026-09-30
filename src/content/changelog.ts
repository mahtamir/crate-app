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
    id: '2026-09-30-honest-scores',
    date: '2026-09-30',
    emoji: '📊',
    tag: 'Improved',
    title: 'Match scores are honest now — and lower',
    body: "A score used to climb when Crate couldn't read a track's key, so a 9.7 often just meant it had checked less. Scores now count only what was actually measured. Expect lower numbers you can trust — the order of your matches hasn't changed.",
  },
  {
    id: '2026-09-30-key-unknown',
    date: '2026-09-30',
    emoji: '🔑',
    tag: 'Added',
    title: 'You can see when a key is missing',
    body: 'Some tracks are measured from a 30-second clip, which cannot detect key. Your search now says KEY: UNKNOWN instead of quietly leaving it out, so you know when harmonic mixing was not checked.',
  },
  {
    id: '2026-09-30-digging-forward',
    date: '2026-09-30',
    emoji: '🧭',
    tag: 'Improved',
    title: 'Digging keeps moving forward',
    body: 'Following a match used to hand you back the song you came from, plus most of the same list. Each step now gives you tracks you have not seen yet. Anything skipped is one Back away.',
  },
  {
    id: '2026-09-30-labels',
    date: '2026-09-30',
    emoji: '🏷️',
    tag: 'Added',
    title: 'Matches know what scene they come from',
    body: 'Crate now reads the record label a track was released on. Tempo and key cannot tell dark wave from peak-time techno, but a label can. Still filling in across the library, so it will keep sharpening.',
  },
  {
    id: '2026-09-29-more-tracks',
    date: '2026-09-29',
    emoji: '💿',
    tag: 'Improved',
    title: 'Thousands more tracks can be matched',
    body: 'Most of the library was invisible to matching for want of a preview clip — 84% of it. Those clips are being fetched, so results keep getting deeper every day.',
  },
  {
    id: '2026-09-29-typos',
    date: '2026-09-29',
    emoji: '✏️',
    tag: 'Fixed',
    title: "A typo doesn't lose the track anymore",
    body: '"forver grey" finds Forever Grey. "i met yoi" finds I met you. Close enough now counts, without letting a wrong song through.',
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
