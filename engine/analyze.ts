// Turns a search query ("d.dan post kyiv") into a stored, analyzed track.
// Order: local database -> each analysis adapter in turn -> give up with a reason. Nothing is guessed.
import * as db from "./db";
import * as deezer from "./deezer";
import type { DeezerTrack } from "./deezer";
import * as reccobeats from "./reccobeats";
import type { RbTrack } from "./reccobeats";
import { ANALYSIS_ADAPTERS, AnalysisContext } from "./adapters";
import { normalize, normalizeTitle, queryMatchesTrack, sameArtist } from "./normalize";
import type { AnalyzedTrack, TrackIdentity } from "./types";

export interface AnalysisAttempt {
  step: string;
  outcome: "hit" | "no-data" | "error" | "skipped";
  detail?: string;
}

export interface TitleCandidate {
  artist: string;
  title: string;
  coverArt: string | null;
  /** Set for an artist's catalogue listing, so the picker can show where each track is from. */
  album?: string | null;
  year?: string | null;
  /** Artist catalogue listing only: a 30s clip to hear before digging, the full release date, and Deezer's popularity order. */
  preview?: string | null;
  released?: string | null;
  rank?: number;
  /** Artist catalogue listing only: whose list this is, and the track's main artist - the name a search for it must use. */
  catalogArtist?: string;
  queryArtist?: string;
}

export type AnalysisOutcome =
  | { status: "analyzed"; track: AnalyzedTrack; fromCache: boolean; attempts: AnalysisAttempt[] }
  | { status: "not-found"; attempts: AnalysisAttempt[] }        // no source could identify the track
  | { status: "no-data"; artist: string; title: string; attempts: AnalysisAttempt[] }  // identified, but unmeasured
  | { status: "ambiguous"; candidates: TitleCandidate[]; attempts: AnalysisAttempt[] }; // title alone matches several different artists

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** True when a search failed because a data source errored out (e.g. ReccoBeats unreachable),
 *  not because the track genuinely couldn't be identified - the two need very different messaging,
 *  or a partner outage reads to testers as "this app is broken" instead of "try again shortly". */
export function hasUpstreamError(attempts: AnalysisAttempt[]): boolean {
  return attempts.some((a) => a.outcome === "error");
}

/**
 * When Deezer doesn't know a track, try to identify it in the ReccoBeats catalog by name.
 * The query can be "artist - title", "title - artist" or "artist title" with no separator,
 * so each way of splitting it is checked against exact artist names.
 */
async function identifyViaReccoBeats(query: string): Promise<{ artist: string; track: RbTrack } | null> {
  const splits: string[] = [];
  const dashParts = query.split(/\s+[-–—]\s+/);
  if (dashParts.length === 2) splits.push(dashParts[0], dashParts[1]);
  const words = query.trim().split(/\s+/);
  for (let i = 1; i < words.length; i++) splits.push(words.slice(0, i).join(" "));

  const tried = new Set<string>();
  for (const artistGuess of splits) {
    const key = normalize(artistGuess);
    if (!key || tried.has(key)) continue;
    tried.add(key);
    for (const artist of await reccobeats.findArtistsExact(artistGuess)) {
      const tracks = await reccobeats.getArtistTracks(artist.id);
      const hits = tracks.filter((t) => queryMatchesTrack(query, artist.name, t.trackTitle));
      const exact = hits.find((t) => normalize(query).includes(normalizeTitle(t.trackTitle)));
      const hit = exact ?? hits[0];
      if (hit) return { artist: artist.name, track: hit };
    }
  }
  return null;
}

