// The numbers behind the admin Growth and Outreach tabs: retention, activation, who is active, invites, a weekly table.
// ADMIN ONLY. Reads devices, usage_events and invite_codes; never changes them.
//
// It writes ONLY to two small tables of its own - internal_devices (devices to leave out of every number here: yours
// and test ones) and outreach (your notes on who you have contacted) - and only when you save something. Reading
// the numbers creates nothing. No phone numbers or emails are stored or read here.
//
// Definitions (all times UTC), written down so a number can always be checked against them:
//  - A person is a row in `devices`. Their join time is devices.created_at.
//  - "Active" means at least one SEARCH. Opening the app is not use, and a play without a search is not either.
//  - A "distinct search" collapses repeats: the server logs an event for every request, including "dig deeper" pages and
//    follow-up taps, so events from one device with the same query within 10 minutes count as one.
//  - Retention week k for a person = days 7k to 7k+6 counted from THEIR OWN join time. A person counts in a week's
//    denominator only once that week is over, so a half-finished week never drags a percent down.
//  - Search success = a distinct search followed, before the next distinct search and within 15 minutes, by a play, save,
//    like, copy or Spotify tap. It is an estimate: plays are not tied to a particular search in the log.
import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";
import { GUEST_MARK } from "./guest";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const DAY = 86_400_000, HOUR = 3_600_000, MINUTE = 60_000;
const RETENTION_WEEKS = 9;
const SAME_SEARCH_GAP = 10 * MINUTE;
const SUCCESS_WINDOW = 15 * MINUTE;
const SUCCESS_EVENTS = new Set(["play", "save", "like", "copy_link", "spotify_exit"]);

let handle: DatabaseSync | null = null;
function conn(): DatabaseSync {
  if (handle) return handle;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  handle = new DatabaseSync(DB_PATH);
  return handle;
}
const hasTable = (name: string) => !!conn().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

/** Creates the two notes tables. Called only when something is being saved, never when numbers are read. */
function ensureTables(): void {
  conn().exec(`
    CREATE TABLE IF NOT EXISTS internal_devices (
      device_id  TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outreach (
      device_id      TEXT PRIMARY KEY,
      stage          TEXT NOT NULL DEFAULT 'not contacted',
      last_contacted TEXT NOT NULL DEFAULT '',
      would_pay      TEXT NOT NULL DEFAULT '',
      note           TEXT NOT NULL DEFAULT '',
      quote          TEXT NOT NULL DEFAULT '',
      updated_at     TEXT NOT NULL
    );
  `);
}

// ---- test devices -------------------------------------------------------------------------------------------------
export function internalIds(): Set<string> {
  if (!hasTable("internal_devices")) return new Set();
  return new Set((conn().prepare("SELECT device_id FROM internal_devices").all() as { device_id: string }[]).map((r) => r.device_id));
}

export function setInternal(deviceId: string, on: boolean): { ok: boolean; error?: string } {
  if (typeof deviceId !== "string" || !deviceId) return { ok: false, error: "A device is required." };
  if (!conn().prepare("SELECT 1 FROM devices WHERE device_id = ?").get(deviceId)) return { ok: false, error: "Unknown device." };
  ensureTables();
  if (on) conn().prepare("INSERT OR IGNORE INTO internal_devices (device_id, created_at) VALUES (?, ?)").run(deviceId, new Date().toISOString());
  else conn().prepare("DELETE FROM internal_devices WHERE device_id = ?").run(deviceId);
  return { ok: true };
}

// ---- loading ------------------------------------------------------------------------------------------------------
interface Person { id: string; name: string; joined: number; lastSeen: string; internal: boolean }
interface Ev { device: string; type: string; at: number; detail: string | null }

function loadPeople(): Person[] {
  const internal = internalIds();
  // Guests from the portfolio link are not people in these numbers (see engine/guest.ts). Leaving them out here leaves
  // their events out too, because load() only keeps events of the people returned.
  return (conn().prepare("SELECT device_id, name, created_at, last_seen_at FROM devices WHERE invite_code != ? ORDER BY created_at ASC").all(GUEST_MARK) as { device_id: string; name: string; created_at: string; last_seen_at: string }[])
    .map((d) => ({ id: d.device_id, name: d.name, joined: Date.parse(d.created_at), lastSeen: d.last_seen_at, internal: internal.has(d.device_id) }))
    .filter((p) => Number.isFinite(p.joined));
}

