import type { TrackSections } from './audioAnalyzer';

// Previews are 30-second clips, so "intro" and "outro" mean the start and end of the clip. When the
// loudest stretch sits right at one edge there is nothing before (or after) it to audition, and
// the button used to say "Ends loud" with no explanation. This is the plain sentence for it.
export function missingSectionNote(sections: TrackSections | null | undefined): string | null {
  if (!sections) return null;
  // Deezer cuts its preview from the middle of a track, so most clips are hook all the way through
  // and have no build or tail-out in them at all. Splitting one of those three ways used to place a
  // "drop" on a coin toss, so now the whole clip is the only thing on offer and this says why.
  if (!sections.hasStructure) return 'This 30-second clip is one continuous passage - no separate intro, drop or outro in it to jump to.';
  if (!sections.intro && !sections.outro) return 'No intro or outro - this 30-second clip is loud from start to end.';
  if (!sections.intro) return 'No intro - this 30-second clip starts at its loudest part.';
  if (!sections.outro) return 'No outro - this 30-second clip ends at its loudest part.';
  return null;
}

/** Button text for a section the clip doesn't have. */
export function missingSectionLabel(segment: 'intro' | 'drop' | 'outro'): string {
  return segment === 'intro' ? 'No intro' : 'No outro';
}
