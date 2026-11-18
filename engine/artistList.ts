// ONE list of an artist's songs, used by BOTH the search screen's "N tracks by <artist>" list and the artist profile, so they cannot disagree.
// CRATE_ARTIST_CATALOGUE=1 only (default off: then neither screen changes at all).
//
//   the list = everything Deezer lists for the artist (the newest releases first; "older releases" are fetched a page at a time)
//            + any song Crate holds by that artist that Deezer's list does not show.
//   A song is "in Crate" when Crate has already analysed it (it then has tempo/key and works for matching); the rest are "not analysed yet" -
//   they can still be played (Deezer's own clip) and tapped to be analysed, the same as a row in the search list always could.
//
// Deezer is asked ONCE per artist per page and the answer is kept for CATALOGUE_TTL_MS, because the play links inside it stop working after
// about a day. Nothing is kept if the answer is empty or incomplete (a quota refusal halfway must never be remembered as the whole list).
import * as deezer from "./deezer";
import { normalizeTitle } from "./normalize";
import type { AnalyzedTrack } from "./types";

/** How long Deezer's list for one artist is kept. Its play links last about a day, so half that. */
export const CATALOGUE_TTL_MS = 12 * 60 * 60 * 1000;
/** How many albums one page covers (the same ten the search list always used). */
export const ALBUMS_PER_PAGE = 10;
const CACHE_MAX_ENTRIES = 300;

export interface CatalogueRow {
  deezerId: number;
  title: string;
  /** Everyone credited, the artist whose list this is first. */
  artists: string[];
  /** The track's main artist - the name a search for it has to use. */
  queryArtist: string;
  album: string | null;
  year: string | null;
  released: string | null;
  cover: string | null;
  /** Deezer's 30-second clip; its link expires, so it is checked again when served. */
  preview: string | null;
}

export function toRows(items: deezer.CatalogTrack[]): CatalogueRow[] {
  return items.map((c) => ({
    deezerId: c.track.id,
    title: c.track.title,
    artists: c.artists,
    queryArtist: c.track.artist.name,
    album: c.album || null,
    year: c.year,
    released: c.released,
    cover: c.cover,
    preview: c.track.preview || null,
  }));
}

/** A small keep-for-a-while store. The clock is passed in so a test can move time. */
export class TtlCache<V> {
  private store = new Map<string, { value: V; at: number }>();
  constructor(private ttlMs: number, private max: number, private now: () => number = Date.now) {}
  get(key: string): V | undefined {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (this.now() - e.at >= this.ttlMs) { this.store.delete(key); return undefined; }
    return e.value;
  }
  set(key: string, value: V): void {
    this.store.delete(key);
    this.store.set(key, { value, at: this.now() });
    while (this.store.size > this.max) this.store.delete(this.store.keys().next().value as string);   // oldest first
  }
  clear(): void { this.store.clear(); }
  get size(): number { return this.store.size; }
}

export interface MatchResult {
  /** Deezer's songs Crate does not hold yet - these are the "not analysed yet" rows. */
  notYet: CatalogueRow[];
  /** Library tracks Deezer's list led to that were not already on the artist's list (credited under another spelling) - they join it. */
  added: AnalyzedTrack[];
  /** Library tracks by this artist that Deezer's list does not show at all - they stay on the list. */
  extras: AnalyzedTrack[];
}

/**
 * Sorts Deezer's rows against what Crate holds. A row counts as "in Crate" when a library track has its Deezer id, or the same title
 * (Deezer files a single and its album version under different ids; the list already merges same titles, so this keeps that promise),
 * or - when `lookup` finds it by Deezer id under any credit - that track. Pure: the library comes in as arguments.
 */
export function matchLibrary(rows: CatalogueRow[], library: AnalyzedTrack[], lookup: (deezerId: number) => AnalyzedTrack | null): MatchResult {
  const byId = new Map<number, AnalyzedTrack>();
  const byTitle = new Map<string, AnalyzedTrack>();
  for (const t of library) {
    if (t.deezerId !== null && t.deezerId !== undefined) byId.set(t.deezerId, t);
    const k = normalizeTitle(t.title);
    if (k && !byTitle.has(k)) byTitle.set(k, t);
  }
  const matched = new Set<AnalyzedTrack>();
  const added = new Map<number, AnalyzedTrack>();
  const notYet: CatalogueRow[] = [];
  for (const r of rows) {
    const hit = byId.get(r.deezerId) ?? byTitle.get(normalizeTitle(r.title));
    if (hit) { matched.add(hit); continue; }
    const other = lookup(r.deezerId);
    if (other && other.previewUrl) { matched.add(other); added.set(other.id, other); continue; }
    notYet.push(r);
  }
  return { notYet, added: [...added.values()], extras: library.filter((t) => !matched.has(t)) };
}

