// What an artist is called by size, from their Deezer fans. The bands are the ones the "Size" filter uses (and the server uses in
// engine/filter.ts - a test fails if the two numbers below ever differ from that file's): under HIDDEN_GEM_BELOW fans = a hidden gem,
// up to RISING_UP_TO = rising, over it = established. The number itself is never shown; only the title and the band's range are.
export type ArtistSize = 'hidden_gem' | 'rising' | 'established';

export const HIDDEN_GEM_BELOW = 5000;
export const RISING_UP_TO = 20000;

export const SIZE_TEXT: Record<ArtistSize, string> = {
  hidden_gem: 'Hidden gem',
  rising: 'Rising',
  established: 'Established',
};

/** 5000 -> "5K", 20000 -> "20K". */
const k = (n: number) => `${n / 1000}K`;

/** The band's range in words, for the filter chips and the empty-filter message. */
export const SIZE_RANGE: Record<ArtistSize, string> = {
  hidden_gem: `under ${k(HIDDEN_GEM_BELOW)} fans`,
  rising: `${k(HIDDEN_GEM_BELOW)} to ${k(RISING_UP_TO)} fans`,
  established: `over ${k(RISING_UP_TO)} fans`,
};

/** The shortest form of the range, for a small chip. */
export const SIZE_SHORT: Record<ArtistSize, string> = {
  hidden_gem: `<${k(HIDDEN_GEM_BELOW)}`,
  rising: `${k(HIDDEN_GEM_BELOW)}–${k(RISING_UP_TO)}`,
  established: `${k(RISING_UP_TO)}+`,
};

export function artistSize(fans: number | null | undefined): ArtistSize | null {
  if (typeof fans !== 'number') return null;
  return fans < HIDDEN_GEM_BELOW ? 'hidden_gem' : fans <= RISING_UP_TO ? 'rising' : 'established';
}
