// Label styles (Techno, Deep House, Drum n Bass...) from Discogs' monthly data dump, matched to the labels in Crate's library.
//
// WHY THE DUMP AND NOT THE API: Discogs publishes its whole database every month as free downloads under the CC0 "No Rights Reserved"
// licence (stated on https://data.discogs.com/ itself). The API has separate terms that, as summarised by others, limit how long its content
// may be stored and require attribution; the page holding those terms could not be read when this was built. The dump needs no account,
// no token, has no rate limit and covers a label's WHOLE catalogue instead of a sample of ten releases.
//
// HOW: scripts/ (made off the server, see handoff) reads the dump once and writes one JSON line per Discogs label with 3+ releases:
//   { id, name, n (releases), years [from, to], styles [[name, count]...], genres [[name, count]...], artists [[name, count]...] }
// This module matches Crate's labels to those lines and decides what, if anything, to say. Same rule as labelinfo.ts: a wrong confident
// fact is worse than none, so the default answer is "nothing to show".
//
// THE TRAP this guards against (seen on the real API in November 2026): "Hospital Records" is a London drum and bass label, and Discogs also
// holds an unrelated 1980 American rock label with the same name. Names alone cannot tell them apart, so a match must have ARTISTS in common:
// at least one artist Crate holds on the label must appear on the Discogs label's releases. A bigger namesake with nobody in common loses.
import fs from "fs";
import readline from "readline";
import zlib from "zlib";
import { normalize } from "./normalize";
import { stripKey } from "./labelinfo";

export interface DiscogsLabelAgg {
  id: number; name: string;
  /** Releases on the label in the dump. */
  n: number;
  years: [number | null, number | null];
  styles: [string, number][];
  genres: [string, number][];
  /** The label's most frequent main artists (not the full roster). */
  artists: [string, number][];
}
export interface OurLabel {
  /** As stored in the library (the commonest spelling). */
  label: string;
  tracks: number;
  /** Every artist name credited on the label's playable tracks here. */
  artists: string[];
}
/** The nearest Discogs labels when nothing matched, so a human can see WHY: their name, size and most frequent artists. */
export interface ClosestLabel { id: number; name: string; releases: number; topArtists: string[] }
export type StyleDecision =
  | { status: "found"; discogsId: number; discogsName: string; releases: number; overlap: number;
      /** The artists Crate and Discogs have in common (as Discogs spells them) with how many of the label's releases each is on: the evidence for the match. */
      shared: [string, number][]; sharedReleases: number;
      /** 'strong': two or more shared artists, or one artist on 3+ of the label's releases. 'weak': a single artist on only 1-2 releases (could be a coincidence of names). */
      confidence: "strong" | "weak";
      styles: [string, number][]; genres: [string, number][]; years: [number | null, number | null]; note: string | null }
  | { status: "none" | "ambiguous"; note: string; closest?: ClosestLabel[] };

/** Fewest releases a Discogs label needs to be considered (a label with one or two releases says nothing about a style). */
export const MIN_RELEASES = 3;
/** A style is shown only when it is on at least this share of the label's releases (and at least MIN_STYLE_COUNT of them). */
export const MIN_STYLE_SHARE = 0.10;
export const MIN_STYLE_COUNT = 3;
export const MAX_STYLES = 3;
/** A label with this many artists in Crate must share at least two of them with the Discogs label, not just one. */
export const STRICT_FROM_ARTISTS = 6;
/** One shared artist counts as strong evidence only when they are on at least this many of the label's releases. */
export const STRONG_SHARED_RELEASES = 3;

/** Discogs tells same-named labels and artists apart with a trailing number: "Antidote (4)". It is not part of the name. */
const stripNumber = (s: string) => s.replace(/\s*\(\d+\)\s*$/, "");
/** A Discogs label name compared the way Crate compares its own (case and spacing ignored, punctuation kept, trailing "Records" etc. ignored). */
export const discogsLabelKey = (name: string) => ampersandKey(stripKey(stripNumber(name)));
/** "R & S Records" and "R&S Records" are the same name: spaces around an ampersand are not part of it. Used on both sides of every comparison. */
const ampersandKey = (key: string) => key.replace(/\s*&\s*/g, "&");
export const ourLabelKey = (name: string) => ampersandKey(stripKey(name));
export const artistKey = (name: string) => normalize(stripNumber(name));

