// Grows the library around a searched track: the artist and their Deezer "related artists",
// with each artist's catalog (and measured features) taken from ReccoBeats.
// Only tracks with measured features are stored.
import fs from "fs";
import path from "path";
import * as db from "./db";
import * as deezer from "./deezer";
import type { DeezerArtist, DeezerTrack } from "./deezer";
import * as reccobeats from "./reccobeats";
import type { RbTrack } from "./reccobeats";
import { mapLimit } from "./http";
import { featuresFromReccoBeats } from "./adapters";
import { artistsOverlap, normalizeTitle } from "./normalize";
import { keepNeighbours } from "./neighbours";
import { artistTags } from "./musicbrainz";
import type { AnalyzedTrack, TrackIdentity } from "./types";

const RELATED_ARTISTS = 10;
const REEXPAND_AFTER_DAYS = 7;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The list of MusicBrainz tags that keep a related artist out of growth entirely - commercial pop
// and chart dance, not any underground electronic or rock scene. Only checked against a related
// artist pulled in through Deezer's "similar artists" (growFromArtist below); a name typed into
// seeds.txt by hand is never filtered, because typing it there already was the vetting. Mirrors
// seeds.txt: a tracked default, with an optional server-local data/genre-blocklist.txt override
// that a deploy never touches.
function genreBlocklistPath(): string {
  if (process.env.CRATE_GENRE_BLOCKLIST_PATH) return process.env.CRATE_GENRE_BLOCKLIST_PATH;
  const serverLocal = path.resolve(process.cwd(), "data", "genre-blocklist.txt");
  return fs.existsSync(serverLocal) ? serverLocal : path.resolve(process.cwd(), "genre-blocklist.txt");
}
let blocklistCache: Set<string> | null = null;
function genreBlocklist(): Set<string> {
  if (blocklistCache) return blocklistCache;
  const file = genreBlocklistPath();
  const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
  blocklistCache = new Set(
    lines.map((l) => l.trim().toLowerCase()).filter((l) => l.length > 0 && !l.startsWith("#"))
  );
  return blocklistCache;
}
/**
 * True when a related artist's MusicBrainz tags say they're off-brand for Crate - commercial pop
 * or chart dance, not the underground scene growth is meant to widen. No tags on file (about half
 * of artists) always passes: "MusicBrainz doesn't know" must never be read as "mainstream". One
 * paced request, same courtesy as every other MusicBrainz call (musicbrainz.ts: at most 1/second).
 */
async function passesGenreFilter(name: string): Promise<boolean> {
  const blocked = genreBlocklist();
  if (blocked.size === 0) return true;
  try {
    const tags = await artistTags(name);
    if (!tags || tags.tags.length === 0) return true;
    return !tags.tags.some((t) => blocked.has(t.toLowerCase()));
  } catch {
    return true; // a lookup failure never blocks growth - the Deezer fan cap is the real brake
  }
}

// Deezer's quota is shared with live searches, and a search that cannot reach Deezer cannot identify
// a track at all - so this job must always come second. Small bites behind each search, two at a
// time, and it stops the moment Deezer complains about quota rather than spending what a waiting
// user needs. Clearing the backlog slowly is fine; breaking search to do it is not.
const PREVIEW_BATCH = 8;
const PREVIEW_CONCURRENCY = 2;
const RELEASE_BATCH = 6;

// How many tracks a related artist may add beyond the ones that arrive already playable. A track that
// matches the artist's Deezer top tracks comes with its preview attached; every other track lands
// unusable and costs two more Deezer calls (preview, label) before matching can touch it. Searching
// was adding ~300 tracks each against a quota that clears ~750 a run, so the unusable pile outgrew
// the work done on it. Capping these keeps every related artist - the scene coverage - while slowing
// the part that actually costs. The seed's own artist is exempt, and the tracks left out are not lost:
// the artist is revisited after REEXPAND_AFTER_DAYS and the next few are taken then.
//
// Raised from 8 once the backlog that justified it was gone (21,865 waiting then, 403 now - the
// overnight job clears far more in a night than this adds). The low cap had a side effect worth
// naming: the tracks that "arrive playable" are the artist's Deezer TOP 15, which for a producer are
// their club records at their usual tempo. Everything slower, longer or stranger is an album track,
// and album tracks were exactly what the cap threw away - so the pool kept thickening at 115-135 BPM
// and stayed thin at the edges, no matter who was seeded. Env-settable so it can be tuned on the
// server without a deploy.
const EXTRAS_PER_RELATED_ARTIST = Number(process.env.CRATE_EXTRAS_PER_ARTIST || 25);

