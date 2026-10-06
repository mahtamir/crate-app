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

// Edit distance counting a swap of two neighbouring letters as one edit ("hopkisn" vs "hopkins").
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// How many edits a word may be off by: none for short words (one letter changes the word - "live" vs
// "love"), one for medium, two for long ones, where a missing letter or two is still obviously the word.
function allowedEdits(len: number): number {
  return len < 5 ? 0 : len < 7 ? 1 : 2;
}

/**
 * The gentler second look, used ONLY when queryMatchesTrack found nothing. It accepts a query that is
 * clearly this track but spelled badly or ordered differently - "jon hopkns open ey signl",
 * "open eye signal hopkins" - which the strict check rejects even when Deezer found the right track.
 *
 * It stays safe by demanding all of these at once:
 *  - every word in the query is explained by an artist or title word (a stray word means a different search)
 *  - at least one artist word is in the query (a bare title is never confirmed - that goes to the pick-list)
 *  - at least one title word is in the query (an artist name alone is not a track)
 * Word order doesn't matter, and the artist's full name isn't required.
 */
export function queryFuzzyMatchesTrack(query: string, artist: string, title: string): boolean {
  const qWords = words(normalize(query));
  if (qWords.length < 2) return false;
  const credits = [artist, ...artist.split(/\s*,\s*/)];
  return credits.some((a) => fuzzyArtistAndTitle(qWords, words(normalize(a)), words(normalizeTitle(title))));
}

function fuzzyArtistAndTitle(qWords: string[], aWords: string[], titleWords: string[]): boolean {
  if (aWords.length === 0 || titleWords.length === 0) return false;
  const closeTo = (q: string, t: string) => q === t || editDistance(q, t) <= allowedEdits(Math.min(q.length, t.length));

  // Each query word is explained by one title word, else one artist word (a word can't be used twice)
  const usedTitle = new Set<number>();
  const usedArtist = new Set<number>();
  let exact = 0;
  const shortFixes: string[] = [];
  for (const q of qWords) {
    const tExact = titleWords.findIndex((t, i) => !usedTitle.has(i) && t === q);
    const aExact = aWords.findIndex((t, i) => !usedArtist.has(i) && t === q);
    if (tExact >= 0) { usedTitle.add(tExact); exact++; continue; }
    if (aExact >= 0) { usedArtist.add(aExact); exact++; continue; }
    const tClose = titleWords.findIndex((t, i) => !usedTitle.has(i) && closeTo(q, t));
    if (tClose >= 0) { usedTitle.add(tClose); continue; }
    const aClose = aWords.findIndex((t, i) => !usedArtist.has(i) && closeTo(q, t));
    if (aClose >= 0) { usedArtist.add(aClose); continue; }
    // One short word may be a letter off ("ey" for "eye"), as long as the rest is solid
    const shortHit = [...titleWords, ...aWords].find((t) => t.length >= 3 && t.length <= 5 && q.length >= 2 && editDistance(q, t) === 1);
    if (shortHit) { shortFixes.push(q); continue; }
    return false;
  }
  if (shortFixes.length > 1 || (shortFixes.length === 1 && exact < 2)) return false;
  // An artist word AND a title word must both be in the query: an artist alone is not a track, and a
  // title alone is not confirmed (it goes to the pick-list). Extra title words are fine, as in the strict check.
  return usedArtist.size > 0 && usedTitle.size > 0;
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

/**
 * True when a hand-typed artist name is close enough to a real one to be the same artist. For the
 * nightly seed list, where names are written from memory: "kayir" is Kayiri, but "amml" is NOT Amy
 * Winehouse - and Deezer's search happily returns her as its best guess for it. Taking a best guess
 * unchecked seeded an entirely wrong scene off one typo, so a loose match has to clear this first.
 */
export function nameIsExtensionOf(typed: string, real: string): boolean {
  const a = normalize(typed).replace(/\s+/g, "");
  const b = normalize(real).replace(/\s+/g, "");
  return a.length >= 4 && b.length >= 4 && (b.startsWith(a) || a.startsWith(b));
}

export function nameLooksLike(typed: string, real: string): boolean {
  const a = normalize(typed).replace(/\s+/g, "");
  const b = normalize(real).replace(/\s+/g, "");
  if (!a || !b) return false;
  if (a === b) return true;
  // One name inside the other, as long as the shorter is substantial - catches "kayir"/"kayiri" and
  // a dropped "dj"/"live" suffix, while "amml" inside nothing keeps Amy Winehouse out.
  if (a.length >= 4 && (b.startsWith(a) || a.startsWith(b))) return true;
  return editDistance(a, b) <= allowedEdits(Math.max(a.length, b.length));
}

/**
 * Strips the markers that mean "the same recording, presented differently" - a live take, a remaster,
 * a radio edit. A REMIX is deliberately not in this list: a remix is a different record a DJ may well
 * want. Used to keep alternate versions of the searched track out of its own match list, where a
 * 68 BPM ballad was being matched with its own 135 BPM live version.
 */
const SAME_RECORDING_SUFFIX =
  /\s*[-–(\[]\s*(?:(?:19|20)\d\d\s+)?(?:live(?:\s+(?:version|at|from|in)\b.*)?|remaster(?:ed)?(?:\s+(?:19|20)\d\d)?|radio\s+edit|single\s+edit|single\s+version|mono(?:\s+version)?|stereo(?:\s+version)?|re-?recorded(?:\s+version)?)\s*[)\]]?\s*$/i;

export function baseRecording(title: string): string {
  let out = title;
  // Twice, so "Song - Remastered 2011 - Live" collapses as well.
  for (let i = 0; i < 2; i++) out = out.replace(SAME_RECORDING_SUFFIX, "");
  return normalizeTitle(out);
}

/** True when two titles are the same recording, one of them merely a live take, remaster or edit. */
export function sameRecording(a: string, b: string): boolean {
  return baseRecording(a) === baseRecording(b);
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
