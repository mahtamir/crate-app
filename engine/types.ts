// Name of the adapter that produced a track's numbers (see adapters.ts). Stored with every track.
export type AnalysisSource = string;

// Measured values. Anything a source did not measure is null, never a default.
export interface AudioFeatures {
  bpm: number;
  pitch: number | null;          // 0 = C ... 11 = B
  mode: number | null;           // 1 = major, 0 = minor
  energy: number | null;
  danceability: number | null;
  instrumentalness: number | null;
  valence: number | null;
  acousticness: number | null;
  loudness: number | null;
}

// Identity and playback metadata, kept separate from the measurements.
export interface TrackIdentity {
  artist: string;
  title: string;
  isrc: string | null;
  deezerId: number | null;
  deezerArtistId: number | null;
  reccobeatsId: string | null;
  spotifyId: string | null;
  previewUrl: string | null;
  coverUrl: string | null;
  artistFans: number | null;
  durationSec: number | null;
  releaseDate: string | null;
  albumTitle: string | null;
}

export interface AnalyzedTrack extends TrackIdentity, AudioFeatures {
  id: number;
  source: AnalysisSource;
  analyzedAt: string;
}
