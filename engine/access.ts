// Beta access control: invite codes, the anonymous devices that redeem them, and basic usage
// counts. No accounts - a "device" is just a random id a browser generates once and keeps in
// localStorage; the only personal data stored is the first name someone types in on redemption.
import { DatabaseSync } from "node:sqlite";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { GUEST_MARK, NOT_GUEST_EVENT } from "./guest";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS invite_codes (
    code                  TEXT PRIMARY KEY,
    label                 TEXT NOT NULL,
    kind                  TEXT NOT NULL CHECK (kind IN ('personal', 'referral')),
    created_by_device_id  TEXT,
    created_at            TEXT NOT NULL,
    redeemed_device_id    TEXT,
    redeemed_name         TEXT,
    redeemed_at           TEXT
  );
  CREATE TABLE IF NOT EXISTS devices (
    device_id           TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    invite_code         TEXT NOT NULL,
    invite_slots_total  INTEGER NOT NULL DEFAULT 2,
    invite_slots_used   INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL,
    last_seen_at        TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS usage_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id   TEXT NOT NULL,
    event_type  TEXT NOT NULL,
    detail      TEXT,
    created_at  TEXT NOT NULL
  );
`);

// Added after the first testers were already in, so it's an ALTER rather than part of the table:
// their rows keep working with no pass until they set one. The unique index is partial so any
// number of devices can sit at NULL while every pass that does exist identifies exactly one.
const deviceColumns = db.prepare("PRAGMA table_info(devices)").all() as { name: string }[];
if (!deviceColumns.some((c) => c.name === "pass")) {
  db.exec("ALTER TABLE devices ADD COLUMN pass TEXT");
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_pass ON devices(pass) WHERE pass IS NOT NULL");

const INVITE_SLOTS_PER_DEVICE = 2;

function randomDigits(n: number): string {
  const digits = "23456789";
  return Array.from({ length: n }, () => digits[crypto.randomInt(digits.length)]).join("");
}

/**
 * A code built from someone's name (e.g. "HOSSEIN47") is far easier to remember and retype than
 * a fully random one - used whenever a name is available. Falls back to a short random code
 * (skipping ambiguous letters) when it isn't.
 */
function randomCode(nameHint?: string): string {
  if (nameHint) {
    const clean = nameHint.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 10);
    if (clean) return `${clean}${randomDigits(2)}`;
  }
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const pick = (chars: string, n: number) => Array.from({ length: n }, () => chars[crypto.randomInt(chars.length)]).join("");
  return `${pick(letters, 3)}${randomDigits(3)}`;
}

export interface InviteCodeRow {
  code: string;
  label: string;
  kind: "personal" | "referral";
  created_by_device_id: string | null;
  created_at: string;
  redeemed_device_id: string | null;
  redeemed_name: string | null;
  redeemed_at: string | null;
}

/** Creates a fresh, never-redeemed personal code - for the app owner to hand out directly. */
export function createPersonalCode(label: string): string {
  let code = randomCode(label);
  while (db.prepare("SELECT 1 FROM invite_codes WHERE code = ?").get(code)) code = randomCode(label);
  db.prepare(
    "INSERT INTO invite_codes (code, label, kind, created_by_device_id, created_at) VALUES (?, ?, 'personal', NULL, ?)"
  ).run(code, label, new Date().toISOString());
  return code;
}

export function findCode(code: string): InviteCodeRow | undefined {
  return db.prepare("SELECT * FROM invite_codes WHERE code = ?").get(code.trim().toUpperCase()) as any;
}

export type RedeemResult =
  | { status: "ok"; deviceId: string; name: string; returning: boolean }
  | { status: "invalid" }
  | { status: "needs_name" };

/**
 * Redeems a code, or lets the person it already belongs to back in.
 *
 * A device id lives in localStorage, which is per-browser: someone who opens their invite in
 * Telegram's in-app browser and later in Safari (or adds the app to their home screen) arrives
 * with no stored id both times. Refusing an already-redeemed code locked those people out of
 * their own invite with no way back, so a second redemption now returns the identity the code
 * was first redeemed with instead. Reusing that original device id - rather than the fresh one
 * the client generated - keeps one identity, and one set of stats, per code.
 */
export function redeemCode(codeInput: string, deviceId: string, name: string): RedeemResult {
  const code = codeInput.trim().toUpperCase();
  const row = findCode(code);
  if (!row) return { status: "invalid" };

  const now = new Date().toISOString();

  if (row.redeemed_device_id) {
    const existing = findDevice(row.redeemed_device_id);
    const knownName = existing?.name ?? row.redeemed_name ?? name.trim();
    if (existing) {
      touchDevice(row.redeemed_device_id);
    } else {
      db.prepare(
        `INSERT INTO devices (device_id, name, invite_code, invite_slots_total, invite_slots_used, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)`
      ).run(row.redeemed_device_id, knownName, code, INVITE_SLOTS_PER_DEVICE, row.redeemed_at ?? now, now);
    }
    return { status: "ok", deviceId: row.redeemed_device_id, name: knownName, returning: true };
  }

  if (!name.trim()) return { status: "needs_name" };
  db.prepare(
    "UPDATE invite_codes SET redeemed_device_id = ?, redeemed_name = ?, redeemed_at = ? WHERE code = ?"
  ).run(deviceId, name, now, code);
  db.prepare(
    `INSERT INTO devices (device_id, name, invite_code, invite_slots_total, invite_slots_used, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`
  ).run(deviceId, name, code, INVITE_SLOTS_PER_DEVICE, now, now);
  return { status: "ok", deviceId, name, returning: false };
}

/**
 * A visitor from the portfolio link (/try): their own device, with no code, no name and no pass. Zero invite slots,
 * so they cannot hand out codes. Their saves and flags are kept under this id like anyone else's, so two guests never
 * see each other's crate. See engine/guest.ts.
 */
export function createGuestDevice(): { deviceId: string; name: string } {
  const deviceId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO devices (device_id, name, invite_code, invite_slots_total, invite_slots_used, created_at, last_seen_at)
     VALUES (?, 'Guest', ?, 0, 0, ?, ?)`
  ).run(deviceId, GUEST_MARK, now, now);
  return { deviceId, name: "Guest" };
}

