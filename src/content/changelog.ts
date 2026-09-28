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
    id: '2026-09-28-instrumentalness',
    date: '2026-09-28',
    emoji: '🎯',
    tag: 'Fixed',
    title: 'Instrumental tracks were pulling in vocal-heavy matches',
    body: 'Matches are now compared on vocals too, not just tempo, key and energy — the vibe match should feel a lot tighter.',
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
    id: '2026-09-28-pass-lockout',
    date: '2026-09-28',
    emoji: '🔑',
    tag: 'Fixed',
    title: 'A correct pass could get wrongly rejected',
    body: 'An overly strict anti-guessing limiter was the cause. Your correct pass always works now.',
  },
  {
    id: '2026-09-27-pass-system',
    date: '2026-09-27',
    emoji: '✨',
    tag: 'Added',
    title: 'A short pass to get back in',
    body: 'Pick 4-6 digits once, then use them to log back in from any phone or browser — no more re-sharing invite links.',
  },
  {
    id: '2026-09-27-invite-lockout',
    date: '2026-09-27',
    emoji: '🐛',
    tag: 'Fixed',
    title: 'Invite links could lock you out',
    body: 'Opening your link in Telegram, then again in Safari, now just works — same account either way.',
    credit: '🙌 Thanks for the heads up',
  },
  {
    id: '2026-09-27-link-preview',
    date: '2026-09-27',
    emoji: '💅',
    tag: 'Improved',
    title: 'Invite links now show a proper preview card',
    body: 'Pasting your invite link into Telegram or any other chat app now shows a real banner and your code, not a blank preview.',
  },
];