export async function analyzeQuery(query: string): Promise<AnalysisOutcome> {
  const attempts: AnalysisAttempt[] = [];

  // 1. Local database
  const cached = db.findByQuery(query);
  if (cached) {
    attempts.push({ step: "database", outcome: "hit", detail: `stored ${cached.analyzedAt} from ${cached.source}` });
    return { status: "analyzed", track: cached, fromCache: true, attempts };
  }
  attempts.push({ step: "database", outcome: "no-data" });

  // 2. Identify the track (Deezer first: it gives ISRC, preview clip and cover art)
  let deezerTrack: DeezerTrack | null = null;
  let deezerVersions: DeezerTrack[] = [];
  try {
    const verified = await deezer.findVerifiedTracks(query);
    deezerTrack = verified[0] ?? null;
    if (deezerTrack) {
      const primary = deezerTrack;
      deezerVersions = verified.slice(1).filter((t) =>
        sameArtist(t.artist.name, primary.artist.name) && normalizeTitle(t.title) === normalizeTitle(primary.title));
    }
    attempts.push({ step: "identify:deezer", outcome: deezerTrack ? "hit" : "no-data",
      detail: deezerTrack ? `${deezerTrack.artist.name} - ${deezerTrack.title} (ISRC ${deezerTrack.isrc ?? "none"})` : undefined });
  } catch (e) {
    attempts.push({ step: "identify:deezer", outcome: "error", detail: errText(e) });
  }

  // The same track may already be stored under a different spelling of the query
  if (deezerTrack) {
    const known = (deezerTrack.isrc && db.findByIsrc(deezerTrack.isrc)) || db.findByDeezerId(deezerTrack.id);
    if (known) {
      attempts.push({ step: "database:by-id", outcome: "hit" });
      return { status: "analyzed", track: known, fromCache: true, attempts };
    }
  }

  let rbTrack: RbTrack | null = null;
  let artist: string;
  let title: string;
  if (deezerTrack) {
    artist = deezerTrack.artist.name;
    title = deezerTrack.title;
  } else {
    let found: { artist: string; track: RbTrack } | null = null;
    try {
      found = await identifyViaReccoBeats(query);
      attempts.push({ step: "identify:reccobeats", outcome: found ? "hit" : "no-data",
        detail: found ? `${found.artist} - ${found.track.trackTitle}` : undefined });
    } catch (e) {
      attempts.push({ step: "identify:reccobeats", outcome: "error", detail: errText(e) });
    }

    if (found) {
      rbTrack = found.track;
      artist = found.artist;
      title = found.track.trackTitle;
    } else {
      // A title with no artist in the query (e.g. just "Fatal Attraction") can genuinely belong to
      // several different songs - rather than picking one, offer every distinct artist that has it.
      let titleCandidates: DeezerTrack[] = [];
      try {
        titleCandidates = await deezer.findCandidatesByTitle(query);
      } catch (e) {
        attempts.push({ step: "identify:title-only", outcome: "error", detail: errText(e) });
      }

      if (titleCandidates.length > 1) {
        attempts.push({ step: "identify:title-only", outcome: "hit", detail: `${titleCandidates.length} artists share this title` });
        return {
          status: "ambiguous",
          candidates: titleCandidates.map((t) => ({ artist: t.artist.name, title: t.title, coverArt: deezer.coverOf(t) })),
          attempts,
        };
      }

      if (titleCandidates.length === 1) {
        attempts.push({ step: "identify:title-only", outcome: "hit", detail: "only one artist has this title" });
        deezerTrack = titleCandidates[0];
        artist = deezerTrack.artist.name;
        title = deezerTrack.title;
      } else {
        // No title match at all - the query might just be an artist's name with no track title,
        // e.g. someone searching "Daft Punk". Offer their real top tracks to pick from.
        let catalog: deezer.CatalogTrack[] = [];
        let catalogArtist = "";
        try {
          // Loose: exact name first (the best-followed one if several share it), then a close spelling.
          const artistMatch = await deezer.findArtistLoose(query);
          if (artistMatch) {
            catalogArtist = artistMatch.name;
            catalog = await deezer.getArtistCatalog(artistMatch.id, artistMatch.name);
          }
        } catch (e) {
          attempts.push({ step: "identify:artist-only", outcome: "error", detail: errText(e) });
        }

        if (catalog.length > 0) {
          attempts.push({ step: "identify:artist-only", outcome: "hit", detail: `${catalog.length} tracks from the catalogue` });
          return {
            status: "ambiguous",
            candidates: catalog.map((c, i) => ({
              artist: c.artists.join(", "), title: c.track.title, coverArt: c.cover, album: c.album || null, year: c.year,
              preview: c.track.preview || null, released: c.released, rank: i,
              catalogArtist, queryArtist: c.track.artist.name,
            })),
            attempts,
          };
        }

        return { status: "not-found", attempts };
      }
    }
  }

  // 3. Analysis adapters, in order
  const ctx: AnalysisContext = { artist, title, deezer: deezerTrack, deezerVersions, reccobeats: rbTrack };
  for (const adapter of ANALYSIS_ADAPTERS) {
    try {
      const result = await adapter.analyze(ctx);
      if (!result) {
        attempts.push({ step: `analyze:${adapter.name}`, outcome: "no-data" });
        continue;
      }
      attempts.push({ step: `analyze:${adapter.name}`, outcome: "hit", detail: `${result.features.bpm} BPM` });

      let fans: number | null = null;
      if (deezerTrack) {
        try { fans = (await deezer.getArtist(deezerTrack.artist.id)).nb_fan ?? null; } catch { /* fan count is optional metadata */ }
      }
      const identity: TrackIdentity = deezerTrack
        ? deezer.toIdentity(deezerTrack, fans)
        : {
            artist, title, isrc: rbTrack?.isrc ?? null, deezerId: null, deezerArtistId: null,
            reccobeatsId: rbTrack?.id ?? null, spotifyId: rbTrack ? reccobeats.spotifyIdOf(rbTrack) : null,
            previewUrl: null, coverUrl: null, artistFans: null,
            albumId: null, label: null, genres: [],
            durationSec: rbTrack?.durationMs ? Math.round(rbTrack.durationMs / 1000) : null, releaseDate: null,
            albumTitle: null,
          };
      for (const [k, v] of Object.entries(result.identity ?? {})) {
        if (v !== null && v !== undefined) (identity as any)[k] = v;
      }
      const track = db.saveTrack(identity, result.features, adapter.name);
      return { status: "analyzed", track, fromCache: false, attempts };
    } catch (e) {
      attempts.push({ step: `analyze:${adapter.name}`, outcome: "error", detail: errText(e) });
    }
  }

  return { status: "no-data", artist, title, attempts };
}
