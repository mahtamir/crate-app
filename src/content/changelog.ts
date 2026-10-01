// What's New feed content, in Mahta's voice, mirroring CHANGELOG.md. New entries get added to the
// top of this array as features/fixes ship - each id is stable so "seen" tracking never shifts.

export interface ChangelogEntry {
  id: string;
  date: string; // ISO date, used only for the group header
  /** Lucide icon name, drawn beside the tag. Older entries without one fall back to a dot. */
  icon?: string;
  emoji?: string;
  tag: 'Fixed' | 'Added' | 'Improved';
  title: string;
  body: string;
  credit?: string;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '2026-10-01-drop-first',
    date: '2026-10-01',
    icon: 'Zap',
    tag: 'Improved',
    title: 'You hear the drop first',
    body: 'Tapping play used to start at the quiet part before the drop - sometimes 20 seconds of it. Now it opens on the loudest part, where you can actually tell.',
  },
  {
    id: '2026-10-01-copy',
    date: '2026-10-01',
    icon: 'Copy',
    tag: 'Added',
    title: 'Copy the track, stay in Crate',
    body: 'Every match has a COPY button: it puts "Artist - Title" on your clipboard, ready to paste wherever you buy or search. No more bouncing out to Spotify to read a name.',
  },
  {
    id: '2026-10-01-copy-iphone',
    date: '2026-10-01',
    icon: 'Smartphone',
    tag: 'Fixed',
    title: 'Copy works on iPhone now',
    body: 'It quietly did nothing on iPhone for a few hours. It copies properly now - and if a browser ever refuses, the button says so instead of pretending.',
  },
  {
    id: '2026-10-01-saved-sync',
    date: '2026-10-01',
    icon: 'RefreshCw',
    tag: 'Fixed',
    title: 'Your crate follows your pass',
    body: 'Saved tracks lived in one browser, so signing in on your phone showed an empty crate. They live with your pass now - same list everywhere. Nothing you already saved is lost.',
  },
  {
    id: '2026-10-01-typo-search',
    date: '2026-10-01',
    icon: 'SearchCheck',
    tag: 'Improved',
    title: "Spelling doesn't have to be perfect",
    body: '"jon hopkns open ey signl" finds it. So does putting the title before the artist. Junk still gets an honest "couldn\'t find this one".',
  },
  {
    id: '2026-10-01-no-outro',
    date: '2026-10-01',
    icon: 'Scissors',
    tag: 'Fixed',
    title: '"Ends loud" made no sense',
    body: 'That button now says "No outro", with a line telling you why: a 30-second clip that ends at its loudest part has no outro to play.',
  },
  {
    id: '2026-10-01-thumbs',
    date: '2026-10-01',
    icon: 'ThumbsUp',
    tag: 'Added',
    title: 'Thumbs on every match',
    body: "Thumbs up saves it. Thumbs down tells me it missed. That's how the matches get better.",
  },
  {
    id: '2026-10-01-player',
    date: '2026-10-01',
    icon: 'Play',
    tag: 'Fixed',
    title: 'The player was buried',
    body: 'A fade was sitting right on top of it. Gone.',
  },
  {
    id: '2026-09-30-half-time',
    date: '2026-09-30',
    icon: 'Gauge',
    tag: 'Fixed',
    title: 'No more hip hop in your techno',
    body: '85 BPM was counting as a perfect match for 170. Not anymore. Anything that mixes at half or double time says so on the card.',
  },
  {
    id: '2026-09-30-honest-scores',
    date: '2026-09-30',
    icon: 'BarChart3',
    tag: 'Improved',
    title: 'Scores dropped. On purpose.',
    body: "A 9.7 meant Crate checked less, not that the track matched more. The number's real now.",
  },
  {
    id: '2026-09-30-key-unknown',
    date: '2026-09-30',
    icon: 'KeyRound',
    tag: 'Added',
    title: 'Key says when it’s unknown',
    body: "30-second clips can't detect key. It tells you now instead of hiding it.",
  },
  {
    id: '2026-09-30-digging-forward',
    date: '2026-09-30',
    icon: 'Compass',
    tag: 'Improved',
    title: 'Digging goes somewhere',
    body: 'No more looping back to the track you came from. Every tap is fresh.',
  },
  {
    id: '2026-09-30-labels',
    date: '2026-09-30',
    icon: 'Tag',
    tag: 'Added',
    title: 'Matches know their scene',
    body: "Crate reads the label now. Tempo can't tell dark wave from techno. A label can.",
  },
  {
    id: '2026-09-29-more-tracks',
    date: '2026-09-29',
    icon: 'Disc3',
    tag: 'Improved',
    title: 'More tracks in play',
    body: "84% of the library couldn't be matched — no preview clip. Pulling those in daily.",
  },
  {
    id: '2026-09-28-match-priority',
    date: '2026-09-28',
    icon: 'SlidersHorizontal',
    tag: 'Added',
    title: 'Match by vibe, not just BPM',
    body: 'New filter up top: balanced, tempo, energy, vibe or danceability. Pick what matters for the mix you’re building.',
  },
  {
    id: '2026-09-28-metrics',
    date: '2026-09-28',
    icon: 'Waves',
    tag: 'Improved',
    title: 'More than tempo and key',
    body: 'Energy, danceability and how vocal a track is all count now. Keys compare on the Camelot wheel, so relative minors and neighbours count too — not just an exact match.',
  },
  {
    id: '2026-09-28-no-preview',
    date: '2026-09-28',
    icon: 'VolumeX',
    emoji: '🐛',
    tag: 'Fixed',
    title: 'Matches with no playable audio are gone',
    body: "If a match showed up but couldn't actually play, it's not shown anymore. Every match you see now has something to listen to.",
  },
  {
    id: '2026-09-28-silent-audio',
    date: '2026-09-28',
    icon: 'Volume2',
    emoji: '🔇',
    tag: 'Fixed',
    title: 'Some previews played with no sound',
    body: 'Two separate bugs, both squashed — including one specific to iPhones with the silent switch flipped on.',
  },
  {
    id: '2026-09-28-filters',
    date: '2026-09-28',
    icon: 'Filter',
    emoji: '🎚️',
    tag: 'Added',
    title: 'Fine-tune matches by vibe, tempo or energy',
    body: 'Filter results by follower size and sort by how well they match, or tell Crate what matters most to you — BPM, key, energy, vibe or danceability.',
  },
  {
    id: '2026-09-28-saved',
    date: '2026-09-28',
    icon: 'Bookmark',
    emoji: '🔖',
    tag: 'Added',
    title: 'Save tracks to come back to later',
    body: 'Found something good mid-dig? Bookmark it — everything you save lives in its own tab so you never lose a track again.',
  },
];
