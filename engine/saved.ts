// A tester's saved tracks and "not related" marks, kept on the server under their device id so they
// follow the pass to any browser. Saved tracks used to live only in one browser's localStorage, which
// meant logging in somewhere else showed an empty list.
//
// Only new tables - nothing existing is altered. A like IS a save (the thumbs-up writes here), so there
// is no separate likes table. The snapshot of each track is stored as the client sent it (trimmed to
// known fields) so the Saved list renders without a lookup, exactly as it did from localStorage.
import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS saved_tracks (
    device_id  TEXT NOT NULL,
    item_id    TEXT NOT NULL,
    data       TEXT NOT NULL,
    saved_at   TEXT NOT NULL,
    PRIMARY KEY (device_id, item_id)
  );
  CREATE TABLE IF NOT EXISTS disliked_matches (
    device_id   TEXT NOT NULL,
    vote_key    TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    PRIMARY KEY (device_id, vote_key)
  );
`);

// These endpoints are open to any device id, so everything is bounded.
const MAX_SAVED_PER_DEVICE = 2000;
const MAX_DISLIKES_PER_DEVICE = 5000;
const MAX_ITEM_JSON = 4000;

export interface SavedItem {
  id: string;
  artist: string;
  title: string;
  bpm: number;
  savedAt: string;
  [field: string]: unknown;
}

const STRING_FIELDS = ["key", "key_name", "album_title", "label", "coverArt", "previewUrl", "spotify_url", "full_track_url", "full_track_link", "savedFromQuery"];
const NUMBER_FIELDS = ["energy", "danceability", "valence", "loudness"];

/** Keeps only the fields a saved snapshot is known to have; null when it isn't a track at all. */
export function cleanItem(raw: unknown): SavedItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
  const id = str(r.id, 100);
  const artist = str(r.artist, 300);
  const title = str(r.title, 300);
  if (!id || !artist || !title || typeof r.bpm !== "number" || !Number.isFinite(r.bpm)) return null;
  const item: SavedItem = { id, artist, title, bpm: r.bpm, savedAt: str(r.savedAt, 40) || new Date().toISOString() };
  for (const f of STRING_FIELDS) {
    const v = str(r[f], 600);
    if (v) item[f] = v;
  }
  // coverArt / previewUrl are nullable in the client's type, and stay null rather than disappearing
  item.coverArt = str(r.coverArt, 600);
  item.previewUrl = str(r.previewUrl, 900);
  for (const f of NUMBER_FIELDS) if (typeof r[f] === "number" && Number.isFinite(r[f])) item[f] = r[f];
  return JSON.stringify(item).length <= MAX_ITEM_JSON ? item : null;
}

/**
 * Saved snapshots made before the label was kept on them (and any saved without one) get it from the library, by the track's own id
 * ("db-123"), so every saved track opens with the same label badge as everywhere else. Nothing is stored: the label is added to the
 * list on its way out. `labelsOf` is the library lookup (engine/db.ts labelsByTrackIds), passed in so this file stays free of it.
 */
export function fillLabels<T extends { id: string; label?: unknown }>(items: T[], labelsOf: (ids: number[]) => Map<number, string>): T[] {
  const idOf = (i: T) => (/^db-\d+$/.test(i.id) ? Number(i.id.slice(3)) : null);
  const need = items.filter((i) => !i.label && idOf(i) !== null).map((i) => idOf(i) as number);
  if (need.length === 0) return items;
  const found = labelsOf(need);
  return items.map((i) => {
    const n = idOf(i);
    const l = !i.label && n !== null ? found.get(n) : undefined;
    return l ? { ...i, label: l } : i;
  });
}

export function listSaved(deviceId: string): SavedItem[] {
  const rows = db.prepare("SELECT data FROM saved_tracks WHERE device_id = ? ORDER BY saved_at DESC, rowid DESC").all(deviceId) as { data: string }[];
  const out: SavedItem[] = [];
  for (const r of rows) {
    try { out.push(JSON.parse(r.data)); } catch { /* a corrupt row is skipped, never fatal */ }
  }
  return out;
}

export function listDislikes(deviceId: string): string[] {
  return (db.prepare("SELECT vote_key FROM disliked_matches WHERE device_id = ?").all(deviceId) as { vote_key: string }[]).map((r) => r.vote_key);
}

function savedCount(deviceId: string): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM saved_tracks WHERE device_id = ?").get(deviceId) as { n: number }).n;
}

/** Adds a track to the device's saved list. Saving the same track again keeps its first saved time. */
export function addSaved(deviceId: string, raw: unknown): "ok" | "invalid" | "full" {
  const item = cleanItem(raw);
  if (!item) return "invalid";
  const exists = db.prepare("SELECT 1 FROM saved_tracks WHERE device_id = ? AND item_id = ?").get(deviceId, item.id);
  if (!exists && savedCount(deviceId) >= MAX_SAVED_PER_DEVICE) return "full";
  db.prepare(
    `INSERT INTO saved_tracks (device_id, item_id, data, saved_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(device_id, item_id) DO NOTHING`
  ).run(deviceId, item.id, JSON.stringify(item), item.savedAt);
  return "ok";
}

/** How many devices have this track saved, counting only saves made at or after `sinceIso` and leaving out one device (the viewer). */
export function countSavedSince(itemId: string, sinceIso: string, excludeDeviceId: string | null): number {
  const r = db.prepare("SELECT COUNT(*) AS n FROM saved_tracks WHERE item_id = ? AND saved_at >= ? AND device_id != ?").get(itemId, sinceIso, excludeDeviceId ?? "") as { n: number };
  return r.n;
}

/** Whether this device has the track saved right now. */
export function hasSaved(deviceId: string, itemId: string): boolean {
  return !!db.prepare("SELECT 1 FROM saved_tracks WHERE device_id = ? AND item_id = ?").get(deviceId, itemId.slice(0, 100));
}

/** Every device that has this track saved, with when - saves made at or after `sinceIso` only. Used by the admin view of the pick's hearts. */
export function listSaversSince(itemId: string, sinceIso: string): { deviceId: string; savedAt: string }[] {
  return (db.prepare("SELECT device_id, saved_at FROM saved_tracks WHERE item_id = ? AND saved_at >= ?").all(itemId, sinceIso) as { device_id: string; saved_at: string }[])
    .map((r) => ({ deviceId: r.device_id, savedAt: r.saved_at }));
}

export function removeSaved(deviceId: string, itemId: string): void {
  db.prepare("DELETE FROM saved_tracks WHERE device_id = ? AND item_id = ?").run(deviceId, itemId.slice(0, 100));
}

export function setDislike(deviceId: string, voteKey: string, on: boolean): void {
  const key = voteKey.slice(0, 300);
  if (!key) return;
  if (!on) {
    db.prepare("DELETE FROM disliked_matches WHERE device_id = ? AND vote_key = ?").run(deviceId, key);
    return;
  }
  const n = (db.prepare("SELECT COUNT(*) AS n FROM disliked_matches WHERE device_id = ?").get(deviceId) as { n: number }).n;
  if (n >= MAX_DISLIKES_PER_DEVICE) return;
  db.prepare("INSERT INTO disliked_matches (device_id, vote_key, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
    .run(deviceId, key, new Date().toISOString());
}

/**
 * Brings a browser's local lists up to the server: everything the browser has that the server doesn't
 * is added, nothing is removed. Used the first time a browser syncs (so the saves testers already made
 * in it are uploaded, not lost) and after any change that couldn't reach the server.
 */
export function mergeFromClient(deviceId: string, items: unknown[], dislikes: unknown[]): { items: SavedItem[]; dislikes: string[] } {
  for (const raw of items.slice(0, 500)) addSaved(deviceId, raw);
  for (const k of dislikes.slice(0, 1000)) if (typeof k === "string") setDislike(deviceId, k, true);
  return { items: listSaved(deviceId), dislikes: listDislikes(deviceId) };
}
