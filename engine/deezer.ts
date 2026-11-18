// Deezer public API: track identity (ISRC), preview clips, cover art, fan counts,
// related artists, and a BPM field that is 0 when unknown (which is most underground tracks).
import { fetchJson } from "./http";
import type { TrackIdentity } from "./types";
import { normalizeTitle, nameIsExtensionOf, nameLooksLike, queryFuzzyMatchesTrack, queryIsJustTitle, queryMatchesTrack, sameArtist, titleWordsMissingFromQuery } from "./normalize";

const BASE = "https://api.deezer.com";

export interface DeezerTrack {
  id: number;
  title: string;
  isrc?: string;
  duration: number;
  bpm?: number;
  preview: string;
  release_date?: string;
  artist: { id: number; name: string; nb_fan?: number };
  contributors?: { id: number; name: string }[];
  album: { id?: number; title: string; cover_big?: string; cover_medium?: string; release_date?: string };
}

export interface DeezerArtist {
  id: number;
  name: string;
  nb_fan: number;
  nb_album?: number;
  picture_medium?: string;
}

// Deezer's quota is shared by everything here, so background work can starve live searches: once it
// is gone, a search cannot identify a track at all. Every quota refusal starts a cooldown that
// background jobs are expected to respect (see isQuotaExhausted); searches themselves still try,
// since a user waiting on a result should always get whatever Deezer will still answer.
const QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
let quotaBlockedUntil = 0;

/**
 * Turns Deezer's error object into a thrown error, starting the quota cooldown when that is what it
 * is. Every path that reads a Deezer response must come through here - getTrackByIsrc threw its own
 * error at first and, being the one call the preview backfill makes, that job never saw the cooldown
 * and kept spending quota the searches needed.
 */
function throwDeezerError(error: any): never {
  const message = error?.message || JSON.stringify(error);
  if (/quota|too many request/i.test(message)) quotaBlockedUntil = Date.now() + QUOTA_COOLDOWN_MS;
  throw new Error(`Deezer error: ${message}`);
}

/** True while Deezer is refusing calls for quota reasons. Background jobs must not call during this. */
export function isQuotaExhausted(): boolean {
  return Date.now() < quotaBlockedUntil;
}

export function quotaCooldownSecondsLeft(): number {
  return Math.max(0, Math.ceil((quotaBlockedUntil - Date.now()) / 1000));
}

async function deezer<T>(pathAndQuery: string): Promise<T> {
  const data = await fetchJson<any>("Deezer", `${BASE}${pathAndQuery}`);
  // Deezer reports errors (including rate limiting) with HTTP 200 and an `error` object
  if (data?.error) throwDeezerError(data.error);
  return data as T;
}

export async function getTrack(id: number): Promise<DeezerTrack> {
  return deezer<DeezerTrack>(`/track/${id}`);
}

export async function getArtist(id: number): Promise<DeezerArtist> {
  return deezer<DeezerArtist>(`/artist/${id}`);
}

/**
 * Finds the track a free-text query refers to. Deezer's search returns unrelated tracks
 * instead of nothing (e.g. "igneqz" -> Aloe Blacc), so every result is verified with queryMatchesTrack.
 */
export async function findVerifiedTracks(query: string): Promise<DeezerTrack[]> {
  const res = await deezer<{ data: DeezerTrack[] }>(`/search?q=${encodeURIComponent(query)}&limit=25`);
  const found = res.data || [];
  let verified = found.filter((t) => queryMatchesTrack(query, t.artist.name, t.title));
  // Nothing passed the strict check: look again, allowing misspellings and a different word order.
  // Deezer already found these (its own search is forgiving) - this only decides whether we believe it.
  if (verified.length === 0) verified = found.filter((t) => queryFuzzyMatchesTrack(query, t.artist.name, t.title));
  // Results whose whole title is in the query (not a remix of it) first, otherwise Deezer's order
  const extra = (t: DeezerTrack) => titleWordsMissingFromQuery(query, t.title);
  return verified.sort((a, b) => extra(a) - extra(b));
}

export async function findTrackByQuery(query: string): Promise<DeezerTrack | null> {
  return (await findVerifiedTracks(query))[0] ?? null;
}

/**
 * When a query has no artist in it at all (e.g. just "Fatal Attraction"), queryMatchesTrack can
 * never confirm a single track - several different artists can share the exact same title. Rather
 * than guessing which one, this collects one track per distinct artist whose title exactly matches,
 * so the caller can ask the person to pick.
 */
