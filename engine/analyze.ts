// Turns a search query ("d.dan post kyiv") into a stored, analyzed track.
// Order: local database -> each analysis adapter in turn -> give up with a reason. Nothing is guessed.
import * as db from "./db";
import * as deezer from "./deezer";
import type { DeezerTrack } from "./deezer";
import * as reccobeats from "./reccobeats";
import type { RbTrack } from "./reccobeats";
import { ANALYSIS_ADAPTERS, AnalysisContext } from "./adapters";
import { normalize, normalizeTitle, queryMatchesTrack, sameArtist } from "./normalize";
import { artistGuessSplits } from "./query";
import * as artistList from "./artistList";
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
  /** Deezer's own id for this exact recording. Carried so tapping it never has to search by name. */
  deezerId?: number;
}

/** An artist the search text could mean - shown with a photo and following so namesakes can be told apart. */
export interface ArtistOption {
  id: number;
  name: string;
  fans: number;
  albums: number | null;
  picture: string | null;
}

export type AnalysisOutcome =
  | { status: "analyzed"; track: AnalyzedTrack; fromCache: boolean; attempts: AnalysisAttempt[] }
  | { status: "not-found"; attempts: AnalysisAttempt[] }        // no source could identify the track
  | { status: "no-data"; artist: string; title: string; attempts: AnalysisAttempt[] }  // identified, but unmeasured
  | {
      status: "ambiguous"; candidates: TitleCandidate[]; artistOptions?: ArtistOption[]; attempts: AnalysisAttempt[];
      /** True only when this came from CRATE_NOTFOUND_FALLBACK: the exact track was not found, so
       *  the searched artist's catalogue is offered instead of a flat "couldn't find this one". */
      notFoundFallback?: boolean;
    }; // title alone matches several different artists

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
  const splits = artistGuessSplits(query);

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