export function isGuest(deviceId: string): boolean {
  return !!db.prepare("SELECT 1 FROM devices WHERE device_id = ? AND invite_code = ?").get(deviceId, GUEST_MARK);
}

export type SetPassResult = "ok" | "taken" | "invalid" | "unknown_device";

/** A pass that is all one digit, or a run straight up or down, is the first thing anyone guesses. */
function isTooObvious(pass: string): boolean {
  if (new Set(pass).size === 1) return true;
  const digits = [...pass].map(Number);
  const runsBy = (step: number) => digits.every((d, i) => i === 0 || d === digits[i - 1] + step);
  return runsBy(1) || runsBy(-1);
}

/**
 * Sets the short numeric pass a tester uses to get back in on another browser, in place of
 * retyping their invite code. It has to be unique across testers because the pass alone is what
 * identifies them - two people sharing one would land in the same account.
 */
export function setDevicePass(deviceId: string, passInput: string): SetPassResult {
  const pass = passInput.trim();
  if (!/^\d{4,6}$/.test(pass) || isTooObvious(pass)) return "invalid";
  if (!findDevice(deviceId)) return "unknown_device";

  const owner = db.prepare("SELECT device_id FROM devices WHERE pass = ?").get(pass) as
    | { device_id: string }
    | undefined;
  if (owner && owner.device_id !== deviceId) return "taken";

  db.prepare("UPDATE devices SET pass = ? WHERE device_id = ?").run(pass, deviceId);
  return "ok";
}

export function findDeviceByPass(passInput: string): { device_id: string; name: string } | undefined {
  const pass = passInput.trim();
  if (!/^\d{4,6}$/.test(pass)) return undefined;
  return db.prepare("SELECT device_id, name FROM devices WHERE pass = ?").get(pass) as
    | { device_id: string; name: string }
    | undefined;
}

