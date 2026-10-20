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
  /** Deezer album the track was released on, kept so a label lookup costs one call, not two. */
  albumId: number | null;
  /** Record label the release came out on - the scene signal. Null until looked up. */
  label: string | null;
  /** Deezer's genre tags for the release. Coarse, so only a fallback when labels differ. */
  genres: string[];
}

export interface AnalyzedTrack extends TrackIdentity, AudioFeatures {
  id: number;
  source: AnalysisSource;
  analyzedAt: string;
  /** When the label and genre lookup ran (null = never asked). Only read by CRATE_POOL_CUTOFF, to
   *  tell whether the label on a track existed yet on the date being replayed. */
  releaseCheckedAt?: string | null;
}