function loadEvents(): Ev[] {
  return (conn().prepare("SELECT device_id, event_type, detail, created_at FROM usage_events WHERE event_type IN ('search','play','save','unsave','like','copy_link','spotify_exit') ORDER BY created_at ASC").all() as { device_id: string; event_type: string; detail: string | null; created_at: string }[])
    .map((e) => ({ device: e.device_id, type: e.event_type, at: Date.parse(e.created_at), detail: e.detail }))
    .filter((e) => Number.isFinite(e.at));
}

/** One person's searches with repeats collapsed (same query, within 10 minutes of the previous one counts as the same). */
function distinctSearches(events: Ev[]): number[] {
  const out: number[] = [];
  let lastDetail: string | null = null, lastAt = -Infinity;
  for (const e of events) {
    if (e.type !== "search") continue;
    const same = e.detail === lastDetail && e.at - lastAt <= SAME_SEARCH_GAP;
    if (!same) out.push(e.at);
    lastDetail = e.detail; lastAt = e.at;
  }
  return out;
}

interface Loaded { people: Person[]; counted: Person[]; byDevice: Map<string, Ev[]>; now: number }
function load(now: number): Loaded {
  const people = loadPeople();
  const counted = people.filter((p) => !p.internal);
  const ids = new Set(counted.map((p) => p.id));
  const byDevice = new Map<string, Ev[]>();
  for (const e of loadEvents()) { if (!ids.has(e.device)) continue; const l = byDevice.get(e.device) ?? []; l.push(e); byDevice.set(e.device, l); }
  return { people, counted, byDevice, now };
}
const searchTimes = (L: Loaded, id: string) => (L.byDevice.get(id) ?? []).filter((e) => e.type === "search").map((e) => e.at);

// ---- retention ----------------------------------------------------------------------------------------------------
export interface RetentionCell { active: number; mature: number }
export interface RetentionRow { cohort: string; people: number; weeks: (RetentionCell | null)[] }
export interface Retention {
  rows: RetentionRow[];
  /** Everyone counted together, week by week: the honest headline. */
  overall: (RetentionCell | null)[];
  weeks: number;
}