/**
 * What to say about one label of ours, given every Discogs label with the same name. Steps: keep Discogs labels whose name matches and that
 * have enough releases; keep those sharing at least one artist with ours (two for a big roster); if two share artists about equally the
 * answer is "ambiguous"; otherwise the one with the most shared artists wins. Styles under the share/count floor are left out.
 */
export function decideStyle(ours: OurLabel, candidates: DiscogsLabelAgg[]): StyleDecision {
  const key = ourLabelKey(ours.label);
  const mine = new Set(ours.artists.map(artistKey).filter(Boolean));
  const named = candidates.filter((c) => discogsLabelKey(c.name) === key && c.n >= MIN_RELEASES);
  if (named.length === 0) return { status: "none", note: "no Discogs label with that name and 3+ releases" };
  const scored = named.map((c) => {
    const shared = c.artists.filter(([a]) => mine.has(artistKey(a))).sort((a, b) => b[1] - a[1]);
    return { c, shared, overlap: new Set(shared.map(([a]) => artistKey(a))).size };
  }).filter((x) => x.overlap >= 1).sort((a, b) => b.overlap - a.overlap || b.c.n - a.c.n);
  const closest = (): ClosestLabel[] => [...named].sort((a, b) => b.n - a.n).slice(0, 3).map((c) => ({ id: c.id, name: c.name, releases: c.n, topArtists: c.artists.slice(0, 4).map(([a]) => a) }));
  if (scored.length === 0) return { status: "none", note: `${named.length} Discogs label(s) share the name but none of Crate's artists appear on them`, closest: closest() };
  const best = scored[0];
  if (mine.size >= STRICT_FROM_ARTISTS && best.overlap < 2) return { status: "none", note: `Crate holds ${mine.size} artists on this label but only 1 appears on the Discogs one`, closest: closest() };

  // Discogs often holds the SAME label more than once ("Critical Recordings" and "Critical Music", "Warp Records" and "Warp Records (2)"):
  // entries that share artists with Crate AND play the same kind of music are one label, so they are added together. Entries that share artists
  // but play different music are a real conflict (ambiguous). An entry with a much weaker claim (3x fewer shared artists) is just dropped.
  const merged: typeof scored = [best];
  for (const other of scored.slice(1)) {
    if (styleSimilarity(best.c.styles, other.c.styles) >= SAME_LABEL_SIMILARITY) merged.push(other);
    else if (other.overlap * WEAK_CLAIM_FACTOR <= best.overlap) continue;
    else return { status: "ambiguous", note: `${scored.length} Discogs labels share the name and share artists with Crate but play different music (${scored.slice(0, 3).map((x) => `id ${x.c.id}: ${x.overlap} shared, ${x.c.styles[0]?.[0] ?? "no style"}`).join("; ")})` };
  }
  const sum = (pick: (c: DiscogsLabelAgg) => [string, number][]): [string, number][] => {
    const t = new Map<string, number>();
    for (const { c } of merged) for (const [k, v] of pick(c)) t.set(k, (t.get(k) ?? 0) + v);
    return [...t.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const releases = merged.reduce((s, x) => s + x.c.n, 0);
  const floor = Math.max(MIN_STYLE_COUNT, Math.ceil(releases * MIN_STYLE_SHARE));
  const styles = sum((c) => c.styles).filter(([, count]) => count >= floor).slice(0, MAX_STYLES);
  const genres = sum((c) => c.genres).filter(([, count]) => count >= floor).slice(0, 2);
  const yFrom = merged.map((x) => x.c.years[0]).filter((y): y is number => y !== null), yTo = merged.map((x) => x.c.years[1]).filter((y): y is number => y !== null);
  return {
    status: "found", discogsId: best.c.id, discogsName: best.c.name, releases, overlap: best.overlap, shared: best.shared.slice(0, 3), sharedReleases: best.shared.reduce((t, [, c]) => t + c, 0),
    confidence: best.overlap >= 2 || best.shared.reduce((t, [, c]) => t + c, 0) >= STRONG_SHARED_RELEASES ? "strong" : "weak", styles, genres,
    years: [yFrom.length ? Math.min(...yFrom) : null, yTo.length ? Math.max(...yTo) : null],
    note: merged.length > 1 ? `${merged.length} Discogs entries for the same label added together: ids ${merged.map((x) => x.c.id).join(", ")}` : null,
  };
}

/** Two entries are the same label when their style mixes point the same way (cosine of the style counts, 0 to 1). No styles on either side = unknown = 0. */
export const SAME_LABEL_SIMILARITY = 0.6;
export const WEAK_CLAIM_FACTOR = 3;
export function styleSimilarity(a: [string, number][], b: [string, number][]): number {
  const mb = new Map(b);
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of a) { na += v * v; dot += v * (mb.get(k) ?? 0); }
  for (const [, v] of b) nb += v * v;
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

export interface MatchSummary { lines: number; badLines: number; kept: number }

/**
 * Reads the aggregate file line by line (it is large) and keeps only Discogs labels whose name matches one of ours, so memory stays small.
 * Returns one decision per label of ours.
 */
export async function matchFile(file: string, ours: OurLabel[]): Promise<{ decisions: Map<string, StyleDecision>; summary: MatchSummary }> {
  const byKey = new Map<string, OurLabel[]>();
  for (const o of ours) { const k = ourLabelKey(o.label); if (k) (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(o); }
  const kept = new Map<string, DiscogsLabelAgg[]>();
  const summary: MatchSummary = { lines: 0, badLines: 0, kept: 0 };
  // A .gz file is read straight from its compressed form (a stream, never unpacked to disk), so the server only ever holds the small file.
  const raw = fs.createReadStream(file);
  const input = file.endsWith(".gz") ? raw.pipe(zlib.createGunzip()) : raw;
  input.setEncoding("utf8");
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    summary.lines++;
    let d: DiscogsLabelAgg;
    try { d = JSON.parse(line); } catch { summary.badLines++; continue; }
    if (typeof d?.id !== "number" || typeof d?.name !== "string" || typeof d?.n !== "number" || !Array.isArray(d.styles)) { summary.badLines++; continue; }
    const k = discogsLabelKey(d.name);
    if (!byKey.has(k)) continue;
    (kept.get(k) ?? kept.set(k, []).get(k)!).push(d); summary.kept++;
  }
  const decisions = new Map<string, StyleDecision>();
  for (const [k, list] of byKey) for (const o of list) decisions.set(o.label, decideStyle(o, kept.get(k) ?? []));
  return { decisions, summary };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// COUNTRY. Discogs has no "home country" field for a label. What it records is the country printed on each RELEASE, so a label's country is
// worked out as the commonest release country. Tested against 16 labels with a known home (Hospital, RAM, Kompakt, Out of Line, Armada, Rush
// Hour...): matched on all 16, including ones where the commonest country is only a plurality (Mute 27%, XL 47%). Across the whole Discogs
// file about 85% of labels have a clear country; the rest are shown without one rather than guessed.

/** One line of label_countries.jsonl (made by scripts/discogs_aggregate_countries.py): how many releases name which country. */
export interface CountryCounts { id: number; n: number; withCountry: number; countries: [string, number][] }
/** Fewest releases that must name a country before one is shown. */
export const COUNTRY_MIN_RELEASES = 3;
/** Answers that are a region, not a country. A label whose commonest "country" is one of these gets none shown. */
const VAGUE_COUNTRIES = new Set(["Europe", "UK & Europe", "Worldwide", "Unknown", "US & Canada", "Scandinavia", "Benelux", "UK, Europe & US", "UK & Ireland", "Australia & New Zealand", "Asia", "Latin America", "Africa", "Middle East"]);
const COUNTRY_DISPLAY: Record<string, string> = { UK: "United Kingdom", US: "United States" };

/** The country to show, or null. A real country that leads: at least half of the releases that name one, or at least twice the runner-up. */
export function pickCountry(c: CountryCounts | null | undefined): string | null {
  if (!c || c.withCountry < COUNTRY_MIN_RELEASES || c.countries.length === 0) return null;
  const [name, k] = c.countries[0];
  if (VAGUE_COUNTRIES.has(name)) return null;
  const second = c.countries[1]?.[1] ?? 0;
  if (!(k / c.withCountry >= 0.5 || k >= 2 * second)) return null;
  return COUNTRY_DISPLAY[name] ?? name;
}

/** Reads the country file (plain or .gz) line by line, keeping only the Discogs label ids asked for. */
export async function loadCountries(file: string, wanted: Set<number>): Promise<Map<number, CountryCounts>> {
  const raw = fs.createReadStream(file);
  const input = file.endsWith(".gz") ? raw.pipe(zlib.createGunzip()) : raw;
  input.setEncoding("utf8");
  const out = new Map<number, CountryCounts>();
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let d: CountryCounts;
    try { d = JSON.parse(line); } catch { continue; }
    if (typeof d?.id === "number" && wanted.has(d.id) && Array.isArray(d.countries) && typeof d.withCountry === "number") out.set(d.id, d);
  }
  return out;
}
