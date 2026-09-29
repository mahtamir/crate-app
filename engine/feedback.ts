// Beta feedback: bug reports, ideas, and general notes sent from inside the app, plus Mahta's
// replies to them. One inbox instead of testers having to leave the app to reach Telegram.
import { DatabaseSync } from "node:sqlite";
import crypto from "crypto";
import fs from "fs";
import path from "path";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS feedback_messages (
    id            TEXT PRIMARY KEY,
    device_id     TEXT NOT NULL,
    category      TEXT NOT NULL CHECK (category IN ('bug', 'idea', 'hello')),
    message       TEXT NOT NULL,
    attachment_kind TEXT CHECK (attachment_kind IN ('photo', 'voice')),
    attachment_path TEXT,
    status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'done')),
    admin_reply   TEXT,
    replied_at    TEXT,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS broadcasts (
    id          TEXT PRIMARY KEY,
    message     TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );
`);

// Added after broadcasts already shipped as "message everyone" - a NULL device_id keeps that
// meaning, a set one turns the same row into a direct message only that tester's bubble shows.
const broadcastColumns = db.prepare("PRAGMA table_info(broadcasts)").all() as { name: string }[];
if (!broadcastColumns.some((c) => c.name === "device_id")) {
  db.exec("ALTER TABLE broadcasts ADD COLUMN device_id TEXT");
}

// Attachments are small (a phone screenshot or a short voice note), so they're kept as plain files
// on disk next to the database rather than as blobs in it - simpler to serve back, same tradeoff
// the rest of this app already makes for cover art and previews (fetch by URL, not by blob).
const ATTACHMENTS_DIR = path.resolve(path.dirname(DB_PATH), "feedback-attachments");
fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });

const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024; // 6MB - a phone screenshot or a short voice clip, not a full song

export interface FeedbackMessage {
  id: string;
  deviceId: string;
  testerName: string;
  category: "bug" | "idea" | "hello";
  message: string;
  attachmentKind: "photo" | "voice" | null;
  attachmentUrl: string | null;
  status: "new" | "seen" | "done";
  adminReply: string | null;
  repliedAt: string | null;
  createdAt: string;
}

export type SubmitResult = { status: "ok"; id: string } | { status: "too_large" } | { status: "invalid" };

/**
 * `attachmentDataUrl` is a data: URL (e.g. "data:image/png;base64,....") straight from a <input
 * type=file> or a MediaRecorder blob read as a data URL on the client - simplest way to get a
 * photo or a short voice note to the server without adding a multipart upload dependency.
 */
export function submitFeedback(
  deviceId: string,
  category: string,
  message: string,
  attachment?: { kind: "photo" | "voice"; dataUrl: string } | null
): SubmitResult {
  if (!deviceId || !["bug", "idea", "hello"].includes(category)) return { status: "invalid" };
  const trimmed = message.trim().slice(0, 2000);
  if (!trimmed && !attachment) return { status: "invalid" };

  let attachmentPath: string | null = null;
  if (attachment) {
    const match = /^data:([\w/+.-]+);base64,(.+)$/.exec(attachment.dataUrl);
    if (!match) return { status: "invalid" };
    const [, mime, base64] = match;
    const buffer = Buffer.from(base64, "base64");
    if (buffer.length > MAX_ATTACHMENT_BYTES) return { status: "too_large" };
    // mime can carry codec params (e.g. "audio/webm;codecs=opus" from MediaRecorder) - strip those
    // before deriving the extension, or getAttachmentMime later won't recognize the file at all.
    const ext = mime.split(";")[0].split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
    const filename = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(ATTACHMENTS_DIR, filename), buffer);
    attachmentPath = filename;
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO feedback_messages (id, device_id, category, message, attachment_kind, attachment_path, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'new', ?)`
  ).run(id, deviceId, category, trimmed, attachment?.kind ?? null, attachmentPath, new Date().toISOString());

  return { status: "ok", id };
}

/** The stored attachment filename for a message, or null if it has none. */
export function attachmentPathFor(id: string): string | null {
  const row = db.prepare("SELECT attachment_path FROM feedback_messages WHERE id = ?").get(id) as any;
  return row?.attachment_path ?? null;
}

export function attachmentFilePath(filename: string): string {
  // Reject anything that isn't a bare filename this module itself generated (no slashes, no ..),
  // so a crafted attachment id can't be used to read arbitrary files off the server.
  if (filename.includes("/") || filename.includes("\\") || filename.includes("..")) {
    throw new Error("Invalid attachment id");
  }
  return path.join(ATTACHMENTS_DIR, filename);
}

function toMessage(row: any, testerName: string): FeedbackMessage {
  return {
    id: row.id,
    deviceId: row.device_id,
    testerName,
    category: row.category,
    message: row.message,
    attachmentKind: row.attachment_kind,
    attachmentUrl: row.attachment_path ? `/api/admin/feedback/${row.id}/attachment` : null,
    status: row.status,
    adminReply: row.admin_reply,
    repliedAt: row.replied_at,
    createdAt: row.created_at,
  };
}

