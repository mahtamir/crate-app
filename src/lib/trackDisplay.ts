// Stored artist credits can list every collaborator on a track (e.g. "Zisko, Chlär" for a remix,
// or "Mario Diaz, Mr. Lee" for a joint release). For display, show only the primary artist, and
// mark a remix with a short tag instead of naming the remixer too.
export function displayArtist(artist: string, title: string): { name: string; isRemix: boolean } {
  const [primary] = artist.split(',').map((a) => a.trim());
  const isRemix = artist.includes(',') && /\bremix\b/i.test(title);
  return { name: primary || artist, isRemix };
}