export function getDevicePass(deviceId: string): string | null {
  const row = db.prepare("SELECT pass FROM devices WHERE device_id = ?").get(deviceId) as
    | { pass: string | null }
    | undefined;
  return row?.pass ?? null;
}

export function touchDevice(deviceId: string): void {
  db.prepare("UPDATE devices SET last_seen_at = ? WHERE device_id = ?").run(new Date().toISOString(), deviceId);
}

export function findDevice(deviceId: string) {
  return db.prepare("SELECT * FROM devices WHERE device_id = ?").get(deviceId) as
    | { device_id: string; name: string; invite_code: string; invite_slots_total: number; invite_slots_used: number }
    | undefined;
}

/**
 * Frees up a redeemed code so it can be entered again - for when someone loses access (cleared
 * browser data, new phone, app storage wiped by an update) and needs back in without a brand-new
 * code. Only clears the code's own redemption; the old device row is left alone so anyone who was
 * invited through it still shows the right "invited by" name.
 */
export function resetCode(code: string): boolean {
  const row = findCode(code);
  if (!row || !row.redeemed_device_id) return false;
  db.prepare("UPDATE invite_codes SET redeemed_device_id = NULL, redeemed_name = NULL, redeemed_at = NULL WHERE code = ?").run(row.code);
  return true;
}

export type DeleteCodeResult = "deleted" | "not_found";

/**
 * Permanently removes a code, plus the tester and usage history behind it if it was redeemed.
 * Any code can be deleted, active tester or not - the dashboard confirms first, and that prompt
 * is the only check, so an active tester really does go if the admin says so.
 */
export function deleteCode(code: string): DeleteCodeResult {
  const row = findCode(code);
  if (!row) return "not_found";

  if (row.redeemed_device_id) {
    db.prepare("DELETE FROM usage_events WHERE device_id = ?").run(row.redeemed_device_id);
    db.prepare("DELETE FROM devices WHERE device_id = ?").run(row.redeemed_device_id);
  }

  db.prepare("DELETE FROM invite_codes WHERE code = ?").run(row.code);
  return "deleted";
}

export interface InviteStatus {
  slotsTotal: number;
  slotsUsed: number;
  invites: { code: string; redeemedName: string | null; redeemedAt: string | null }[];
}

export function getInviteStatus(deviceId: string): InviteStatus | null {
  const device = findDevice(deviceId);
  if (!device) return null;
  const invites = db
    .prepare("SELECT code, redeemed_name, redeemed_at FROM invite_codes WHERE created_by_device_id = ? ORDER BY created_at ASC")
    .all(deviceId) as { code: string; redeemed_name: string | null; redeemed_at: string | null }[];
  return {
    slotsTotal: device.invite_slots_total,
    slotsUsed: device.invite_slots_used,
    invites: invites.map((i) => ({ code: i.code, redeemedName: i.redeemed_name, redeemedAt: i.redeemed_at })),
  };
}

export type GenerateInviteResult = { status: "ok"; code: string } | { status: "no_slots" } | { status: "unknown_device" };

export function generateInviteCode(deviceId: string): GenerateInviteResult {
  const device = findDevice(deviceId);
  if (!device) return { status: "unknown_device" };
  if (device.invite_slots_used >= device.invite_slots_total) return { status: "no_slots" };

  let code = randomCode();
  while (findCode(code)) code = randomCode();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO invite_codes (code, label, kind, created_by_device_id, created_at) VALUES (?, ?, 'referral', ?, ?)"
  ).run(code, `${device.name}'s invite`, deviceId, now);
  db.prepare("UPDATE devices SET invite_slots_used = invite_slots_used + 1 WHERE device_id = ?").run(deviceId);
  return { status: "ok", code };
}

