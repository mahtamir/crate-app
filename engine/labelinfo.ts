// Label facts (where it is, since when, what style) from MusicBrainz, an open music database. Asked about once per label, saved in the
// label_info table, shown on the label page only when the match passes every check below. A wrong confident fact is worse than none,
// so the default answer is "nothing to show".
//
// What probing the real service in November 2026 showed, and what each rule below is for:
//  - "Warp Records" returned a company entry with no country, year or area; the real label is called just "Warp".  -> also ask with a
//    trailing "Records"/"Music"/... removed, and ignore entries that have nothing to show.
//  - "!K7 Records" returned an unrelated Italian label called "K7 Records".  -> names are compared with their punctuation kept.
//  - "Columbia" and "RAM Records" each have several entries with the same name in different countries; "Mute" has a bootleg.
//    -> more than one real candidate means ambiguous: show nothing. Bootleg and "do not use" entries are dropped first.
//  - A label cannot have started after music it released: MusicBrainz's start year must not be later than the first year Crate holds a
//    release for that label (a year of slack), or the match is rejected as a conflict.
// No name or address of a person is ever sent: only the label name, and a generic app name as the User-Agent (optionally with a
// contact the owner chooses to set in CRATE_MB_CONTACT).
import type { LabelInfoRow } from "./db";

export interface MbLabel {
  id: string; name: string; score?: number; type?: string; country?: string; disambiguation?: string;
  area?: { name?: string };
  "life-span"?: { begin?: string; end?: string; ended?: boolean | null };
  tags?: { name: string; count?: number }[];
}

export type Decision =
  | { status: "found"; mbid: string; mbName: string; place: string | null; since: number | null; tags: string[]; score: number | null; note: string | null }
  | { status: "none" | "ambiguous" | "conflict"; note: string };

/** The User-Agent MusicBrainz sees. Generic on purpose; a contact is added only when the owner sets CRATE_MB_CONTACT. */
export function userAgent(env: NodeJS.ProcessEnv = process.env): string {
  const contact = (env.CRATE_MB_CONTACT ?? "").trim();
  return contact ? `CrateApp/1.0 ( ${contact} )` : "CrateApp/1.0";
}

const SUFFIX = /\s+(records|recordings|recording|music|label|ltd|limited|gmbh|inc|llc|productions)$/i;
/** A name compared with case and spacing ignored but PUNCTUATION KEPT ("!K7" is not "K7"). */
// Curly and straight apostrophes are the same character here: MusicBrainz spells "Spinnin’ Records" with a curly one.
export const nameKey = (s: string) => s.toLowerCase().replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/\s+/g, " ").trim();
/** The same with one trailing "Records" / "Music" / ... removed ("Warp Records" -> "warp"). */
export const stripKey = (s: string) => nameKey(s).replace(SUFFIX, "");

/** What to search for: the name as stored, and the name without its trailing "Records"/"Music"/... when that differs. */
export function queryNames(label: string): string[] {
  const full = label.trim();
  const short = full.replace(SUFFIX, "").trim();
  return short && short.toLowerCase() !== full.toLowerCase() ? [full, short] : [full];
}
export const searchUrl = (name: string) => `https://musicbrainz.org/ws/2/label/?query=${encodeURIComponent(`label:"${name.replace(/["\\]/g, " ")}"`)}&fmt=json&limit=10`;

// Tags that say where a label is or what kind of entry it is, not what it sounds like.
const NOT_STYLE = new Set(["british", "britannique", "alliteration", "soundtrack label", "english", "european", "europe", "fixme", "needs work", "todo", "cleanup", "uk", "american", "us", "usa", "german", "japanese", "french", "italian", "dutch", "canadian", "australian", "swedish", "russian", "spanish", "belgian", "brazilian", "record company", "distributor", "discogs dump", "clean up", "record company logo", "label", "independent", "imprint", "bootleg", "do not use", "sublabel", "major label", "indie"]);

function regionName(code: string | undefined): string | null {
  if (!code) return null;
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? null; } catch { return null; }
}

/** The style tags to show: up to 3, commonest first, with country/nationality and housekeeping tags left out. */
export function styleTags(tags: MbLabel["tags"], place: string | null): string[] {
  const skip = new Set([...NOT_STYLE, ...(place ?? "").toLowerCase().split(/[,\s]+/).filter(Boolean)]);
  return (tags ?? [])
    .filter((t) => (t.count ?? 0) >= 1 && !skip.has(t.name.toLowerCase()))
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || a.name.localeCompare(b.name))
    .slice(0, 3).map((t) => t.name);
}

/** "Berlin", "United Kingdom", "Sheffield, United Kingdom" - or null when there is no place at all. */
export function placeText(l: MbLabel): string | null {
  const area = l.area?.name?.trim() || null;
  const country = regionName(l.country);
  if (area && country && area.toLowerCase() !== country.toLowerCase()) return `${area}, ${country}`;
  return area ?? country;
}

const BAD = /bootleg|counterfeit|do not use|fake|pretending/i;

/**
 * Decide what, if anything, a MusicBrainz answer says about OUR label. `ctx.firstYear` is the first release year Crate holds for it.
 * Steps: keep entries whose name equals ours (punctuation kept, "Records" etc. ignored at the end); drop bootlegs; drop empty entries
 * (no place and no year: nothing to show); if not exactly one remains, say so; then the start-year sanity check.
 */
