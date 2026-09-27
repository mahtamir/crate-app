// Stored artist credits can list every collaborator on a track (e.g. "Zisko, Chlär" for a remix,
// or "Mario Diaz, Mr. Lee" for a joint release). For display, show only the primary artist rather
// than the full comma-separated credit line.
export function displayArtist(artist: string, _title: string): { name: string } {
  const [primary] = artist.split(',').map((a) => a.trim());
  return { name: primary || artist };
}