export function logEvent(deviceId: string, eventType: string, detail?: string): void {
  const now = new Date().toISOString();
  try {
    db.prepare("INSERT INTO usage_events (device_id, event_type, detail, created_at) VALUES (?, ?, ?, ?)").run(deviceId, eventType, detail ?? null, now);
    db.prepare("UPDATE devices SET last_seen_at = ? WHERE device_id = ?").run(now, deviceId);
  } catch {
    // Analytics are best-effort - never let a logging failure break the feature that triggered it.
  }
}

/** The newest events of the given types, with the tester's name. For the admin's heart history on the pick. */
export function listEventsOfTypes(types: string[], limit = 200): { deviceId: string; name: string | null; type: string; detail: string | null; at: string }[] {
  if (types.length === 0) return [];
  const marks = types.map(() => "?").join(",");
  return (db.prepare(
    `SELECT e.device_id, d.name, e.event_type, e.detail, e.created_at
     FROM usage_events e LEFT JOIN devices d ON d.device_id = e.device_id
     WHERE e.event_type IN (${marks}) ORDER BY e.id DESC LIMIT ?`
  ).all(...types, limit) as { device_id: string; name: string | null; event_type: string; detail: string | null; created_at: string }[])
    .map((r) => ({ deviceId: r.device_id, name: r.name, type: r.event_type, detail: r.detail, at: r.created_at }));
}

export interface VotedMatch {
  seed: string;
  artist: string;
  title: string;
  count: number;
  /** Reasons testers gave for flagging this match not a match (Tempo, Vibe...), with how many said each. */
  reasons?: { reason: string; count: number }[];
}

export interface VoteSummary {
  likes: number;
  dislikes: number;
  /** Pairs one tester both saved and flagged "not a match": a good track, the wrong match for that search. */
  savedAndFlagged: number;
  topDisliked: VotedMatch[];
  topLiked: VotedMatch[];
}

/**
 * How many (tester, search, track) pairs are saved AND flagged "not a match" at the moment. Counted per
 * tester, so it means one person said both, not two people disagreeing. Each side is netted first, so a
 * tap and an un-tap cancel.
 */
function savedAndFlaggedPairs(): number {
  const standing = (up: string, down: string) => new Set(
    (db.prepare(
      `SELECT device_id, detail, SUM(CASE event_type WHEN ? THEN 1 ELSE -1 END) AS n
       FROM usage_events WHERE event_type IN (?, ?) AND detail IS NOT NULL AND ${NOT_GUEST_EVENT}
       GROUP BY device_id, detail HAVING n > 0`
    ).all(up, up, down) as { device_id: string; detail: string }[]).map((r) => JSON.stringify([r.device_id, r.detail])),
  );
  const saved = standing("like", "unlike"), flagged = standing("dislike", "undislike");
  let both = 0;
  for (const k of saved) if (flagged.has(k)) both++;
  return both;
}

/**
 * What testers said about matches. Guests' votes are left out: strangers from the portfolio link are not who matching
 * is tuned for. A vote is about a pair - this track as a match for that search -
 * so the same track can be right for one seed and wrong for another. Undoing a vote is logged as its
 * own event rather than deleting the first, so a tap-then-untap nets to zero here.
 */
