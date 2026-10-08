// MusicBrainz: a free, open music database, maintained by people rather than by distributors.
//
// It exists here for one reason: Deezer leaves the genre blank on about a third of the library, and
// a track Crate knows nothing about is a track the genre guard cannot refuse. That is how Drowning
// Pool - a nu-metal band, no genre on Deezer - reached #3 on a dark wave search and got flagged.
// MusicBrainz has them as "rock, metal, hard rock, nu metal", and has I Hate Models as "techno", so
// it fills the gap without flattening everything into one bucket.
//
// Tags are per ARTIST, not per track, which is coarser than Deezer's per-album genre. That is the
// trade: less precise, but present where the precise one is missing.
//
// No API key and no account. Their one hard rule is a descriptive User-Agent and at most one
// request a second, so every caller must pace itself - see scripts/tags.ts.
import { normalize } from "./normalize";

const BASE = "https://musicbrainz.org/ws/2";
const UA = "Crate/1.0 (private DJ beta; https://github.com/mahtaaaaa/Crate)";

export interface ArtistTags {
  /** The name as MusicBrainz spells it, for the log. */
  name: string;
  tags: string[];
}

/**
 * Tags for one artist, or null when MusicBrainz has nothing useful.
 *
 * Only an EXACT name match counts. MusicBrainz's search is fuzzy and happily returns a different
 * artist with a high score - taking that would file the wrong genre against the wrong person, which
 * is worse than having no genre at all. Same discipline as the Deezer lookups: no overlap, no guess.
 */
export async function artistTags(name: string): Promise<ArtistTags | null> {
  const key = normalize(name);
  if (!key) return null;

  const url = `${BASE}/artist?query=${encodeURIComponent(`artist:"${name}"`)}&fmt=json&limit=5`;
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (res.status === 503) throw new Error("MusicBrainz is rate-limiting - slow down");
  if (!res.ok) throw new Error(`MusicBrainz ${res.status}`);

  const body = (await res.json()) as { artists?: { name: string; tags?: { name: string }[] }[] };
  const exact = (body.artists ?? []).filter((a) => normalize(a.name) === key);
  if (exact.length === 0) return null;
  // More than one artist can share a name exactly. Take the one that actually carries tags; with
  // none tagged there is nothing to learn and nothing to store.
  const best = exact.find((a) => (a.tags ?? []).length > 0) ?? exact[0];
  const tags = (best.tags ?? []).map((t) => t.name.toLowerCase()).filter(Boolean);
  return { name: best.name, tags };
}
