// Stored artist credits can list every collaborator on a track (e.g. "Zisko, Chlär" for a remix,
// or "Mario Diaz, Mr. Lee" for a joint release). For display, show only the primary artist rather
// than the full comma-separated credit line.
export function displayArtist(artist: string, _title: string): { name: string } {
  const [primary] = artist.split(',').map((a) => a.trim());
  return { name: primary || artist };
}

import type { SeedTrackData, Track } from '../types';

/**
 * Wraps the searched (seed) track into the same Track shape used everywhere else, so it can be
 * played or opened in the full-screen detail view identically to any match. The sentinel id
 * ('seed-track-reference') is how the rest of the app (FullScreenPlayer, App's onTogglePlay)
 * recognizes this as the seed rather than a real matched track.
 */
export function seedTrackToTrack(seed: SeedTrackData): Track {
  return {
    id: 'seed-track-reference',
    track_id: 'seed-track-reference',
    artist: seed.artist,
    title: seed.title,
    label: seed.label ?? '',
    bpm: seed.bpm,
    key: seed.key,
    key_name: seed.key_name,
    energy: seed.energy,
    danceability: seed.danceability,
    valence: seed.valence,
    loudness: seed.loudness,
    album_title: seed.album_title,
    coverArt: seed.coverArt || null,
    previewUrl: seed.previewUrl ?? null,
    preview_url: seed.previewUrl,
    spotify_url: seed.spotify_url,
    full_track_url: seed.spotify_url,
  };
}
