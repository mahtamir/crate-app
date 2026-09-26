// Analysis adapters: each one knows how to get measured audio features for a track from one source.
// They are tried in the order of ANALYSIS_ADAPTERS; the first that returns a result wins.
//
// To add a source: write a class implementing AnalysisAdapter and add it to ANALYSIS_ADAPTERS.
// Its position in the list is also its quality rank (earlier = better), which decides whether a
// later analysis may overwrite a stored one. Its `reliability` feeds the confidence score shown to users.
import * as deezer from "./deezer";
import type { DeezerTrack } from "./deezer";
import * as reccobeats from "./reccobeats";
import type { RbFeatures, RbTrack } from "./reccobeats";
import { sameArtist } from "./normalize";
import type { AudioFeatures, TrackIdentity } from "./types";

export interface AnalysisContext {
  artist: string;
  title: string;
  /** The Deezer track the query was verified against, if Deezer has it. */
  deezer: DeezerTrack | null;
  /** Other Deezer releases of the same artist + title (same recording, different ISRC). */
  deezerVersions: DeezerTrack[];
  /** A ReccoBeats track already found by name during query resolution. */
  reccobeats: RbTrack | null;
}

export interface AdapterResult {
  features: AudioFeatures;
  /** Identifiers this source learned about the track (merged into what gets stored). */
  identity?: Partial<TrackIdentity>;
}

export interface AnalysisAdapter {
  /** Stored as the track's `source`. */
  readonly name: string;
  /** 0-1: how much a value from this source can be trusted. Scales the confidence score. */
  readonly reliability: number;
  /** Returns null when this source has no data for the track. Throws on network/API errors. */
  analyze(ctx: AnalysisContext): Promise<AdapterResult | null>;
}

function orNull(v: number | undefined | null): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function featuresFromReccoBeats(f: RbFeatures, includeKey: boolean): AudioFeatures {
  const pitch = includeKey && typeof f.key === "number" && f.key >= 0 && f.key <= 11 ? f.key : null;
  return {
    bpm: f.tempo,
    pitch,
    mode: pitch !== null && (f.mode === 0 || f.mode === 1) ? f.mode : null,
    energy: orNull(f.energy),
    danceability: orNull(f.danceability),
    instrumentalness: orNull(f.instrumentalness),
    valence: orNull(f.valence),
    acousticness: orNull(f.acousticness),
    loudness: orNull(f.loudness),
  };
}

/** 1. ReccoBeats catalog: full analysis including key. Looked up by ISRC, or by exact artist + title. */
export class ReccoBeatsCatalogAdapter implements AnalysisAdapter {
  readonly name = "reccobeats";
  readonly reliability = 1.0;   // full catalog analysis of the whole track

  async analyze(ctx: AnalysisContext): Promise<AdapterResult | null> {
    let track = ctx.reccobeats;

    if (!track) {
      const isrcs = [ctx.deezer, ...ctx.deezerVersions]
        .map((t) => t?.isrc)
        .filter((i): i is string => !!i);
      if (isrcs.length > 0) {
        const found = await reccobeats.getTracks([...new Set(isrcs)]);
        track = found.find((t) => t.artists.some((a) => sameArtist(a.name, ctx.artist))) ?? null;
      }
    }
    if (!track) track = await reccobeats.findTrackByName(ctx.artist, ctx.title);
    if (!track) return null;

    const features = (await reccobeats.getFeatures([track.id])).get(track.id);
    if (!features) return null;

    return {
      features: featuresFromReccoBeats(features, true),
      identity: {
        reccobeatsId: track.id,
        spotifyId: reccobeats.spotifyIdOf(track),
        isrc: track.isrc,
        durationSec: track.durationMs ? Math.round(track.durationMs / 1000) : null,
      },
    };
  }
}

/** 2. ReccoBeats analysis of Deezer's 30-second preview clip. Measures tempo/energy but not key. */
export class ReccoBeatsAudioAdapter implements AnalysisAdapter {
  readonly name = "reccobeats-audio";
  readonly reliability = 0.7;   // measured from a 30s excerpt; tempo can read as half/double time

  async analyze(ctx: AnalysisContext): Promise<AdapterResult | null> {
    if (!ctx.deezer) return null;
    let previewUrl = ctx.deezer.preview;
    if (deezer.previewExpired(previewUrl)) previewUrl = (await deezer.getTrack(ctx.deezer.id)).preview;
    if (!previewUrl) return null;

    const audioRes = await fetch(previewUrl, { signal: AbortSignal.timeout(15000) });
    if (!audioRes.ok) throw new Error(`Deezer preview download failed: HTTP ${audioRes.status}`);
    const audio = await audioRes.arrayBuffer();

    const features = await reccobeats.analyzeAudio(audio, `deezer-${ctx.deezer.id}.mp3`);
    if (!features) return null;
    return { features: featuresFromReccoBeats(features, false) };
  }
}

/** 3. Deezer's own BPM field. 0 means Deezer doesn't know, which is treated as no data. */
export class DeezerBpmAdapter implements AnalysisAdapter {
  readonly name = "deezer-bpm";
  readonly reliability = 0.5;   // a single number of unknown origin, nothing else measured

  async analyze(ctx: AnalysisContext): Promise<AdapterResult | null> {
    if (!ctx.deezer) return null;
    // Search results omit bpm; the full track record has it
    const full = typeof ctx.deezer.bpm === "number" ? ctx.deezer : await deezer.getTrack(ctx.deezer.id);
    if (!full.bpm || full.bpm <= 0) return null;
    return {
      features: {
        bpm: full.bpm,
        pitch: null, mode: null, energy: null, danceability: null,
        instrumentalness: null, valence: null, acousticness: null, loudness: null,
      },
    };
  }
}

export const ANALYSIS_ADAPTERS: AnalysisAdapter[] = [
  new ReccoBeatsCatalogAdapter(),
  new ReccoBeatsAudioAdapter(),
  new DeezerBpmAdapter(),
];

/** 0-1 trust in a stored source. Unknown sources (e.g. from a since-removed adapter) get none. */
export function sourceReliability(source: string): number {
  return ANALYSIS_ADAPTERS.find((a) => a.name === source)?.reliability ?? 0;
}

/** Higher = better. Unknown sources (e.g. rows from a since-removed adapter) rank lowest. */
export function sourceRank(source: string): number {
  const i = ANALYSIS_ADAPTERS.findIndex((a) => a.name === source);
  return i === -1 ? 0 : ANALYSIS_ADAPTERS.length - i;
}