export function voteSummary(): VoteSummary {
  const net = (up: string, down: string) =>
    (db.prepare(
      `SELECT COALESCE(SUM(CASE event_type WHEN ? THEN 1 ELSE -1 END), 0) AS n
       FROM usage_events WHERE event_type IN (?, ?) AND ${NOT_GUEST_EVENT}`
    ).get(up, up, down) as { n: number }).n;

  const top = (up: string, down: string): VotedMatch[] => {
    const rows = db.prepare(
      `SELECT detail, SUM(CASE event_type WHEN ? THEN 1 ELSE -1 END) AS n
       FROM usage_events WHERE event_type IN (?, ?) AND detail IS NOT NULL AND ${NOT_GUEST_EVENT}
       GROUP BY detail HAVING n > 0 ORDER BY n DESC, MAX(id) DESC LIMIT 15`
    ).all(up, up, down) as { detail: string; n: number }[];
    const out: VotedMatch[] = [];
    for (const r of rows) {
      try {
        const d = JSON.parse(r.detail);
        out.push({ seed: String(d.q ?? ""), artist: String(d.artist ?? ""), title: String(d.title ?? ""), count: r.n });
      } catch { /* a malformed detail is skipped, not shown */ }
    }
    return out;
  };

  // The reason a tester picked after flagging, per search + track, so the list can say why as well as how often
  const reasonRows = db.prepare(
    `SELECT detail FROM usage_events WHERE event_type = 'dislike_reason' AND detail IS NOT NULL AND ${NOT_GUEST_EVENT} ORDER BY id DESC LIMIT 2000`
  ).all() as { detail: string }[];
  const reasonsBy = new Map<string, Map<string, number>>();
  for (const r of reasonRows) {
    try {
      const d = JSON.parse(r.detail);
      const k = JSON.stringify([String(d.q ?? ""), String(d.artist ?? ""), String(d.title ?? "")]);
      const m = reasonsBy.get(k) ?? new Map<string, number>();
      m.set(String(d.reason ?? ""), (m.get(String(d.reason ?? "")) ?? 0) + 1);
      reasonsBy.set(k, m);
    } catch { /* skipped */ }
  }
  const topDisliked = top("dislike", "undislike").map((v) => {
    const m = reasonsBy.get(JSON.stringify([v.seed, v.artist, v.title]));
    return m ? { ...v, reasons: [...m].filter(([reason]) => reason).map(([reason, count]) => ({ reason, count })) } : v;
  });

  return {
    likes: Math.max(0, net("like", "unlike")),
    dislikes: Math.max(0, net("dislike", "undislike")),
    topDisliked,
    savedAndFlagged: savedAndFlaggedPairs(),
    topLiked: top("like", "unlike"),
  };
}

export interface AdminCodeRow {
  code: string;
  label: string;
  kind: "personal" | "referral";
  invitedBy: string;
  status: "not_started" | "active" | "inactive";
  lastActive: string | null;
  createdAt: string;
  pass: string | null;
  deviceId: string | null;
  searches: number;
  saves: number;
  plays: number;
  /** The two ways out of a match: copied the name, or left for Spotify. */
  copies: number;
  spotifyExits: number;
  quiet: boolean;
}

export type OverviewRange = "total" | "week";

/** What happened in one stretch of time (or all of it). Every number is a count of logged events or devices. */
export interface PeriodStats {
  searches: number;
  plays: number;
  /** Saves net of un-saves (a save taken back does not count). */
  saves: number;
  copies: number;
  spotifyExits: number;
  /** Testers who did anything at all in the period. */
  activeTesters: number;
  /** Testers who joined in the period. */
  newTesters: number;
}

export interface AdminTrend {
  /** The last 7 days, counted back from now. */
  thisWeek: PeriodStats;
  /** The 7 days before that. */
  lastWeek: PeriodStats;
  /** Everything ever logged. */
  totals: PeriodStats;
  /** The last 7 calendar days (UTC), oldest first. */
  daily: { day: string; searches: number; plays: number; saves: number }[];
}

/** Visitors from the portfolio link, counted apart from testers. */
export interface GuestStats {
  total: number;
  /** Guests who did anything in the last 7 days. */
  activeThisWeek: number;
  searchesThisWeek: number;
}

export interface AdminOverview {
  /** Which window the per-tester counts in `rows` cover: everything, or the last 7 days. */
  range: OverviewRange;
  totalDevices: number;
  activeThisWeek: number;
  searchesThisWeek: number;
  totalSaves: number;
  trend: AdminTrend;
  rows: AdminCodeRow[];
  guests: GuestStats;
}

function guestStats(weekAgo: string): GuestStats {
  const one = (sql: string, ...args: string[]) => (db.prepare(sql).get(...args) as { n: number }).n;
  return {
    total: one("SELECT COUNT(*) AS n FROM devices WHERE invite_code = ?", GUEST_MARK),
    activeThisWeek: one("SELECT COUNT(*) AS n FROM devices WHERE invite_code = ? AND last_seen_at >= ?", GUEST_MARK, weekAgo),
    searchesThisWeek: one(
      `SELECT COUNT(*) AS n FROM usage_events WHERE event_type = 'search' AND created_at >= ? AND NOT (${NOT_GUEST_EVENT})`,
      weekAgo,
    ),
  };
}