/** Monday 00:00 UTC of the week a time falls in, as YYYY-MM-DD. */
function weekStart(ms: number): string {
  const d = new Date(ms); const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

function retentionOf(L: Loaded): Retention {
  const cohorts = new Map<string, Person[]>();
  for (const p of L.counted) { const k = weekStart(p.joined); const l = cohorts.get(k) ?? []; l.push(p); cohorts.set(k, l); }
  const cell = (people: Person[], k: number): RetentionCell | null => {
    const mature = people.filter((p) => L.now >= p.joined + (k + 1) * 7 * DAY);
    if (mature.length === 0) return null;
    const active = mature.filter((p) => searchTimes(L, p.id).some((t) => t >= p.joined + k * 7 * DAY && t < p.joined + (k + 1) * 7 * DAY)).length;
    return { active, mature: mature.length };
  };
  const rows = [...cohorts.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([cohort, people]) => ({ cohort, people: people.length, weeks: Array.from({ length: RETENTION_WEEKS }, (_, k) => cell(people, k)) }));
  return { rows, overall: Array.from({ length: RETENTION_WEEKS }, (_, k) => cell(L.counted, k)), weeks: RETENTION_WEEKS };
}

// ---- activation, success, series, segments, invites --------------------------------------------------------------
export interface Activation {
  /** Of people who joined at least a day ago: how many searched within 24 hours of joining. */
  within24h: { n: number; of: number };
  /** Of people who joined at least 7 days ago: how many searched within 7 days of joining. */
  within7d: { n: number; of: number };
  /** Joined at least 7 days ago and never searched at all. */
  neverSearched: number;
  medianHoursToFirstSearch: number | null;
}

function activationOf(L: Loaded): Activation {
  const old1 = L.counted.filter((p) => L.now - p.joined >= DAY), old7 = L.counted.filter((p) => L.now - p.joined >= 7 * DAY);
  const first = (p: Person) => { const t = searchTimes(L, p.id).filter((x) => x >= p.joined); return t.length ? Math.min(...t) : null; };
  const hours: number[] = [];
  for (const p of L.counted) { const f = first(p); if (f !== null) hours.push((f - p.joined) / HOUR); }
  hours.sort((a, b) => a - b);
  const median = hours.length === 0 ? null : hours.length % 2 ? hours[(hours.length - 1) / 2] : (hours[hours.length / 2 - 1] + hours[hours.length / 2]) / 2;
  return {
    within24h: { n: old1.filter((p) => { const f = first(p); return f !== null && f - p.joined <= DAY; }).length, of: old1.length },
    within7d: { n: old7.filter((p) => { const f = first(p); return f !== null && f - p.joined <= 7 * DAY; }).length, of: old7.length },
    neverSearched: old7.filter((p) => first(p) === null).length,
    medianHoursToFirstSearch: median === null ? null : Math.round(median * 10) / 10,
  };
}

export interface SearchSuccess { searches: number; succeeded: number; days: number }
function successOf(L: Loaded, days = 30): SearchSuccess {
  const since = L.now - days * DAY;
  let searches = 0, succeeded = 0;
  for (const p of L.counted) {
    const ev = L.byDevice.get(p.id) ?? [];
    const starts = distinctSearches(ev);
    starts.forEach((s, i) => {
      if (s < since || s > L.now) return;
      searches++;
      const end = Math.min(s + SUCCESS_WINDOW, starts[i + 1] ?? Infinity);
      if (ev.some((e) => SUCCESS_EVENTS.has(e.type) && e.at >= s && e.at < end)) succeeded++;
    });
  }
  return { searches, succeeded, days };
}

export interface WeekRow { from: string; to: string; activePeople: number; newPeople: number; searchesRaw: number; searchesDistinct: number; plays: number; savesNet: number; copies: number; spotifyExits: number }
function seriesOf(L: Loaded, weeks: number): WeekRow[] {
  const rows: WeekRow[] = [];
  const inRange = (t: number, from: number, to: number) => t >= from && t < to;
  for (let w = 0; w < weeks; w++) {
    const to = L.now - w * 7 * DAY, from = to - 7 * DAY;
    const active = new Set<string>(); let raw = 0, distinct = 0, plays = 0, saves = 0, unsaves = 0, copies = 0, exits = 0;
    for (const p of L.counted) {
      const ev = L.byDevice.get(p.id) ?? [];
      for (const e of ev) {
        if (!inRange(e.at, from, to)) continue;
        if (e.type === "search") { raw++; active.add(p.id); }
        else if (e.type === "play") plays++; else if (e.type === "save") saves++; else if (e.type === "unsave") unsaves++;
        else if (e.type === "copy_link") copies++; else if (e.type === "spotify_exit") exits++;
      }
      distinct += distinctSearches(ev).filter((t) => inRange(t, from, to)).length;
    }
    rows.push({ from: new Date(from).toISOString().slice(0, 10), to: new Date(to).toISOString().slice(0, 10), activePeople: active.size, newPeople: L.counted.filter((p) => inRange(p.joined, from, to)).length, searchesRaw: raw, searchesDistinct: distinct, plays, savesNet: Math.max(0, saves - unsaves), copies, spotifyExits: exits });
  }
  return rows;
}

export type Segment = "power" | "casual" | "dormant" | "never started" | "new";
/** Who each person is right now, from their searches (see the file header for the exact rules). */
export function segmentOf(L: { now: number }, p: { joined: number }, searches: number[]): { segment: Segment; activeWeeksOfLast4: number; lastSearch: number | null } {
  const windows = [0, 1, 2, 3].map((k) => searches.some((t) => t >= L.now - (k + 1) * 7 * DAY && t < L.now - k * 7 * DAY));
  const activeWeeksOfLast4 = windows.filter(Boolean).length;
  const lastSearch = searches.length ? Math.max(...searches) : null;
  let segment: Segment;
  if (lastSearch === null) segment = L.now - p.joined < 3 * DAY ? "new" : "never started";
  else if (activeWeeksOfLast4 >= 3) segment = "power";
  else if (L.now - lastSearch <= 14 * DAY) segment = "casual";
  else segment = "dormant";
  return { segment, activeWeeksOfLast4, lastSearch };
}

export interface InviteRow { inviter: string; created: number; redeemed: number; stillActive: number }
export interface Invites { rows: InviteRow[]; redeemedByYourCodes: number; redeemedByReferral: number; referralShare: number | null }
function invitesOf(L: Loaded): Invites {
  const counted = new Map(L.counted.map((p) => [p.id, p]));
  const codes = conn().prepare("SELECT created_by_device_id, kind, redeemed_device_id FROM invite_codes").all() as { created_by_device_id: string | null; kind: string; redeemed_device_id: string | null }[];
  const per = new Map<string, { created: number; redeemed: number; active: number }>();
  let byYou = 0, byReferral = 0;
  for (const c of codes) {
    const redeemedBy = c.redeemed_device_id && counted.has(c.redeemed_device_id) ? c.redeemed_device_id : null;
    if (c.kind === "personal" || !c.created_by_device_id) { if (redeemedBy) byYou++; continue; }
    if (!counted.has(c.created_by_device_id)) continue;                 // an inviter who is a test device is left out
    const r = per.get(c.created_by_device_id) ?? { created: 0, redeemed: 0, active: 0 };
    r.created++;
    if (redeemedBy) {
      r.redeemed++; byReferral++;
      if (searchTimes(L, redeemedBy).some((t) => L.now - t <= 14 * DAY && t <= L.now)) r.active++;
    }
    per.set(c.created_by_device_id, r);
  }
  const rows = [...per.entries()].map(([id, r]) => ({ inviter: counted.get(id)?.name ?? "?", created: r.created, redeemed: r.redeemed, stillActive: r.active })).sort((a, b) => b.redeemed - a.redeemed || b.created - a.created);
  const total = byYou + byReferral;
  return { rows, redeemedByYourCodes: byYou, redeemedByReferral: byReferral, referralShare: total ? byReferral / total : null };
}

// ---- the whole picture --------------------------------------------------------------------------------------------
export interface Insights {
  asOf: string;
  counted: number;
  internalCount: number;
  /** joinedBeforeFirstEvent: people who joined more than a day before the very first event was recorded, so their early days may be missing. */
  notes: { firstEventAt: string | null; joinedBeforeFirstEvent: number; neverHadAnEvent: number };
  headline: { activeThisWeek: number; activeLastWeek: number; joinedThisWeek: number; power: number; casual: number; dormant: number; neverStarted: number; newlyJoined: number };
  series: WeekRow[];
  retention: Retention;
  activation: Activation;
  success: SearchSuccess;
  invites: Invites;
  devices: { id: string; name: string; joined: string; lastSeen: string; internal: boolean }[];
}

export function insights(now = Date.now()): Insights {
  const L = load(now);
  const series = seriesOf(L, 12);
  const seg = { power: 0, casual: 0, dormant: 0, "never started": 0, new: 0 } as Record<Segment, number>;
  for (const p of L.counted) seg[segmentOf(L, p, searchTimes(L, p.id)).segment]++;
  const firstEv = conn().prepare("SELECT MIN(created_at) a FROM usage_events").get() as { a: string | null };
  const firstMs = firstEv.a ? Date.parse(firstEv.a) : null;
  const eventDevices = new Set((conn().prepare("SELECT DISTINCT device_id FROM usage_events").all() as { device_id: string }[]).map((r) => r.device_id));
  return {
    asOf: new Date(now).toISOString(),
    counted: L.counted.length,
    internalCount: L.people.length - L.counted.length,
    notes: { firstEventAt: firstEv.a, joinedBeforeFirstEvent: firstMs === null ? 0 : L.counted.filter((p) => p.joined < firstMs - DAY).length, neverHadAnEvent: L.counted.filter((p) => !eventDevices.has(p.id)).length },
    headline: { activeThisWeek: series[0].activePeople, activeLastWeek: series[1].activePeople, joinedThisWeek: series[0].newPeople, power: seg.power, casual: seg.casual, dormant: seg.dormant, neverStarted: seg["never started"], newlyJoined: seg.new },
    series,
    retention: retentionOf(L),
    activation: activationOf(L),
    success: successOf(L, 30),
    invites: invitesOf(L),
    devices: L.people.map((p) => ({ id: p.id, name: p.name, joined: new Date(p.joined).toISOString(), lastSeen: p.lastSeen, internal: p.internal })).reverse(),
  };
}

/** The weekly table as CSV: totals only, no names, no queries. Test devices are left out. */
export function seriesCsv(now = Date.now()): string {
  const rows = seriesOf(load(now), 26).reverse();
  const head = "week_start,week_end,people_who_searched,new_people,search_events,distinct_searches,plays,saves_net,copies,spotify_taps";
  return [head, ...rows.map((r) => [r.from, r.to, r.activePeople, r.newPeople, r.searchesRaw, r.searchesDistinct, r.plays, r.savesNet, r.copies, r.spotifyExits].join(","))].join("\n") + "\n";
}

// ---- outreach notes -----------------------------------------------------------------------------------------------
export const STAGES = ["not contacted", "messaged", "replied", "interviewed", "declined"] as const;
export const WOULD_PAY = ["", "yes", "maybe", "no"] as const;
export interface OutreachRow {
  id: string; name: string; segment: Segment; joined: string; lastSearch: string | null; searchesLast28Days: number;
  stage: string; lastContacted: string; wouldPay: string; note: string; quote: string;
}

const ORDER: Segment[] = ["power", "casual", "dormant", "never started", "new"];
export function outreachList(now = Date.now()): OutreachRow[] {
  const L = load(now);
  const notes = new Map<string, any>();
  if (hasTable("outreach")) for (const r of conn().prepare("SELECT * FROM outreach").all() as any[]) notes.set(r.device_id, r);
  return L.counted.map((p) => {
    const s = searchTimes(L, p.id), g = segmentOf(L, p, s), n = notes.get(p.id);
    return {
      id: p.id, name: p.name, segment: g.segment, joined: new Date(p.joined).toISOString(), lastSearch: g.lastSearch === null ? null : new Date(g.lastSearch).toISOString(),
      searchesLast28Days: s.filter((t) => now - t <= 28 * DAY && t <= now).length,
      stage: n?.stage ?? "not contacted", lastContacted: n?.last_contacted ?? "", wouldPay: n?.would_pay ?? "", note: n?.note ?? "", quote: n?.quote ?? "",
    };
  }).sort((a, b) => ORDER.indexOf(a.segment) - ORDER.indexOf(b.segment) || a.name.localeCompare(b.name));
}

export interface OutreachInput { stage?: string; lastContacted?: string; wouldPay?: string; note?: string; quote?: string }
export function setOutreach(deviceId: string, input: OutreachInput): { ok: boolean; error?: string } {
  if (!conn().prepare("SELECT 1 FROM devices WHERE device_id = ?").get(deviceId)) return { ok: false, error: "Unknown device." };
  if (input.stage !== undefined && !(STAGES as readonly string[]).includes(input.stage)) return { ok: false, error: "Unknown stage." };
  if (input.wouldPay !== undefined && !(WOULD_PAY as readonly string[]).includes(input.wouldPay)) return { ok: false, error: "Would-pay must be yes, maybe, no or empty." };
  if (input.lastContacted !== undefined && input.lastContacted !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(input.lastContacted)) return { ok: false, error: "Date must look like 2026-11-11." };
  ensureTables();
  const cur = (conn().prepare("SELECT * FROM outreach WHERE device_id = ?").get(deviceId) as any) ?? {};
  const next = {
    stage: input.stage ?? cur.stage ?? "not contacted",
    last_contacted: input.lastContacted ?? cur.last_contacted ?? "",
    would_pay: input.wouldPay ?? cur.would_pay ?? "",
    note: (input.note ?? cur.note ?? "").slice(0, 500),
    quote: (input.quote ?? cur.quote ?? "").slice(0, 500),
  };
  conn().prepare("INSERT OR REPLACE INTO outreach (device_id, stage, last_contacted, would_pay, note, quote, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(deviceId, next.stage, next.last_contacted, next.would_pay, next.note, next.quote, new Date().toISOString());
  return { ok: true };
}