export interface PreviewBackfillReport {
  attempted: number;
  attached: number;
  unavailable: number;
  mismatched: number;
  /** Set when the run stopped early to leave Deezer's remaining quota for searches. */
  stoppedForQuota?: boolean;
  errors: string[];
}

/**
 * Gives stored tracks the preview clip they are missing, so matching can reach them.
 *
 * Tracks added by growLibraryAround mostly arrive without one - only an artist's Deezer top tracks
 * carry it - and findMatches drops any track with no preview, because a card that cannot be
 * auditioned reads as broken. The clip was only ever fetched for tracks that had already been picked
 * as matches, so a track needed a preview to be chosen and was only given one once chosen: most of
 * the library could never get in. This closes that loop by looking the clip up ahead of time.
 *
 * The identity check matters: an ISRC lookup can land on a different recording, and attaching that
 * would put the wrong audio behind a track's name. Anything whose credits don't overlap is left
 * alone rather than guessed at.
 */
export async function backfillPreviews(batch = PREVIEW_BATCH): Promise<PreviewBackfillReport> {
  const report: PreviewBackfillReport = { attempted: 0, attached: 0, unavailable: 0, mismatched: 0, errors: [] };
  if (deezer.isQuotaExhausted()) {
    report.stoppedForQuota = true;
    return report;
  }

  const pending = db.tracksMissingPreview(batch);
  report.attempted = pending.length;
  if (pending.length === 0) return report;

  await mapLimit(pending, PREVIEW_CONCURRENCY, async (track) => {
    // Checked per track, not just up front: the quota can run out mid-batch, and every further call
    // then takes from what a live search needs.
    if (deezer.isQuotaExhausted()) {
      report.stoppedForQuota = true;
      return;
    }
    try {
      const dz = await deezer.getTrackByIsrc(track.isrc!);
      if (!dz || !dz.preview) {
        db.markPreviewChecked(track.id);
        report.unavailable++;
        return;
      }
      const credited = [dz.artist.name, ...(dz.contributors ?? []).map((c) => c.name)];
      if (!artistsOverlap(track.artist, credited)) {
        db.markPreviewChecked(track.id);
        report.mismatched++;
        return;
      }
      if (dz.album?.id) db.setAlbumId(track.id, dz.album.id); // saves a call when the label is fetched later
      try {
        db.attachDeezer(track.id, dz.id, dz.artist.id, dz.preview, deezer.coverOf(dz));
      } catch (e) {
        // deezer_id is unique, and two stored rows can be the same Deezer recording. The clip is what
        // matters here, so take it without the id rather than failing and retrying this row forever.
        if (!/UNIQUE constraint/i.test((e as Error).message)) throw e;
        db.attachPreviewOnly(track.id, dz.preview, deezer.coverOf(dz));
      }
      report.attached++;
    } catch (e) {
      // Left untouched on an error (rate limit, timeout) so the next pass retries it.
      if (report.errors.length < 3) report.errors.push(`ISRC ${track.isrc}: ${(e as Error).message}`);
    }
  });

  return report;
}

export interface ReleaseBackfillReport {
  attempted: number;
  labelled: number;
  noLabel: number;
  stoppedForQuota?: boolean;
  errors: string[];
}

/**
 * Fills in the label (and Deezer's genre tags) a track was released on, which scoring uses to tell
 * tracks of the same scene apart from ones that merely share a tempo. Deezer keeps both on the album,
 * so a track whose album id is already known costs one call and any other costs two - which is why
 * the preview backfill records the album id as it goes.
 *
 * Same discipline as the preview backfill: small batches, low concurrency, and it stands down the
 * moment Deezer starts refusing on quota, because a live search needs that quota more than this does.
 */
