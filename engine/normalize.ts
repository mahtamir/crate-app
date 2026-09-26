// Text normalization used for every artist/title comparison.
// "Rødhåd" -> "rodhad", "D.Dan" -> "d dan", "Post Kyiv (Original Mix)" -> "post kyiv".

const SPECIAL_LETTERS: Record<string, string> = {
  "ø": "o", "æ": "ae", "œ": "oe", "ß": "ss", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i",
};

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[øæœßłđðþı]/g, (ch) => SPECIAL_LETTERS[ch] ?? ch)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Strips version labels that describe the same recording ("Original Mix", "Extended Mix").
// Remix / edit / VIP labels are kept: those are different recordings with different BPM/key.
export function normalizeTitle(title: string): string {
  return normalize(title.replace(/[\(\[]\s*(original|extended|club)(\s+mix)?\s*[\)\]]/gi, ""));
}

function words(text: string): string[] {
  return text.split(" ").filter(Boolean);
}

/**
 * Does a free-text search query ("d.dan post kyiv", "Post Kyiv - D.Dan") refer to this exact track?
 * Strict on purpose, because Deezer's search returns unrelated tracks rather than nothing:
 *  - the full artist name must appear in the query
 *  - every remaining query word must belong to the title
 *  - at least one title word must be in the query (an artist name alone is not a track)
 */
export function queryMatchesTrack(query: string, artist: string, title: string): boolean {
  // A stored credit can list several artists ("Zisko, Chlär"); naming any one of them counts
  const credits = [artist, ...artist.split(/\s*,\s*/)];
  return credits.some((a) => queryMatchesArtistAndTitle(query, a, title));
}

function queryMatchesArtistAndTitle(query: string, artist: string, title: string): boolean {
  const q = normalize(query);
  const a = normalize(artist);
  if (!a) return false;
  // Match the artist on word boundaries, not inside another word
  const padded = ` ${q} `;
  if (!padded.includes(` ${a} `)) return false;

  const rest = words(padded.replace(` ${a} `, " ").trim());
  if (rest.length === 0) return false;

  const titleWords = new Set(words(normalize(title)));
  return rest.every((w) => titleWords.has(w));
}

/** True when a query is essentially just a track's title, with no artist name in it at all. */
export function queryIsJustTitle(query: string, title: string): boolean {
  return normalize(query) === normalizeTitle(title);
}

export function sameArtist(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}

/** True if any artist credited on one side (comma-separated lists allowed) is credited on the other. */
export function artistsOverlap(a: string | string[], b: string | string[]): boolean {
  const split = (x: string | string[]) => (Array.isArray(x) ? x : x.split(/\s*,\s*/)).map(normalize).filter(Boolean);
  const bs = new Set(split(b));
  return split(a).some((name) => bs.has(name));
}