/** An artist's tracks as a pick-list: popular first, then the catalogue. Null when Deezer has none. */
async function catalogOutcome(artist: { id: number; name: string }, attempts: AnalysisAttempt[]): Promise<AnalysisOutcome | null> {
  // CRATE_ARTIST_CATALOGUE=1: the same list the artist's profile shows (engine/artistList.ts) - Deezer's list, kept for a while so opening the
  // same artist twice does not ask Deezer twice, plus anything Crate holds by them that Deezer's list lacks. Off: exactly what it always did.
  if (artistList.catalogueOn()) {
    try {
      const page = await artistList.catalogueFor(artist.id, artist.name, 0);
      if (page.rows.length > 0) {
        const library = db.artistPage({ name: artist.name })?.tracks ?? [];
        const { extras } = artistList.matchLibrary(page.rows, library, db.findByDeezerId);
        const candidates: TitleCandidate[] = page.rows.map((r, i) => ({
          artist: r.artists.join(", "), title: r.title, coverArt: r.cover, album: r.album, year: r.year,
          preview: r.preview, released: r.released, rank: i,
          catalogArtist: artist.name, queryArtist: r.queryArtist, deezerId: r.deezerId,
        }));
        extras.forEach((t, k) => candidates.push({
          artist: t.artist, title: t.title, coverArt: t.coverUrl, album: t.albumTitle ?? null, year: t.releaseDate ? String(t.releaseDate).slice(0, 4) : null,
          preview: t.previewUrl, released: t.releaseDate ?? null, rank: page.rows.length + k,
          catalogArtist: artist.name, queryArtist: t.artist.split(",")[0].trim(), ...(t.deezerId !== null && t.deezerId !== undefined ? { deezerId: t.deezerId } : {}),
        }));
        attempts.push({ step: "identify:artist-only", outcome: "hit", detail: `${candidates.length} tracks (${page.fromCache ? "kept list" : "asked Deezer"}${extras.length ? `, ${extras.length} from Crate's own library` : ""})` });
        return { status: "ambiguous", candidates, attempts };
      }
    } catch (e) {
      // Deezer refusing calls (or any failure): fall through to the way it always worked, which also copes with a Deezer that is struggling.
      attempts.push({ step: "identify:artist-only", outcome: "error", detail: `shared list unavailable: ${errText(e)}` });
    }
  }
  const catalog = await deezer.getArtistCatalog(artist.id, artist.name);
  if (catalog.length === 0) return null;
  attempts.push({ step: "identify:artist-only", outcome: "hit", detail: `${catalog.length} tracks from the catalogue` });
  return {
    status: "ambiguous",
    candidates: catalog.map((c, i) => ({
      artist: c.artists.join(", "), title: c.track.title, coverArt: c.cover, album: c.album || null, year: c.year,
      preview: c.track.preview || null, released: c.released, rank: i,
      catalogArtist: artist.name, queryArtist: c.track.artist.name, deezerId: c.track.id,
    })),
    attempts,
  };
}

/**
 * CRATE_NOTFOUND_FALLBACK only. Called once everything else has failed to identify the exact track:
 * tries each artist-guess split (the same splits identifyViaReccoBeats tries) as a Deezer artist
 * search, and if exactly one artist matches a split, offers that artist's catalogue instead of a
 * flat "not found" - e.g. "love touch - hame" finds nothing as a whole string, but "hame" alone is
 * a real artist Deezer knows.
 */
async function fallbackArtistFromSplits(query: string, attempts: AnalysisAttempt[]): Promise<AnalysisOutcome | null> {
  const tried = new Set<string>();
  for (const guess of artistGuessSplits(query)) {
    const key = normalize(guess);
    if (!key || tried.has(key)) continue;
    tried.add(key);
    let matches: Awaited<ReturnType<typeof deezer.findArtistOptions>> = [];
    try {
      matches = await deezer.findArtistOptions(guess);
    } catch (e) {
      attempts.push({ step: "identify:artist-fallback", outcome: "error", detail: errText(e) });
      continue;
    }
    if (matches.length !== 1) continue;
    const out = await catalogOutcome(matches[0], attempts);
    if (out && out.status === "ambiguous") {
      attempts.push({ step: "identify:artist-fallback", outcome: "hit", detail: `"${guess}" -> ${matches[0].name}` });
      return { ...out, notFoundFallback: true };
    }
  }
  return null;
}

/** The pick-list for one specific artist - what tapping an artist in the "which did you mean" list asks for. */
export async function analyzeArtistId(artistId: number): Promise<AnalysisOutcome> {
  const attempts: AnalysisAttempt[] = [];
  try {
    const artist = await deezer.getArtist(artistId);
    const out = await catalogOutcome(artist, attempts);
    if (out) return out;
    attempts.push({ step: "identify:artist-only", outcome: "no-data" });
  } catch (e) {
    attempts.push({ step: "identify:artist-only", outcome: "error", detail: errText(e) });
  }
  return { status: "not-found", attempts };
}

/**
 * Analyze one exact Deezer recording, named by its id rather than looked for by text.
 *
 * An artist's catalogue is read from their album pages, which carry the full title - "Catch Me
 * (Demo Version)". Deezer's own text search cannot find that back: searching the exact string it
 * gave us returns nothing, while dropping "(Demo Version)" returns five results. So a track Crate
 * had just listed came back "not found" the moment someone tapped it. The picker now carries the
 * id, and this skips the search that was losing it.
 */
export async function analyzeDeezerId(deezerId: number): Promise<AnalysisOutcome> {
  const attempts: AnalysisAttempt[] = [];

  const known = db.findByDeezerId(deezerId);
  if (known) {
    attempts.push({ step: "database:by-id", outcome: "hit" });
    return { status: "analyzed", track: known, fromCache: true, attempts };
  }

  let deezerTrack: DeezerTrack;
  try {
    deezerTrack = await deezer.getTrack(deezerId);
    attempts.push({ step: "identify:deezer-id", outcome: "hit",
      detail: `${deezerTrack.artist.name} - ${deezerTrack.title} (ISRC ${deezerTrack.isrc ?? "none"})` });
  } catch (e) {
    attempts.push({ step: "identify:deezer-id", outcome: "error", detail: errText(e) });
    return { status: "not-found", attempts };
  }

  // Same recording, already stored under a different spelling of the query.
  if (deezerTrack.isrc) {
    const byIsrc = db.findByIsrc(deezerTrack.isrc);
    if (byIsrc) {
      attempts.push({ step: "database:by-isrc", outcome: "hit" });
      return { status: "analyzed", track: byIsrc, fromCache: true, attempts };
    }
  }

  return runAdapters({ artist: deezerTrack.artist.name, title: deezerTrack.title, deezer: deezerTrack, deezerVersions: [], reccobeats: null }, attempts);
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
      // A bare name can be an artist, a song, or both ("Alignment" is a band and a song title). Look
      // for both and never pick one on the person's behalf: a song title that happens to match used
      // to hide the artist completely.
      let titleCandidates: DeezerTrack[] = [];
      try {
        titleCandidates = await deezer.findCandidatesByTitle(query);
      } catch (e) {
        attempts.push({ step: "identify:title-only", outcome: "error", detail: errText(e) });
      }
      let artistMatches: Awaited<ReturnType<typeof deezer.findArtistOptions>> = [];
      try {
        artistMatches = await deezer.findArtistOptions(query);
      } catch (e) {
        attempts.push({ step: "identify:artist-only", outcome: "error", detail: errText(e) });
      }

      const asCandidates = (list: DeezerTrack[]): TitleCandidate[] =>
        list.map((t) => ({ artist: t.artist.name, title: t.title, coverArt: deezer.coverOf(t) }));

      if (artistMatches.length > 0 && (titleCandidates.length > 0 || artistMatches.length > 1)) {
        attempts.push({ step: "identify:artist-or-song", outcome: "hit",
          detail: `${artistMatches.length} artist(s) and ${titleCandidates.length} song(s) match - asking which` });
        return {
          status: "ambiguous",
          candidates: asCandidates(titleCandidates),
          artistOptions: artistMatches.map((a) => ({
            id: a.id, name: a.name, fans: a.nb_fan ?? 0, albums: a.nb_album ?? null, picture: a.picture_medium ?? null,
          })),
          attempts,
        };
      }

      if (artistMatches.length === 1) {
        // Only an artist fits: offer their tracks to pick from, e.g. someone searching "Daft Punk".
        try {
          const out = await catalogOutcome(artistMatches[0], attempts);
          if (out) return out;
        } catch (e) {
          attempts.push({ step: "identify:artist-only", outcome: "error", detail: errText(e) });
        }
      }

      if (titleCandidates.length > 1) {
        attempts.push({ step: "identify:title-only", outcome: "hit", detail: `${titleCandidates.length} artists share this title` });
        return { status: "ambiguous", candidates: asCandidates(titleCandidates), attempts };
      }

      if (titleCandidates.length === 1) {
        attempts.push({ step: "identify:title-only", outcome: "hit", detail: "only one artist has this title" });
        deezerTrack = titleCandidates[0];
        artist = deezerTrack.artist.name;
        title = deezerTrack.title;
      } else {
        // Off by default - only exactly "1" turns it on. Never silently changes what a tester sees.
        if (process.env.CRATE_NOTFOUND_FALLBACK === "1") {
          const fallback = await fallbackArtistFromSplits(query, attempts);
          if (fallback) return fallback;
        }
        return { status: "not-found", attempts };
      }
    }
  }

  // 3. Analysis adapters, in order
  return runAdapters({ artist, title, deezer: deezerTrack, deezerVersions, reccobeats: rbTrack }, attempts);
}

/** Each analysis source in turn, stopping at the first that measures the track. Shared by both ways
 *  in: a typed query, and an exact Deezer id tapped from an artist's catalogue. */
async function runAdapters(ctx: AnalysisContext, attempts: AnalysisAttempt[]): Promise<AnalysisOutcome> {
  const { artist, title, deezer: deezerTrack, reccobeats: rbTrack } = ctx;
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
