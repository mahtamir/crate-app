// A tester's playlists: named, ordered lists of their saved tracks, kept on the server under their device id so they follow the pass to any
// browser (the same way engine/saved.ts keeps the Saved list). A playlist holds only track ids; the track details come from the Saved list,
// so removing a track from Saved never needs to touch this file and nothing here can delete or change a saved track.
//
// Only new tables - nothing existing is altered. The app sends a whole playlist at a time (name + ids in order) and the server replaces
// its copy, so one call covers create, rename, add, remove and reorder, and sending the same thing twice changes nothing.
import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS playlists (
    device_id   TEXT NOT NULL,
    playlist_id TEXT NOT NULL,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (device_id, playlist_id)
  );
  CREATE TABLE IF NOT EXISTS playlist_items (
    device_id   TEXT NOT NULL,
    playlist_id TEXT NOT NULL,
    item_id     TEXT NOT NULL,
    position    INTEGER NOT NULL,
    PRIMARY KEY (device_id, playlist_id, item_id)
  );
`);

// These endpoints are open to any device id, so everything is bounded.
export const MAX_PLAYLISTS_PER_DEVICE = 50;
export const MAX_ITEMS_PER_PLAYLIST = 300;
export const MAX_NAME_LENGTH = 60;

export interface Playlist {
  id: string;
  name: string;
  /** Saved-track ids, in playing order. */
  itemIds: string[];
  /** ISO time of the last change, as the app sent it. The newer copy of a playlist wins. */
  updatedAt: string;
}

/** What the app sent, made safe: null when it is not a playlist at all. Names are trimmed and capped; ids are de-duplicated, in order. */
export function cleanPlaylist(raw: unknown): Playlist | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
  const name = typeof r.name === "string" ? r.name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LENGTH) : "";
  if (!name) return null;
  if (!Array.isArray(r.itemIds)) return null;
  const seen = new Set<string>();
  const itemIds: string[] = [];
  for (const v of r.itemIds) {
    if (typeof v !== "string" || !v || v.length > 100 || seen.has(v)) continue;
    seen.add(v);
    itemIds.push(v);
    if (itemIds.length >= MAX_ITEMS_PER_PLAYLIST) break;
  }
  const ms = typeof r.updatedAt === "string" ? Date.parse(r.updatedAt) : NaN;
  const updatedAt = new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString();
  return { id, name, itemIds, updatedAt };
}

export function listPlaylists(deviceId: string): Playlist[] {
  const heads = db.prepare("SELECT playlist_id, name, updated_at FROM playlists WHERE device_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(deviceId) as { playlist_id: string; name: string; updated_at: string }[];
  const rows = db.prepare("SELECT playlist_id, item_id FROM playlist_items WHERE device_id = ? ORDER BY playlist_id, position ASC")
    .all(deviceId) as { playlist_id: string; item_id: string }[];
  const byList = new Map<string, string[]>();
  for (const r of rows) {
    const l = byList.get(r.playlist_id);
    if (l) l.push(r.item_id); else byList.set(r.playlist_id, [r.item_id]);
  }
  return heads.map((h) => ({ id: h.playlist_id, name: h.name, itemIds: byList.get(h.playlist_id) ?? [], updatedAt: h.updated_at }));
}

function playlistCount(deviceId: string): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM playlists WHERE device_id = ?").get(deviceId) as { n: number }).n;
}

/**
 * Stores one playlist, replacing the server's copy of it. "stale" means the server already holds a newer copy, so nothing changed (this is
 * how an old offline edit can never overwrite a newer one from another browser). "full" means a new playlist past the per-device limit.
 */
export function savePlaylist(deviceId: string, raw: unknown): "ok" | "invalid" | "full" | "stale" {
  const p = cleanPlaylist(raw);
  if (!p) return "invalid";
  const existing = db.prepare("SELECT updated_at FROM playlists WHERE device_id = ? AND playlist_id = ?").get(deviceId, p.id) as { updated_at: string } | undefined;
  if (existing && existing.updated_at > p.updatedAt) return "stale";
  if (!existing && playlistCount(deviceId) >= MAX_PLAYLISTS_PER_DEVICE) return "full";
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO playlists (device_id, playlist_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(device_id, playlist_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`
    ).run(deviceId, p.id, p.name, p.updatedAt, p.updatedAt);
    db.prepare("DELETE FROM playlist_items WHERE device_id = ? AND playlist_id = ?").run(deviceId, p.id);
    const ins = db.prepare("INSERT INTO playlist_items (device_id, playlist_id, item_id, position) VALUES (?, ?, ?, ?)");
    p.itemIds.forEach((itemId, i) => ins.run(deviceId, p.id, itemId, i));
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* nothing open */ }
    throw e;
  }
  return "ok";
}

/** Removes a playlist (the list itself, never the tracks in it - those live in Saved). */
export function deletePlaylist(deviceId: string, playlistId: string): void {
  const id = playlistId.slice(0, 64);
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM playlist_items WHERE device_id = ? AND playlist_id = ?").run(deviceId, id);
    db.prepare("DELETE FROM playlists WHERE device_id = ? AND playlist_id = ?").run(deviceId, id);
    db.exec("COMMIT");
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* nothing open */ }
    throw e;
  }
}

/**
 * Brings a browser's playlists up to the server: each one it has is stored unless the server holds a newer copy, and nothing is removed.
 * Used the first time a browser syncs and after any change that could not reach the server. A playlist deleted while offline comes back,
 * because the server cannot tell "deleted" from "never seen" - the one known gap.
 */
export function mergeFromClient(deviceId: string, raw: unknown[]): Playlist[] {
  for (const p of raw.slice(0, MAX_PLAYLISTS_PER_DEVICE)) savePlaylist(deviceId, p);
  return listPlaylists(deviceId);
}