/** Every message, newest first, with the tester's name joined in from devices. */
export function listFeedback(): FeedbackMessage[] {
  const rows = db
    .prepare(
      `SELECT f.*, d.name as tester_name
       FROM feedback_messages f
       LEFT JOIN devices d ON d.device_id = f.device_id
       ORDER BY f.created_at DESC`
    )
    .all() as any[];
  return rows.map((r) => toMessage(r, r.tester_name ?? "Unknown"));
}

export function markSeen(id: string): void {
  db.prepare("UPDATE feedback_messages SET status = 'seen' WHERE id = ? AND status = 'new'").run(id);
}

export type ReplyResult = "ok" | "not_found";

export function replyToFeedback(id: string, reply: string): ReplyResult {
  const result = db
    .prepare("UPDATE feedback_messages SET admin_reply = ?, replied_at = ?, status = 'done' WHERE id = ?")
    .run(reply.trim().slice(0, 2000), new Date().toISOString(), id);
  return result.changes > 0 ? "ok" : "not_found";
}

export function setStatus(id: string, status: "new" | "seen" | "done"): ReplyResult {
  const result = db.prepare("UPDATE feedback_messages SET status = ? WHERE id = ?").run(status, id);
  return result.changes > 0 ? "ok" : "not_found";
}

/** Undoes a reply - back to no reply, status reverts to 'seen' since the message was read either way. */
export function clearReply(id: string): ReplyResult {
  const result = db
    .prepare("UPDATE feedback_messages SET admin_reply = NULL, replied_at = NULL, status = 'seen' WHERE id = ?")
    .run(id);
  return result.changes > 0 ? "ok" : "not_found";
}

/** A tester's own past messages and any reply left on them - shown when they reopen the feedback sheet. */
export function myFeedback(deviceId: string): FeedbackMessage[] {
  const rows = db
    .prepare("SELECT * FROM feedback_messages WHERE device_id = ? ORDER BY created_at DESC LIMIT 20")
    .all(deviceId) as any[];
  return rows.map((r) => toMessage(r, ""));
}

export interface Broadcast {
  id: string;
  message: string;
  createdAt: string;
  deviceId: string | null;
}

/** A message sent to every tester at once (e.g. "shipped a fix for X"), separate from replies to a
 *  specific person's feedback thread. */
export function sendBroadcast(message: string): { status: "ok"; id: string } | { status: "invalid" } {
  const trimmed = message.trim().slice(0, 2000);
  if (!trimmed) return { status: "invalid" };
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO broadcasts (id, message, created_at, device_id) VALUES (?, ?, ?, NULL)").run(id, trimmed, new Date().toISOString());
  return { status: "ok", id };
}

/** Same delivery mechanism as a broadcast, but scoped to one tester's device - shows up only on
 *  their feedback bubble, same "seen once, then gone" behavior. */
export function sendDirectMessage(deviceId: string, message: string): { status: "ok"; id: string } | { status: "invalid" } {
  const trimmed = message.trim().slice(0, 2000);
  if (!deviceId || !trimmed) return { status: "invalid" };
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO broadcasts (id, message, created_at, device_id) VALUES (?, ?, ?, ?)").run(id, trimmed, new Date().toISOString(), deviceId);
  return { status: "ok", id };
}

export function editBroadcast(id: string, message: string): ReplyResult | "invalid" {
  const trimmed = message.trim().slice(0, 2000);
  if (!trimmed) return "invalid";
  const result = db.prepare("UPDATE broadcasts SET message = ? WHERE id = ?").run(trimmed, id);
  return result.changes > 0 ? "ok" : "not_found";
}

export function deleteBroadcast(id: string): ReplyResult {
  const result = db.prepare("DELETE FROM broadcasts WHERE id = ?").run(id);
  return result.changes > 0 ? "ok" : "not_found";
}

/** Every broadcast and direct message ever sent, newest first - Mahta's own sent history. */
export function listBroadcasts(limit = 20): Broadcast[] {
  const rows = db.prepare("SELECT * FROM broadcasts ORDER BY created_at DESC LIMIT ?").all(limit) as any[];
  return rows.map((r) => ({ id: r.id, message: r.message, createdAt: r.created_at, deviceId: r.device_id ?? null }));
}

/** What a tester should see: broadcasts sent to everyone, plus any direct message sent just to them. */
export function messagesForDevice(deviceId: string, limit = 20): Broadcast[] {
  const rows = db
    .prepare("SELECT * FROM broadcasts WHERE device_id IS NULL OR device_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(deviceId, limit) as any[];
  return rows.map((r) => ({ id: r.id, message: r.message, createdAt: r.created_at, deviceId: r.device_id ?? null }));
}

export function getAttachmentMime(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
    webm: "audio/webm", ogg: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
  };
  return map[ext ?? ""] ?? "application/octet-stream";
}