export class CatalogueBusy extends Error {
  constructor() { super("Deezer is refusing calls right now (quota cooldown)"); }
}

export interface CataloguePage { rows: CatalogueRow[]; hasMore: boolean; fromCache: boolean }
type PageFetcher = typeof deezer.getArtistCatalogPage;

const cache = new TtlCache<{ rows: CatalogueRow[]; hasMore: boolean }>(CATALOGUE_TTL_MS, CACHE_MAX_ENTRIES);
const pending = new Map<string, Promise<CataloguePage>>();

/** Forgets everything kept (a test, or a restart-free reset). */
export function clearCatalogueCache(): void { pending.clear(); cache.clear(); }

/**
 * Deezer's list for one artist, one page of albums. From the kept copy when there is a fresh one (no Deezer calls); otherwise asked for once,
 * even if several people open the same artist at the same moment. Throws CatalogueBusy while Deezer is refusing calls for quota reasons.
 * Kept only when the answer is complete and not empty.
 */
export async function catalogueFor(
  artistId: number, name: string, offset = 0,
  fetcher: PageFetcher = deezer.getArtistCatalogPage,
  cacheOverride: TtlCache<{ rows: CatalogueRow[]; hasMore: boolean }> = cache,
  isBusy: () => boolean = deezer.isQuotaExhausted,
): Promise<CataloguePage> {
  const key = `${artistId}:${offset}`;
  const hit = cacheOverride.get(key);
  if (hit) return { ...hit, fromCache: true };
  const inflight = pending.get(key);
  if (inflight) return inflight;
  if (isBusy()) throw new CatalogueBusy();

  const p = (async (): Promise<CataloguePage> => {
    const t0 = Date.now();
    const page = await fetcher(artistId, name, 40, ALBUMS_PER_PAGE, offset);
    // A quota refusal can land halfway through and the list function swallows it, so check the cooldown after, too.
    if (isBusy()) throw new CatalogueBusy();
    const value = { rows: toRows(page.tracks), hasMore: page.hasMore };
    const keep = page.complete && value.rows.length > 0;
    if (keep) cacheOverride.set(key, value);
    console.log(`[CATALOGUE] artist ${artistId} page ${offset / ALBUMS_PER_PAGE}: ${value.rows.length} songs, asked Deezer, ${Date.now() - t0} ms, ${keep ? "kept" : page.complete ? "not kept (empty)" : "not kept (incomplete)"}`);
    return { ...value, fromCache: false };
  })().finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}

/** Rows whose Deezer id or (normalised) title already appeared in `earlier`. Older pages re-list popular songs and singles that sit on albums too. */
export function withoutSeen(rows: CatalogueRow[], earlier: CatalogueRow[]): CatalogueRow[] {
  const ids = new Set(earlier.map((r) => r.deezerId));
  const titles = new Set(earlier.map((r) => normalizeTitle(r.title)));
  return rows.filter((r) => !ids.has(r.deezerId) && !titles.has(normalizeTitle(r.title)));
}

/** One page of the list with anything an earlier page already showed taken out (the earlier pages are normally kept, so this is free). */
export async function pageWithoutRepeats(artistId: number, name: string, offset: number): Promise<CataloguePage> {
  const page = await catalogueFor(artistId, name, offset);
  if (offset === 0) return page;
  const earlier: CatalogueRow[] = [];
  for (let o = 0; o < offset; o += ALBUMS_PER_PAGE) earlier.push(...(await catalogueFor(artistId, name, o)).rows);
  return { ...page, rows: withoutSeen(page.rows, earlier) };
}

/** True when the shared list is switched on. Only exactly "1" counts. */
export const catalogueOn = (): boolean => process.env.CRATE_ARTIST_CATALOGUE === "1";