export async function findCandidatesByTitle(query: string, limit = 25): Promise<DeezerTrack[]> {
  const res = await deezer<{ data: DeezerTrack[] }>(`/search?q=${encodeURIComponent(query)}&limit=25`);
  const matches = (res.data || []).filter((t) => queryIsJustTitle(query, t.title));
  const seenArtists = new Set<number>();
  const out: DeezerTrack[] = [];
  for (const t of matches) {
    if (seenArtists.has(t.artist.id)) continue;
    seenArtists.add(t.artist.id);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

export async function findArtistExact(name: string): Promise<DeezerArtist | null> {
  const res = await deezer<{ data: DeezerArtist[] }>(`/search/artist?q=${encodeURIComponent(name)}&limit=10`);
  // Namesakes are common ("Andy Martin" has at least two), and Deezer does not list the real one first.
  return (res.data || []).filter((a) => sameArtist(a.name, name)).sort((x, y) => (y.nb_fan ?? 0) - (x.nb_fan ?? 0))[0] ?? null;
}

/**
 * Finds an artist by a name that was typed by hand (the nightly seed list), so it accepts Deezer's
 * own best guess when nothing matches exactly - a list is written from memory, and "Alix Perez" or
 * an accent typed differently should still find the artist rather than silently skip them.
 */
export async function findArtistLoose(name: string): Promise<DeezerArtist | null> {
  const res = await deezer<{ data: DeezerArtist[] }>(`/search/artist?q=${encodeURIComponent(name)}&limit=10`);
  const found = res.data || [];
  // Short one-word names have namesakes, and Deezer does not put the well-known one first: a search
  // for "Dimension" returned an artist with one fan, not the drum and bass producer. Among names that
  // match, the biggest following is the one a DJ meant.
  const byReach = (list: DeezerArtist[]) => list.sort((x, y) => (y.nb_fan ?? 0) - (x.nb_fan ?? 0))[0] ?? null;
  const exact = byReach(found.filter((a) => sameArtist(a.name, name)));
  if (exact) return exact;
  // Deezer answers every search with something, so its best guess is only taken when the name really
  // is the same artist spelled differently. Without this, "amml" came back as Amy Winehouse.
  // A name the typed one simply runs into ("kayir" -> "Kayiri") is the same artist; one that differs
  // by a swapped letter ("kayir" -> "Kayin") is a different one that happens to be close, and may
  // well have the bigger following - so closeness decides before reach does.
  const loose = found.filter((a) => nameLooksLike(name, a.name));
  return loose.sort((x, y) => {
    const ext = Number(nameIsExtensionOf(name, y.name)) - Number(nameIsExtensionOf(name, x.name));
    return ext !== 0 ? ext : (y.nb_fan ?? 0) - (x.nb_fan ?? 0);
  })[0] ?? null;
}

/**
 * Every artist a typed name could mean, for a search that is only a name. All the artists called
 * exactly that (best-followed first - "Alignment" is one band and three near-empty namesakes); when
 * none is called exactly that, the single closest spelling ("rodhad" for Rødhåd), same rule as
 * findArtistLoose. Empty when nothing really matches, so a search never offers a random artist.
 */
export async function findArtistOptions(name: string, max = 4): Promise<DeezerArtist[]> {
  const res = await deezer<{ data: DeezerArtist[] }>(`/search/artist?q=${encodeURIComponent(name)}&limit=10`);
  const found = res.data || [];
  // A profile with no albums has nothing to list (Deezer has an empty second "Daft Punk"), so it is
  // never offered - it would turn the most obvious searches into a question.
  const exact = found.filter((a) => sameArtist(a.name, name) && (a.nb_album ?? 1) > 0).sort((x, y) => (y.nb_fan ?? 0) - (x.nb_fan ?? 0));
  if (exact.length > 0) return exact.slice(0, max);
  const loose = found.filter((a) => nameLooksLike(name, a.name)).sort((x, y) => {
    const ext = Number(nameIsExtensionOf(name, y.name)) - Number(nameIsExtensionOf(name, x.name));
    return ext !== 0 ? ext : (y.nb_fan ?? 0) - (x.nb_fan ?? 0);
  });
  return loose.slice(0, 1);
}

export async function getRelatedArtists(artistId: number, limit = 10): Promise<DeezerArtist[]> {
  const res = await deezer<{ data: DeezerArtist[] }>(`/artist/${artistId}/related?limit=${limit}`);
  return res.data || [];
}

export async function getArtistTopTracks(artistId: number, limit = 10): Promise<DeezerTrack[]> {
  const res = await deezer<{ data: DeezerTrack[] }>(`/artist/${artistId}/top?limit=${limit}`);
  return res.data || [];
}

export interface CatalogTrack {
  track: DeezerTrack;
  /** Everyone credited, the searched artist first - Deezer files a collab under its main artist only. */
  artists: string[];
  album: string;
  year: string | null;
  /** Full release date when Deezer gives one - what "newest first" sorts on. */
  released: string | null;
  cover: string | null;
}

/**
 * An artist's whole catalogue, not just Deezer's "top tracks" - which for a small artist is five
 * songs out of eleven albums. The popular ones come first, then everything else newest-first, one
 * entry per title (singles reappear on albums and EPs). One call for the albums plus one per album,
 * so it is capped; the picker only shows it, nothing here is stored.
 */
export async function getArtistCatalog(artistId: number, artistName: string, cap = 40, maxAlbums = 10): Promise<CatalogTrack[]> {
  return (await getArtistCatalogPage(artistId, artistName, cap, maxAlbums, 0)).tracks;
}

/**
 * The same list, one page of albums at a time. `albumOffset` 0 is the newest `maxAlbums` albums (plus the top tracks, which lead the list);
 * 10 is the next ten, older ones, and so on. `hasMore` says older albums exist beyond this page. `complete` is false when any of the
 * Deezer calls failed along the way (the rest are still returned), so a caller that wants to keep the answer can tell a whole list from a
 * partial one - a list cut short by a quota refusal must never be kept as if it were the whole thing.
 */
export async function getArtistCatalogPage(artistId: number, artistName: string, cap = 40, maxAlbums = 10, albumOffset = 0): Promise<{ tracks: CatalogTrack[]; hasMore: boolean; complete: boolean }> {
  let complete = true;
  const top = albumOffset === 0 ? await getArtistTopTracks(artistId, 15).catch(() => { complete = false; return [] as DeezerTrack[]; }) : [];
  const allAlbums = ((await deezer<{ data: any[] }>(`/artist/${artistId}/albums?limit=100`).catch(() => { complete = false; return { data: [] as any[] }; })).data || [])
    .filter((a) => a?.id)
    .sort((a, b) => String(b.release_date || "").localeCompare(String(a.release_date || "")));
  const albums = allAlbums.slice(albumOffset, albumOffset + maxAlbums);
  const hasMore = allAlbums.length > albumOffset + maxAlbums;

  // Names credited on a track, the searched artist first. Tracks Deezer files under a collaborator
  // ("VERMILLION 01" is Ignez's, with Rødhåd credited beside her) would otherwise show no trace of
  // the artist whose list this is.
  const credit = (main: string, others: { id?: number; name: string }[] = []): string[] => {
    const all = [{ id: undefined as number | undefined, name: main }, ...others];
    const names = [artistName];
    for (const c of all) if (c.id !== artistId && !names.some((n) => sameArtist(n, c.name))) names.push(c.name);
    return names;
  };

  const fromAlbums = await Promise.all(albums.map(async (al): Promise<CatalogTrack[]> => {
    try {
      // The album itself, not just its track list: only the album carries the co-credits.
      const full = await deezer<any>(`/album/${al.id}`);
      const tracks: DeezerTrack[] = full?.tracks?.data || [];
      const albumCredits: { id: number; name: string }[] = full?.contributors || [];
      const heIsCoCredit = albumCredits.some((c) => c.id === artistId) && full?.artist?.id !== artistId && !/various artists/i.test(full?.artist?.name || "");
      return tracks
        // His own tracks - or, on a release credited to someone else with him beside them, all of it.
        // A DJ mix or compilation credited to him is not: its tracks belong to other artists.
        .filter((t) => t.artist?.id === artistId || heIsCoCredit)
        .map((t) => ({
          track: { ...t, album: { id: al.id, title: al.title, cover_big: al.cover_big, cover_medium: al.cover_medium, release_date: al.release_date } },
          artists: credit(t.artist?.name ?? "", albumCredits.filter((c) => c.id !== artistId && c.name !== t.artist?.name)),
          album: al.title,
          year: al.release_date ? String(al.release_date).slice(0, 4) : null,
          released: al.release_date || null,
          cover: al.cover_big || al.cover_medium || null,
        }));
    } catch {
      complete = false;
      return [];
    }
  }));

  const seen = new Set<string>();
  const out: CatalogTrack[] = [];
  const take = (c: CatalogTrack) => {
    const key = normalizeTitle(c.track.title);
    // Drumless/karaoke editions and studio outtakes repeat a whole album under other names.
    if (/drumless|karaoke|outtake/i.test(c.track.title)) return;
    if (seen.has(key) || out.length >= cap) return;
    seen.add(key);
    out.push(c);
  };
  const byTitle = new Map(fromAlbums.flat().map((c) => [normalizeTitle(c.track.title), c]));
  for (const t of top) {
    // Top tracks come with each track's own credits, which are the better ones to show.
    const names = credit(t.artist.name, (t.contributors ?? []) as { id?: number; name: string }[]);
    const base = byTitle.get(normalizeTitle(t.title)) ?? { track: t, album: t.album?.title ?? "", year: (t.album?.release_date ?? t.release_date ?? "").slice(0, 4) || null, released: t.album?.release_date ?? t.release_date ?? null, cover: coverOf(t) };
    take({ ...base, artists: names });
  }
  for (const c of fromAlbums.flat()) take(c);
  return { tracks: out, hasMore, complete };
}

// Distributors and aggregators appear in Deezer's label field just like a real imprint does, but they
// carry no scene meaning at all: half the underground releases on here come through the same handful
// of them, so treating those as "same label" would tie unrelated records together.
const NOT_A_LABEL = new Set([
  "believe", "the orchard", "absolute", "absolute label services", "distrokid", "tunecore",
  "cd baby", "cdbaby", "symphonic distribution", "ingrooves", "awal", "fuga", "idol", "kontor new media",
  "label engine", "amuse", "routenote", "believe digital", "independent", "self released", "self-released",
  "unknown", "n/a", "none",
]);

export interface DeezerRelease {
  label: string | null;
  genres: string[];
}

/** A release's label and genre tags. Deezer keeps both on the album, never on the track. */
export async function getRelease(albumId: number): Promise<DeezerRelease> {
  const album = await deezer<any>(`/album/${albumId}`);
  const raw = typeof album?.label === "string" ? album.label.trim() : "";
  const label = raw && !NOT_A_LABEL.has(raw.toLowerCase()) ? raw : null;
  const genres = (album?.genres?.data ?? [])
    .map((g: any) => (typeof g?.name === "string" ? g.name.trim() : ""))
    .filter(Boolean);
  return { label, genres };
}

export function coverOf(t: DeezerTrack): string | null {
  return t.album?.cover_big || t.album?.cover_medium || null;
}

/** Deezer preview links are signed and expire (`exp=<unix seconds>` in the URL). */
export function previewExpired(url: string | null, marginSec = 600): boolean {
  if (!url) return true;
  const m = url.match(/exp=(\d+)/);
  if (!m) return false;
  return Number(m[1]) < Date.now() / 1000 + marginSec;
}

export function toIdentity(t: DeezerTrack, fans: number | null): TrackIdentity {
  return {
    artist: t.artist.name,
    title: t.title,
    isrc: t.isrc ?? null,
    deezerId: t.id,
    deezerArtistId: t.artist.id,
    reccobeatsId: null,
    spotifyId: null,
    previewUrl: t.preview || null,
    coverUrl: coverOf(t),
    artistFans: fans,
    durationSec: t.duration || null,
    releaseDate: t.release_date ?? t.album?.release_date ?? null,
    albumTitle: t.album?.title ?? null,
    albumId: t.album?.id ?? null,
    // Filled in later by the release backfill: the label lives on the album, not on the track.
    label: null,
    genres: [],
  };
}

/** Looks a recording up by ISRC. Null when Deezer doesn't have it. */
export async function getTrackByIsrc(isrc: string): Promise<DeezerTrack | null> {
  const data = await fetchJson<any>("Deezer", `${BASE}/track/isrc:${encodeURIComponent(isrc)}`);
  if (data?.error?.code === 800) return null; // "no data"
  if (data?.error) throwDeezerError(data.error);
  return data as DeezerTrack;
}
