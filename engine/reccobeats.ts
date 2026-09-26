// ReccoBeats API: catalog audio features (tempo, key, mode, energy...) looked up by ISRC or
// ReccoBeats/Spotify ID, plus analysis of an uploaded audio clip (tempo/energy, no key).
import { chunk, fetchJson } from "./http";
import { normalizeTitle, sameArtist } from "./normalize";

const BASE = "https://api.reccobeats.com/v1";
const MAX_IDS_PER_REQUEST = 40; // API rejects more: "size must be between 1 and 40"

export interface RbTrack {
  id: string;
  trackTitle: string;
  artists: { id: string; name: string }[];
  durationMs: number;
  isrc: string | null;
  href: string; // https://open.spotify.com/track/<spotifyId>
}

export interface RbFeatures {
  id?: string;
  href?: string;
  isrc?: string;
  tempo: number;
  key?: number;
  mode?: number;
  energy?: number;
  danceability?: number;
  instrumentalness?: number;
  valence?: number;
  acousticness?: number;
  loudness?: number;
}

export function spotifyIdOf(t: { href?: string }): string | null {
  const m = t.href?.match(/open\.spotify\.com\/track\/([A-Za-z0-9]+)/);
  return m ? m[1] : null;
}

/** Look up tracks by ISRC, ReccoBeats ID or Spotify ID (mixed is fine). */
export async function getTracks(ids: string[]): Promise<RbTrack[]> {
  const out: RbTrack[] = [];
  for (const batch of chunk(ids, MAX_IDS_PER_REQUEST)) {
    const res = await fetchJson<{ content: RbTrack[] }>("ReccoBeats", `${BASE}/track?ids=${batch.map(encodeURIComponent).join(",")}`);
    out.push(...(res.content || []));
  }
  return out;
}

/** Catalog audio features, keyed by ReccoBeats track ID. Tracks without features are simply absent. */
export async function getFeatures(ids: string[]): Promise<Map<string, RbFeatures>> {
  const out = new Map<string, RbFeatures>();
  for (const batch of chunk(ids, MAX_IDS_PER_REQUEST)) {
    const res = await fetchJson<{ content: RbFeatures[] }>("ReccoBeats", `${BASE}/audio-features?ids=${batch.map(encodeURIComponent).join(",")}`);
    for (const f of res.content || []) if (f.id && typeof f.tempo === "number" && f.tempo > 0) out.set(f.id, f);
  }
  return out;
}

/** Every ReccoBeats artist whose name exactly matches (there are often several, e.g. 6 x "DVS1"). */
export async function findArtistsExact(name: string): Promise<{ id: string; name: string }[]> {
  // The API rejects searches shorter than 3 characters (e.g. the artist "69"); such names can't be looked up
  if (name.trim().length < 3) return [];
  const res = await fetchJson<{ content: { id: string; name: string }[] }>(
    "ReccoBeats", `${BASE}/artist/search?searchText=${encodeURIComponent(name)}&size=25`);
  return (res.content || []).filter((a) => sameArtist(a.name, name));
}

export async function getArtistTracks(artistId: string, maxPages = 4): Promise<RbTrack[]> {
  const out: RbTrack[] = [];
  for (let page = 0; page < maxPages; page++) {
    const res = await fetchJson<{ content: RbTrack[]; totalPages: number }>(
      "ReccoBeats", `${BASE}/artist/${artistId}/track?size=50&page=${page}`);
    out.push(...(res.content || []));
    if (page + 1 >= (res.totalPages || 0)) break;
  }
  return out;
}

/** Finds an exact artist + title in the ReccoBeats catalog by name (used when there is no ISRC). */
export async function findTrackByName(artist: string, title: string): Promise<RbTrack | null> {
  const wanted = normalizeTitle(title);
  for (const a of await findArtistsExact(artist)) {
    const hit = (await getArtistTracks(a.id)).find((t) => normalizeTitle(t.trackTitle) === wanted);
    if (hit) return hit;
  }
  return null;
}

/** Uploads an audio clip for analysis. Returns tempo/energy/etc. The response has no key. */
export async function analyzeAudio(audio: ArrayBuffer, filename: string): Promise<RbFeatures | null> {
  const form = new FormData();
  form.append("audioFile", new Blob([audio], { type: "audio/mpeg" }), filename);
  const res = await fetchJson<RbFeatures>("ReccoBeats", `${BASE}/analysis/audio-features`, { method: "POST", body: form }, 30000);
  return typeof res.tempo === "number" && res.tempo > 0 ? res : null;
}