export async function backfillReleases(batch = RELEASE_BATCH): Promise<ReleaseBackfillReport> {
  const report: ReleaseBackfillReport = { attempted: 0, labelled: 0, noLabel: 0, errors: [] };
  if (deezer.isQuotaExhausted()) {
    report.stoppedForQuota = true;
    return report;
  }

  const pending = db.tracksMissingRelease(batch);
  report.attempted = pending.length;
  if (pending.length === 0) return report;

  await mapLimit(pending, PREVIEW_CONCURRENCY, async (track) => {
    if (deezer.isQuotaExhausted()) {
      report.stoppedForQuota = true;
      return;
    }
    try {
      let albumId = track.albumId;
      if (!albumId) {
        const dz = track.isrc ? await deezer.getTrackByIsrc(track.isrc) : null;
        if (!dz?.album?.id) {
          db.attachRelease(track.id, null, []);
          report.noLabel++;
          return;
        }
        albumId = dz.album.id;
        db.setAlbumId(track.id, albumId);
      }
      const release = await deezer.getRelease(albumId);
      db.attachRelease(track.id, release.label, release.genres);
      if (release.label) report.labelled++;
      else report.noLabel++;
    } catch (e) {
      if (report.errors.length < 3) report.errors.push(`track ${track.id}: ${(e as Error).message}`);
    }
  });

  return report;
}

export interface LabelBackfillReport {
  /** Distinct albums asked about - the real cost, since one answer fills every track on the release. */
  albumsAsked: number;
  /** Tracks that got a label out of it, and tracks whose release genuinely has none. */
  tracksLabelled: number;
  tracksNoLabel: number;
  /** Album lookups by ISRC, for tracks stored without an album id. One call each, so they go last. */
  isrcLookups: number;
  stoppedForQuota?: boolean;
  errors: string[];
}

/**
 * The overnight label fill. Same job as backfillReleases, done per ALBUM rather than per track.
 *
 * A label belongs to the release, so a twelve-track album needs one answer, not twelve. Riding along
 * with live searches six tracks at a time, that waste is why coverage sat at well under a tenth of the
 * library while scoring's only "what IS this music" signal stayed blind. Grouping first turns the same
 * quota into roughly an order of magnitude more tracks filled.
 *
 * Tracks stored without an album id are handled last and one at a time, since each needs its own ISRC
 * lookup before it can be grouped at all. Everything stops the moment Deezer pushes back: a tester
 * mid-search needs that quota far more than this does.
 */