/** Counts for events and devices between two ISO times (`from` inclusive, `to` exclusive; null = open). */
function periodStats(from: string | null, to: string | null): PeriodStats {
  const clause = (col: string) => [from ? `${col} >= ?` : null, to ? `${col} < ?` : null].filter(Boolean).join(" AND ");
  const args = [from, to].filter((x): x is string => x !== null);
  const evWhere = [clause("created_at"), NOT_GUEST_EVENT].filter(Boolean).join(" AND ");
  const byType = new Map<string, number>();
  for (const r of db.prepare(
    `SELECT event_type, COUNT(*) AS n FROM usage_events WHERE event_type IN ('search','play','save','unsave','copy_link','spotify_exit')${evWhere ? ` AND ${evWhere}` : ""} GROUP BY event_type`,
  ).all(...args) as { event_type: string; n: number }[]) byType.set(r.event_type, r.n);
  const n = (t: string) => byType.get(t) ?? 0;
  const active = (db.prepare(`SELECT COUNT(DISTINCT device_id) AS n FROM usage_events${evWhere ? ` WHERE ${evWhere}` : ""}`).get(...args) as { n: number }).n;
  const devWhere = [clause("created_at"), `invite_code != '${GUEST_MARK}'`].filter(Boolean).join(" AND ");
  const fresh = (db.prepare(`SELECT COUNT(*) AS n FROM devices${devWhere ? ` WHERE ${devWhere}` : ""}`).get(...args) as { n: number }).n;
  return {
    searches: n("search"), plays: n("play"), saves: Math.max(0, n("save") - n("unsave")),
    copies: n("copy_link"), spotifyExits: n("spotify_exit"), activeTesters: active, newTesters: fresh,
  };
}

function adminTrend(now = Date.now()): AdminTrend {
  const DAY = 24 * 60 * 60 * 1000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const thisWeek = periodStats(iso(now - 7 * DAY), null);
  const lastWeek = periodStats(iso(now - 14 * DAY), iso(now - 7 * DAY));
  const totals = periodStats(null, null);

  // The last 7 calendar days, UTC, today last. A day with nothing logged is still a row (0), so the chart has no gaps.
  const todayStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  const days = Array.from({ length: 7 }, (_, i) => new Date(todayStart - (6 - i) * DAY).toISOString().slice(0, 10));
  const rows = db.prepare(
    `SELECT substr(created_at, 1, 10) AS day, event_type, COUNT(*) AS n FROM usage_events
     WHERE created_at >= ? AND event_type IN ('search','play','save','unsave') AND ${NOT_GUEST_EVENT} GROUP BY day, event_type`,
  ).all(`${days[0]}T00:00:00.000Z`) as { day: string; event_type: string; n: number }[];
  const daily = days.map((day) => {
    const get = (t: string) => rows.find((r) => r.day === day && r.event_type === t)?.n ?? 0;
    return { day, searches: get("search"), plays: get("play"), saves: Math.max(0, get("save") - get("unsave")) };
  });
  return { thisWeek, lastWeek, totals, daily };
}

/**
 * One row per invite code ever created, redeemed or not - so the admin dashboard can be a single
 * table instead of a separate "pending codes" list and "redeemed devices" table.
 */
