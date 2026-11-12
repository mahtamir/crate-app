// What an artist is called by size, from their Deezer fans. The bands are the ones the "Artist size" filter uses (and the server
// uses in engine/filter.ts): under 5,000 fans = a hidden gem, 5,000-50,000 = rising, over 50,000 = established. The number itself
// is not shown anywhere; only the title is.
export type ArtistSize = 'hidden_gem' | 'rising' | 'established';

export const SIZE_TEXT: Record<ArtistSize, string> = {
  hidden_gem: 'Hidden gem',
  rising: 'Rising',
  established: 'Established',
};

export function artistSize(fans: number | null | undefined): ArtistSize | null {
  if (typeof fans !== 'number') return null;
  return fans < 5000 ? 'hidden_gem' : fans <= 50000 ? 'rising' : 'established';
}