export function decide(label: string, results: MbLabel[], ctx: { firstYear: number | null }): Decision {
  const want = stripKey(label);
  const named = results.filter((r) => stripKey(r.name) === want && (r.score ?? 100) >= 70);
  if (named.length === 0) return { status: "none", note: "no entry with that name" };
  const real = named.filter((r) => !(BAD.test(r.type ?? "") || BAD.test(r.disambiguation ?? "")));
  const usable = real.filter((r) => placeText(r) !== null || r["life-span"]?.begin);
  const distinct = [...new Map(usable.map((r) => [r.id, r])).values()];
  if (distinct.length === 0) return { status: "none", note: real.length === 0 ? "only bootleg entries" : "only empty entries (no place, no year)" };
  if (distinct.length > 1) return { status: "ambiguous", note: `${distinct.length} entries share the name: ${distinct.map((r) => `${r.country ?? r.area?.name ?? "?"} ${r["life-span"]?.begin?.slice(0, 4) ?? ""}`.trim()).join("; ")}` };
  const l = distinct[0];
  const begin = l["life-span"]?.begin;
  const since = begin && /^\d{4}/.test(begin) ? Number(begin.slice(0, 4)) : null;
  if (since !== null && ctx.firstYear !== null && since > ctx.firstYear + 1) {
    return { status: "conflict", note: `MusicBrainz says it started in ${since} but Crate holds a release from ${ctx.firstYear}` };
  }
  const place = placeText(l);
  return { status: "found", mbid: l.id, mbName: l.name, place, since, tags: styleTags(l.tags, place), score: l.score ?? null, note: l.disambiguation ?? null };
}

// ---------------------------------------------------------------------------------------------------------------------------
export interface Fetched { status: number; json: any }
export interface RunOptions {
  labels: { label: string; tracks: number; firstYear: number | null }[];
  fetchJson: (url: string, userAgent: string) => Promise<Fetched>;
  sleep: (ms: number) => Promise<void>;
  now?: () => number;
  put?: (row: LabelInfoRow) => void;
  ua?: string;
  /** At least this long between two requests. MusicBrainz asks for no more than one a second. */
  minGapMs?: number;
  /** Stop the whole run after this many labels in a row failed to be asked (the service is down or we are blocked). */
  maxConsecutiveErrors?: number;
  shouldStop?: () => boolean;
  log?: (s: string) => void;
}
export interface RunSummary { asked: number; found: number; none: number; ambiguous: number; conflict: number; error: number; requests: number; stoppedEarly: string | null }

export async function runLookups(o: RunOptions): Promise<RunSummary> {
  const now = o.now ?? Date.now;
  const gap = o.minGapMs ?? 1100;
  const ua = o.ua ?? userAgent();
  // The database is only opened when results are really being saved (a probe passes its own `put` and never touches it).
  const put = o.put ?? (await import("./db")).labelInfoPut;
  const log = o.log ?? (() => {});
  const S: RunSummary = { asked: 0, found: 0, none: 0, ambiguous: 0, conflict: 0, error: 0, requests: 0, stoppedEarly: null };
  let lastRequestAt = -Infinity, consecutiveErrors = 0;

  const request = async (url: string): Promise<Fetched | null> => {
    for (const wait of [0, 5000, 15000, 45000]) {
      if (wait) await o.sleep(wait);
      const since = now() - lastRequestAt;
      if (since < gap) await o.sleep(gap - since);
      lastRequestAt = now();
      S.requests++;
      try {
        const r = await o.fetchJson(url, ua);
        if (r.status === 200) return r;
        if (r.status !== 503 && r.status !== 429 && r.status < 500) return r;   // a real answer we cannot use (400, 404): do not retry
      } catch { /* network trouble: retry */ }
    }
    return null;
  };

  for (const item of o.labels) {
    if (o.shouldStop?.()) { S.stoppedEarly = "stopped on request"; break; }
    const results: MbLabel[] = [];
    let failed = false;
    for (const q of queryNames(item.label)) {
      const r = await request(searchUrl(q));
      if (!r || r.status !== 200 || !Array.isArray(r.json?.labels)) { failed = true; break; }
      results.push(...(r.json.labels as MbLabel[]));
    }
    S.asked++;
    if (failed) {
      S.error++; consecutiveErrors++;
      put({ label: item.label, status: "error", mbid: null, mbName: null, place: null, since: null, tags: [], score: null, note: "the lookup failed; will be retried later" });
      log(`  error   ${item.label}`);
      if (consecutiveErrors >= (o.maxConsecutiveErrors ?? 6)) { S.stoppedEarly = `${consecutiveErrors} failures in a row - stopping (the service may be down or limiting us)`; break; }
      continue;
    }
    consecutiveErrors = 0;
    const d = decide(item.label, results, { firstYear: item.firstYear });
    S[d.status]++;
    if (d.status === "found") {
      put({ label: item.label, status: "found", mbid: d.mbid, mbName: d.mbName, place: d.place, since: d.since, tags: d.tags, score: d.score, note: d.note });
      log(`  found   ${item.label}  ->  ${[d.place, d.since ? `since ${d.since}` : null, d.tags.join(", ")].filter(Boolean).join(" · ")}`);
    } else {
      put({ label: item.label, status: d.status, mbid: null, mbName: null, place: null, since: null, tags: [], score: null, note: d.note });
      log(`  ${d.status.padEnd(9)}${item.label}  (${d.note})`);
    }
  }
  return S;
}
