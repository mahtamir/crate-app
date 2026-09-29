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

// Words of 5+ letters may differ by one typo ("forver" vs "forever"); shorter words must match
// exactly, since one letter there changes the word ("love" vs "live").
function wordsMatch(q: string, t: string): boolean {
  if (q === t) return true;
  if (Math.min(q.length, t.length) < 5 || Math.abs(q.length - t.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < q.length && j < t.length) {
    if (q[i] === t[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (q.length > t.length) i++;
    else if (t.length > q.length) j++;
    else { i++; j++; }
  }
  return edits + (q.length - i) + (t.length - j) <= 1;
}

/**
 * Does a free-text search query ("d.dan post kyiv", "Post Kyiv - D.Dan") refer to this exact track?
 * Strict on purpose, because Deezer's search returns unrelated tracks rather than nothing:
 *  - the full artist name must appear in the query
 *  - every remaining query word must belong to the title
 *  - at least one title word must be in the query (an artist name alone is not a track)
 * The only leniency is typos: one per long word (wordsMatch), plus one short title word (titleWordsMatch).
 */
export function queryMatchesTrack(query: string, artist: string, title: string): boolean {
  // A stored credit can list several artists ("Zisko, Chlär"); naming any one of them counts
  const credits = [artist, ...artist.split(/\s*,\s*/)];
  return credits.some((a) => queryMatchesArtistAndTitle(query, a, title));
}

function queryMatchesArtistAndTitle(query: string, artist: string, title: string): boolean {
  const qWords = words(normalize(query));
  const aWords = words(normalize(artist));
  if (aWords.length === 0) return false;
  const titleWords = words(normalize(title));

  // The artist's words must appear together, in order, somewhere in the query
  for (let start = 0; start + aWords.length <= qWords.length; start++) {
    if (!aWords.every((w, k) => wordsMatch(qWords[start + k], w))) continue;
    const rest = [...qWords.slice(0, start), ...qWords.slice(start + aWords.length)];
    if (rest.length > 0 && titleWordsMatch(rest, titleWords)) return true;
  }
  return false;
}

// Every query word must be a title word (typo rules as in wordsMatch). Additionally, ONE short word
// (3-4 letters) may have one wrong letter ("i met yoi" -> "I met you"), but only when another title
// word matched exactly - a lone short word like "live" must never become "Love".
function titleWordsMatch(rest: string[], titleWords: string[]): boolean {
  let exact = 0;
  let shortTypos = 0;
  for (const w of rest) {
    if (titleWords.includes(w)) exact++;
    else if (titleWords.some((t) => wordsMatch(w, t))) continue;
    else if (w.length >= 3 && titleWords.some((t) => oneLetterSwapped(w, t))) shortTypos++;
    else return false;
  }
  return shortTypos === 0 || (shortTypos === 1 && exact >= 1);
}

function oneLetterSwapped(a: string, b: string): boolean {
  if (a.length !== b.length || a.length > 4) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return diff === 1;
}

/** How many of a title's words the query doesn't contain - 0 for the plain title, more for a remix/edit of it. */
export function titleWordsMissingFromQuery(query: string, title: string): number {
  const qWords = words(normalize(query));
  return words(normalizeTitle(title)).filter((t) => !qWords.some((q) => wordsMatch(q, t))).length;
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