export function adminOverview(range: OverviewRange = "total"): AdminOverview {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  // Guests (the portfolio link) are left out of every tester number here and counted on their own in `guests`.
  const allDevices = db.prepare("SELECT * FROM devices WHERE invite_code != ? ORDER BY created_at ASC").all(GUEST_MARK) as {
    device_id: string;
    name: string;
    invite_code: string;
    last_seen_at: string;
    pass: string | null;
  }[];
  const allCodes = db.prepare("SELECT * FROM invite_codes ORDER BY created_at DESC").all() as any as InviteCodeRow[];
  const deviceById = new Map(allDevices.map((d) => [d.device_id, d]));
  const deviceNameById = new Map(allDevices.map((d) => [d.device_id, d.name]));

  const totalDevices = allDevices.length;
  const activeThisWeek = allDevices.filter((d) => d.last_seen_at >= weekAgo).length;
  const searchesThisWeek = (
    db.prepare(`SELECT COUNT(*) as n FROM usage_events WHERE event_type = 'search' AND created_at >= ? AND ${NOT_GUEST_EVENT}`).get(weekAgo) as { n: number }
  ).n;

  // One query for every device's event counts, rather than one query per device per type. Lifetime by
  // default; with range "week" only the last 7 days are counted, so each tester's row reads as that week.
  const eventCounts = db
    .prepare(`SELECT device_id, event_type, COUNT(*) as n FROM usage_events WHERE event_type IN ('search','save','unsave','play','copy_link','spotify_exit') AND ${NOT_GUEST_EVENT}${range === "week" ? " AND created_at >= ?" : ""} GROUP BY device_id, event_type`)
    .all(...(range === "week" ? [weekAgo] : [])) as { device_id: string; event_type: string; n: number }[];
  const countsByDevice = new Map<string, { search: number; save: number; unsave: number; play: number; copy_link: number; spotify_exit: number }>();
  for (const row of eventCounts) {
    const entry = countsByDevice.get(row.device_id) ?? { search: 0, save: 0, unsave: 0, play: 0, copy_link: 0, spotify_exit: 0 };
    (entry as any)[row.event_type] = row.n;
    countsByDevice.set(row.device_id, entry);
  }

  const quietCutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  let totalSaves = 0;
  for (const c of countsByDevice.values()) totalSaves += Math.max(0, c.save - c.unsave);

  const rows: AdminCodeRow[] = allCodes.map((c) => {
    const invitedBy = c.kind === "referral" && c.created_by_device_id
      ? deviceNameById.get(c.created_by_device_id) ?? "unknown"
      : "you";
    if (c.redeemed_device_id) {
      const device = deviceById.get(c.redeemed_device_id);
      const lastActive = device?.last_seen_at ?? c.redeemed_at;
      const counts = countsByDevice.get(c.redeemed_device_id) ?? { search: 0, save: 0, unsave: 0, play: 0, copy_link: 0, spotify_exit: 0 };
      return {
        code: c.code,
        label: c.redeemed_name ?? c.label,
        kind: c.kind,
        invitedBy,
        status: (lastActive && lastActive >= weekAgo ? "active" : "inactive") as "active" | "inactive",
        lastActive,
        createdAt: c.created_at,
        pass: device?.pass ?? null,
        deviceId: c.redeemed_device_id,
        searches: counts.search,
        saves: Math.max(0, counts.save - counts.unsave),
        plays: counts.play,
        copies: counts.copy_link,
        spotifyExits: counts.spotify_exit,
        quiet: !!lastActive && lastActive < quietCutoff,
      };
    }
    return {
      code: c.code,
      label: c.kind === "personal" ? c.label : "Not used yet",
      kind: c.kind,
      invitedBy,
      status: "not_started",
      lastActive: null,
      createdAt: c.created_at,
      pass: null,
      deviceId: null,
      searches: 0,
      saves: 0,
      plays: 0,
      copies: 0,
      spotifyExits: 0,
      quiet: false,
    };
  });

  // Codes still waiting to be redeemed surface first (right where they were just created), so a
  // freshly generated code doesn't get buried below ones already handed out; each group keeps its
  // newest-first order via the stable sort.
  const statusOrder: Record<AdminCodeRow["status"], number> = { not_started: 0, active: 1, inactive: 2 };
  rows.sort((a, b) => statusOrder[a.status] - statusOrder[b.status]);

  return { range, totalDevices, activeThisWeek, searchesThisWeek, totalSaves, trend: adminTrend(), rows, guests: guestStats(weekAgo) };
}
