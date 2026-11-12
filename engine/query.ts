// What a search query is allowed to be. Pure functions, no database and no network, so they can be
// tested on their own.

/** Longest search text the server will use. A real "artist - title (mix)" is well under 100. */
export const MAX_QUERY_CHARS = 200;

/**
 * How many leading words are tried as "the artist's name" when a search has no separator.
 * Each guess is one ReccoBeats lookup, made one after another, so a query of N words used to cost
 * N-1 lookups: a 500-word query was 499 calls in a single request. No artist name is nine words long.
 */
export const MAX_ARTIST_GUESS_WORDS = 8;

/** The search text as the server will use it: trimmed, and never longer than MAX_QUERY_CHARS. */
export function cleanQuery(raw: string): string {
  return raw.trim().slice(0, MAX_QUERY_CHARS).trim();
}

/**
 * The pieces of a query tried as an artist name, in order: either side of " - ", then each run of
 * leading words. For a query of up to nine words this is exactly what the code produced before.
 */
export function artistGuessSplits(query: string): string[] {
  const splits: string[] = [];
  const dashParts = query.split(/\s+[-–—]\s+/);
  if (dashParts.length === 2) splits.push(dashParts[0], dashParts[1]);
  const words = query.trim().split(/\s+/);
  const longest = Math.min(words.length - 1, MAX_ARTIST_GUESS_WORDS);
  for (let i = 1; i <= longest; i++) splits.push(words.slice(0, i).join(" "));
  return splits;
}
