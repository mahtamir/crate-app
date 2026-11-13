export interface AudioSegment {
  start: number;
  end: number;
  duration?: number;
  start_seconds?: number;
  end_seconds?: number;
  audio_url?: string;
  waveform_data?: number[];
  waveform?: number[];
  status?: 'detected' | '?' | 'segment_unavailable';
  reason?: string;
}

export interface Track {
  id: string;
  track_id: string;
  artist: string;
  title: string;
  label: string;
  bpm: number;
  key?: string;
  key_name?: string;
  energy?: number;
  danceability?: number;
  valence?: number;
  acousticness?: number;
  instrumentalness?: number;
  loudness?: number;
  album_title?: string;
  match_score?: number;
  /** 'half'/'double' mark a tempo that needs halving or doubling, not a straight beatmatch. */
  tempo_relation?: 'same' | 'half' | 'double';
  confidence?: number;
  confidence_reasoning?: string;
  match_reasoning?: string;
  rationale?: string;
  underground_score?: number;
  follower_category?: 'underground' | 'emerging' | 'established';
  artist_follower_count?: number;
  artist_followers?: string;
  track_status?: 'hidden_gem' | 'underground' | 'emerging' | 'mainstream';
  release_year?: number;
  release_era?: string;
  catalog_number?: string;
  coverArt: string | null;
  previewUrl: string | null;
  preview_url?: string | null;
  spotify_url?: string;
  full_track_url?: string;
  full_track_link?: string;
  intro?: AudioSegment;
  drop?: AudioSegment;
  outro?: AudioSegment;
  genre?: string;
  sub_genre?: string;
  tags?: string[];
  genre_tags?: string[];
  label_name?: string;
  /** The search that was active when this was saved, if opened from the Saved list. */
  savedFromQuery?: string;
}

export interface SeedTrackData {
  id?: string;
  artist: string;
  title: string;
  bpm: number;
  key?: string;
  key_name?: string;
  energy?: number;
  danceability?: number;
  valence?: number;
  instrumentalness?: number;
  loudness?: number;
  album_title?: string;
  /** The record label, when it has been looked up. */
  label?: string;
  mood?: string;
  genre_inferred?: string;
  confidence?: number;
  confidence_reasoning?: string;
  best_match_score?: number;
  coverArt?: string | null;
  spotify_url?: string;
  previewUrl?: string | null;
}

export interface QueryAnalysis {
  seed_track?: string | SeedTrackData;
  detected_genre: string;
  sub_genre: string;
  sound_profile: string;
  target_bpm_range?: string;
  key_label_nodes: string[];
  sonic_tags?: string[];
  active_filters_applied?: {
    followers?: string;
    sort?: string;
    follower_category?: string;
    min_match_score?: number;
  };
}

export interface TitleCandidate {
  artist: string;
  title: string;
  coverArt: string | null;
  album?: string | null;
  year?: string | null;
  preview?: string | null;
  released?: string | null;
  rank?: number;
  catalogArtist?: string;
  queryArtist?: string;
  /** Deezer's id for this exact recording, so tapping it never has to search by name. */
  deezerId?: number;
}

/** An artist a bare-name search could mean. */
export interface ArtistOption {
  id: number;
  name: string;
  fans: number;
  albums: number | null;
  picture: string | null;
}

export interface SearchResponse {
  results: Track[];
  tracks?: Track[];
  seed_track?: SeedTrackData;
  queryAnalysis?: QueryAnalysis;
  total_matches?: number;
  message?: string;
  unresolved_query?: string;
  disambiguation?: TitleCandidate[];
  artist_options?: ArtistOption[];
  /** CRATE_NOTFOUND_FALLBACK only: the exact track wasn't found, so `disambiguation` is the
   *  artist's catalogue offered instead, not a genuine "which did you mean". */
  not_found_fallback?: boolean;
  filters_applied?: {
    followers?: string;
    sort?: string;
  };
}

export interface PlayerState {
  status: 'idle' | 'loading' | 'playing' | 'error';
  phase: 'intro' | 'drop' | 'outro' | 'transition' | null;
  trackId: string | null;
  progress: number;
}

export interface EQState {
  lowKill: boolean;
  midKill: boolean;
  highKill: boolean;
}
