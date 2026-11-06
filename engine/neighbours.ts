// Which of an artist's Deezer neighbours may be fetched. Kept apart from discover.ts so it can be tested
// without a database. Unset, every neighbour is kept, exactly as before.
export function keepNeighbours<T extends { nb_fan?: number }>(artists: T[], maxFans?: number): T[] {
  if (maxFans === undefined) return artists;
  // An unknown fan count is kept: everywhere else in Crate, unknown must grow normally.
  return artists.filter((a) => a.nb_fan == null || a.nb_fan <= maxFans);
}