export async function backfillLabels(
  maxAlbums = Number(process.env.CRATE_LABEL_MAX_ALBUMS || 1200),
  pauseMs = Number(process.env.CRATE_LABEL_PAUSE_MS || 300),
  onProgress?: (r: LabelBackfillReport) => void,
): Promise<LabelBackfillReport> {
  const report: LabelBackfillReport = { albumsAsked: 0, tracksLabelled: 0, tracksNoLabel: 0, isrcLookups: 0, errors: [] };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const seenAlbums = new Set<number>();

  while (report.albumsAsked < maxAlbums) {
    if (deezer.isQuotaExhausted()) {
      report.stoppedForQuota = true;
      return report;
    }
    // A wide slice, because the point is to find tracks that SHARE an album. tracksMissingRelease
    // puts the ones that already know their album first, so ISRC lookups only start once those run out.
    const pending = db.tracksMissingRelease(500);
    if (pending.length === 0) return report;

    const byAlbum = new Map<number, number>();
    const needIsrc: AnalyzedTrack[] = [];
    for (const t of pending) {
      if (t.albumId) byAlbum.set(t.albumId, (byAlbum.get(t.albumId) ?? 0) + 1);
      else needIsrc.push(t);
    }
    // An album already asked about this run that is still pending means its tracks could not be
    // updated (a different album id on the row, say). Dropping it stops the loop spinning on it.
    for (const id of seenAlbums) byAlbum.delete(id);

    if (byAlbum.size === 0 && needIsrc.length === 0) return report;

    // Biggest releases first: the most tracks filled per call.
    const albums = [...byAlbum.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

    for (const albumId of albums) {
      if (report.albumsAsked >= maxAlbums) return report;
      if (deezer.isQuotaExhausted()) {
        report.stoppedForQuota = true;
        return report;
      }
      seenAlbums.add(albumId);
      try {
        const release = await deezer.getRelease(albumId);
        const filled = db.attachReleaseByAlbum(albumId, release.label, release.genres);
        report.albumsAsked++;
        if (release.label) report.tracksLabelled += filled;
        else report.tracksNoLabel += filled;
      } catch (e) {
        const message = (e as Error).message;
        // "no data" means Deezer does not have that album at all - a dead id that would otherwise be
        // re-asked on every run forever. Recorded as checked so the quota is never spent on it again.
        // Anything else (network, quota) is left pending on purpose, to be retried another night.
        if (/no data/i.test(message)) {
          report.tracksNoLabel += db.attachReleaseByAlbum(albumId, null, []);
          report.albumsAsked++;
        } else if (report.errors.length < 3) {
          report.errors.push(`album ${albumId}: ${message}`);
        }
      }
      onProgress?.(report);
      await sleep(pauseMs);
    }

    // Only once no grouped work is left: these cost a call each just to learn the album.
    if (albums.length === 0) {
      for (const track of needIsrc.slice(0, 50)) {
        if (deezer.isQuotaExhausted()) {
          report.stoppedForQuota = true;
          return report;
        }
        try {
          const dz = track.isrc ? await deezer.getTrackByIsrc(track.isrc) : null;
          report.isrcLookups++;
          if (!dz?.album?.id) {
            // Recorded as asked, so it is never asked about again.
            db.attachRelease(track.id, null, []);
            report.tracksNoLabel++;
          } else {
            db.setAlbumId(track.id, dz.album.id);
          }
        } catch (e) {
          if (report.errors.length < 3) report.errors.push(`isrc ${track.isrc}: ${(e as Error).message}`);
        }
        await sleep(pauseMs);
      }
    }
  }
  return report;
}

/** Options for one growth. Unset, growth is exactly what it was. */
export interface GrowOptions {
  /** Do not grow an artist over this many Deezer fans (the searched or listed artist included), and do not
   *  fetch any neighbour over it. Their links are still saved for ranking. Unset = no limit.
   *  Used by scripts/add.ts, where an operator is asking for ONE named artist and may want even that
   *  one capped. */
  maxFans?: number;
  /** Do not fetch any Deezer "related artist" over this many fans - their link is still saved for
   *  ranking. Unlike maxFans, never applied to the artist growth was asked for by name: naming an
   *  artist directly (seeds.txt, or a tester's search) is its own vetting, the same reason the genre
   *  blocklist exempts them (growFromArtist). This is what the nightly job uses, so a scene artist
   *  who grew past the limit still gets finished, while nothing mainstream rides in beside them.
   *  Unset = no limit. */
  neighbourMaxFans?: number;
}

export interface GrowthReport {
  skipped?: string;
  artistsScanned: number;
  artistsConfirmed: number;
  tracksSeen: number;
  alreadyStored: number;
  added: number;
  /** Of `added`, how many arrived with a preview and were usable straight away. */
  addedPlayable: number;
  /** Left for a later pass by the per-artist cap. */
  deferred: number;
  withoutData: number;
  /** Related artists skipped before their catalogue was even fetched, for sitting on the genre blocklist. */
  genreRejected: number;
  errors: string[];
}

interface ArtistCatalog {
  artist: DeezerArtist;
  tracks: RbTrack[];
  deezerByTitle: Map<string, DeezerTrack>;
}

/**
 * ReccoBeats often has several artists with the same name (six called "DVS1"). The right one is
 * the one whose catalog shares track titles with the artist's Deezer top tracks; with no overlap
 * the artist is skipped rather than guessed.
 */
async function catalogFor(artist: DeezerArtist): Promise<ArtistCatalog | null> {
  const [top, candidates] = await Promise.all([
    deezer.getArtistTopTracks(artist.id, 15),
    reccobeats.findArtistsExact(artist.name),
  ]);
  const deezerByTitle = new Map(top.map((t) => [normalizeTitle(t.title), t]));
  if (deezerByTitle.size === 0) return null;

  // A name can match several ReccoBeats artists (e.g. six called "DVS1"); check them at once
  // rather than one after another, since each check is its own round trip.
  const candidateTracks = await Promise.all(candidates.map((c) => reccobeats.getArtistTracks(c.id, 1)));

  let best: { tracks: RbTrack[]; overlap: number } | null = null;
  for (const tracks of candidateTracks) {
    const overlap = tracks.filter((t) => deezerByTitle.has(normalizeTitle(t.trackTitle))).length;
    if (overlap > 0 && (!best || overlap > best.overlap)) best = { tracks, overlap };
  }
  return best ? { artist, tracks: best.tracks, deezerByTitle } : null;
}

function emptyReport(): GrowthReport {
  return {
    artistsScanned: 0, artistsConfirmed: 0, tracksSeen: 0, alreadyStored: 0, added: 0, addedPlayable: 0, deferred: 0,
    withoutData: 0, genreRejected: 0, errors: [],
  };
}

/** Grows around a track a tester searched for - the artist comes from the track's own identity. */
export async function growLibraryAround(seed: AnalyzedTrack): Promise<GrowthReport> {
  let seedArtist: DeezerArtist | null = null;
  try {
    seedArtist = seed.deezerArtistId
      ? await deezer.getArtist(seed.deezerArtistId)
      : await deezer.findArtistExact(seed.artist);
  } catch (e) {
    const report = emptyReport();
    report.errors.push(`Deezer artist lookup: ${(e as Error).message}`);
    return report;
  }
  if (!seedArtist) {
    const report = emptyReport();
    report.skipped = `artist "${seed.artist}" not found on Deezer`;
    return report;
  }
  return growFromArtist(seedArtist);
}

/**
 * Grows around an artist named in the nightly seed list (scripts/grow.ts), with no track to start
 * from. Searching only ever grows the library in the shape of what testers search, which is how the
 * pool ended up one scene deep; this is the way a scene nobody searched for gets in.
 */
export async function growLibraryAroundArtistName(name: string, opts: GrowOptions = {}): Promise<GrowthReport> {
  let seedArtist: DeezerArtist | null = null;
  try {
    seedArtist = await deezer.findArtistLoose(name);
  } catch (e) {
    const report = emptyReport();
    report.errors.push(`Deezer artist lookup for "${name}": ${(e as Error).message}`);
    return report;
  }
  if (!seedArtist) {
    const report = emptyReport();
    report.skipped = `artist "${name}" not found on Deezer`;
    return report;
  }
  return growFromArtist(seedArtist, opts);
}

/** The growth itself, once the starting artist is known either way. */
async function growFromArtist(seedArtist: DeezerArtist, opts: GrowOptions = {}): Promise<GrowthReport> {
  const report = emptyReport();
  if (opts.maxFans !== undefined && (seedArtist.nb_fan ?? 0) > opts.maxFans) {
    report.skipped = `${seedArtist.name} has ${seedArtist.nb_fan} fans, over the ${opts.maxFans} limit`;
    return report;
  }

  const last = db.artistExpandedAt(seedArtist.id);
  if (last && Date.now() - last.getTime() < REEXPAND_AFTER_DAYS * 86400_000) {
    report.skipped = `already grown from ${seedArtist.name} on ${last.toISOString().slice(0, 10)}`;
    return report;
  }

  let related: DeezerArtist[] = [];
  try {
    related = await deezer.getRelatedArtists(seedArtist.id, RELATED_ARTISTS);
  } catch (e) {
    report.errors.push(`Deezer related artists: ${(e as Error).message}`);
  }
  // The link was fetched to grow the library and then dropped. Kept now, for ranking: it costs nothing.
  if (related.length > 0) db.saveRelated(seedArtist.id, related.map((a) => a.id));
  // Whichever cap is tighter wins - add.ts can pass maxFans alone, the nightly job passes
  // neighbourMaxFans alone, and either way a neighbour only has to clear the stricter of the two.
  const neighbourCap = [opts.maxFans, opts.neighbourMaxFans].filter((n): n is number => n !== undefined);
  const byFans = keepNeighbours(related, neighbourCap.length > 0 ? Math.min(...neighbourCap) : undefined);
  // Genre check comes after the (free, local) fan check, so nothing already rejected spends a
  // MusicBrainz request. Sequential and paced - MusicBrainz asks for at most one request a second.
  const neighbours: DeezerArtist[] = [];
  for (const a of byFans) {
    if (await passesGenreFilter(a.name)) {
      neighbours.push(a);
    } else {
      report.genreRejected++;
    }
    await sleep(1100);
  }
  const artists = [seedArtist, ...neighbours];
  report.artistsScanned = artists.length;

  const catalogs = (await mapLimit(artists, 6, async (a) => {
    try {
      return await catalogFor(a);
    } catch (e) {
      report.errors.push(`Catalog for ${a.name}: ${(e as Error).message}`);
      return null;
    }
  })).filter((c): c is ArtistCatalog => c !== null);
  report.artistsConfirmed = catalogs.length;

  // Collect tracks not yet stored, remembering which artist (and Deezer track, if any) each belongs to
  const pending = new Map<string, { rb: RbTrack; catalog: ArtistCatalog }>();
  for (const catalog of catalogs) {
    for (const rb of catalog.tracks) {
      if (rb.isrc) pending.set(rb.isrc.toUpperCase(), { rb, catalog });
    }
  }
  report.tracksSeen = pending.size;
  const stored = db.knownIsrcs([...pending.keys()]);
  report.alreadyStored = stored.size;
  for (const isrc of stored) pending.delete(isrc);

  const arrivesPlayable = (p: { rb: RbTrack; catalog: ArtistCatalog }) => {
    const dz = p.catalog.deezerByTitle.get(normalizeTitle(p.rb.trackTitle));
    return !!dz && dz.artist.id === p.catalog.artist.id;
  };
  const extrasTaken = new Map<number, number>();
  for (const [isrc, p] of [...pending]) {
    if (arrivesPlayable(p) || p.catalog.artist.id === seedArtist.id) continue;
    const taken = extrasTaken.get(p.catalog.artist.id) ?? 0;
    if (taken >= EXTRAS_PER_RELATED_ARTIST) {
      pending.delete(isrc);
      report.deferred++;
    } else {
      extrasTaken.set(p.catalog.artist.id, taken + 1);
    }
  }

  if (pending.size > 0) {
    try {
      const features = await reccobeats.getFeatures([...pending.values()].map((p) => p.rb.id));
      for (const { rb, catalog } of pending.values()) {
        const f = features.get(rb.id);
        if (!f) {
          report.withoutData++;
          continue;
        }
        const fans = catalog.artist.nb_fan ?? null;
        const dz = catalog.deezerByTitle.get(normalizeTitle(rb.trackTitle));
        const base: TrackIdentity = dz && dz.artist.id === catalog.artist.id
          ? deezer.toIdentity(dz, fans)
          : {
              // Full credit (remixes/collabs list several artists); preview/cover are fetched by ISRC when shown
              artist: [...new Set(rb.artists.map((a) => a.name).filter((n) => !/^various artists$/i.test(n)))].join(", ") || catalog.artist.name,
              title: rb.trackTitle, isrc: rb.isrc, deezerId: null, albumId: null, label: null, genres: [],
              deezerArtistId: catalog.artist.id, reccobeatsId: null, spotifyId: null, previewUrl: null, coverUrl: null,
              artistFans: fans, durationSec: rb.durationMs ? Math.round(rb.durationMs / 1000) : null, releaseDate: null,
              albumTitle: null,
            };
        db.saveTrack(
          { ...base, isrc: rb.isrc, reccobeatsId: rb.id, spotifyId: reccobeats.spotifyIdOf(rb) },
          featuresFromReccoBeats(f, true),
          "reccobeats",
        );
        report.added++;
        if (dz && dz.artist.id === catalog.artist.id) report.addedPlayable++;
      }
    } catch (e) {
      report.errors.push(`ReccoBeats features: ${(e as Error).message}`);
    }
  }

  // Only mark as done when it actually worked, so a failed run is retried on the next search
  if (report.errors.length === 0 && report.artistsConfirmed > 0) db.markArtistExpanded(seedArtist.id, seedArtist.name);
  return report;
}
