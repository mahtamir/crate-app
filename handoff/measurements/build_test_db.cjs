// Builds a throwaway database with the same schema the app creates (copied from engine/db.ts,
// engine/access.ts, engine/saved.ts) and planted rows whose answers are written down in
// EXPECTED.txt before any measurement is run.
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const P = path.join(__dirname, "test.sqlite");
for (const f of [P, P + "-wal", P + "-shm"]) if (fs.existsSync(f)) fs.unlinkSync(f);
const db = new DatabaseSync(P);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, artist TEXT NOT NULL, title TEXT NOT NULL,
    artist_norm TEXT NOT NULL, title_norm TEXT NOT NULL, bpm REAL NOT NULL, pitch INTEGER, mode INTEGER,
    energy REAL, danceability REAL, instrumentalness REAL, valence REAL, acousticness REAL, loudness REAL,
    isrc TEXT UNIQUE, deezer_id INTEGER UNIQUE, deezer_artist_id INTEGER, reccobeats_id TEXT, spotify_id TEXT,
    preview_url TEXT, cover_url TEXT, artist_fans INTEGER, duration_sec INTEGER, release_date TEXT,
    album_title TEXT, source TEXT NOT NULL, analyzed_at TEXT NOT NULL);
  ALTER TABLE tracks ADD COLUMN preview_checked_at TEXT;
  ALTER TABLE tracks ADD COLUMN album_id INTEGER;
  ALTER TABLE tracks ADD COLUMN label TEXT;
  ALTER TABLE tracks ADD COLUMN genres TEXT;
  ALTER TABLE tracks ADD COLUMN release_checked_at TEXT;
  CREATE TABLE expanded_artists (deezer_artist_id INTEGER PRIMARY KEY, artist TEXT NOT NULL, expanded_at TEXT NOT NULL);
  CREATE TABLE artist_tags (artist_norm TEXT PRIMARY KEY, artist TEXT NOT NULL, tags TEXT, checked_at TEXT NOT NULL);
  CREATE TABLE artist_related (artist_id INTEGER NOT NULL, related_id INTEGER NOT NULL, PRIMARY KEY (artist_id, related_id));
  CREATE TABLE artist_related_checked (artist_id INTEGER PRIMARY KEY, checked_at TEXT NOT NULL, found INTEGER NOT NULL);
  CREATE TABLE invite_codes (code TEXT PRIMARY KEY, label TEXT NOT NULL, kind TEXT NOT NULL, created_by_device_id TEXT,
    created_at TEXT NOT NULL, redeemed_device_id TEXT, redeemed_name TEXT, redeemed_at TEXT);
  CREATE TABLE devices (device_id TEXT PRIMARY KEY, name TEXT NOT NULL, invite_code TEXT NOT NULL,
    invite_slots_total INTEGER NOT NULL DEFAULT 2, invite_slots_used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, pass TEXT);
  CREATE TABLE usage_events (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, event_type TEXT NOT NULL,
    detail TEXT, created_at TEXT NOT NULL);
  CREATE TABLE saved_tracks (device_id TEXT NOT NULL, item_id TEXT NOT NULL, data TEXT NOT NULL, saved_at TEXT NOT NULL,
    PRIMARY KEY (device_id, item_id));
  CREATE TABLE disliked_matches (device_id TEXT NOT NULL, vote_key TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (device_id, vote_key));
`);

const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const PV = "https://cdnt-preview.dzcdn.net/api/1/1/x.mp3";
// id, artist, title, bpm, pitch, mode, deezer_artist_id, preview?, fans, source, analyzed_at, label, genres, release_checked_at, preview_checked_at
const T = [
  [10, "Alpha", "Dark One", 128, 9, 0, 101, 1, 3000, "reccobeats", "2026-10-05T10:00:00.000Z", "Kompakt", "Electro|Techno", "2026-10-06T03:00:00.000Z", null],
  [15, "Iota", "Restamped", 120, 2, 1, 109, 0, null, "reccobeats", "2026-10-18T08:00:00.000Z", null, null, null, null],
  [20, "Beta", "Night Drive", 126, 9, 0, 102, 1, 20000, "reccobeats", "2026-10-05T12:00:00.000Z", "Kompakt", "Electro", "2026-10-13T03:00:00.000Z", null],
  [30, "Gamma", "Slow Thing", 100, 1, 1, 103, 0, 80000, "reccobeats", "2026-10-10T10:00:00.000Z", null, null, "2026-10-17T03:00:00.000Z", "2026-10-12T03:00:00.000Z"],
  [40, "Delta", "Peak Time", 130, 10, 0, 104, 1, 200000, "reccobeats", "2026-10-12T09:00:00.000Z", "Drumcode", "Techno|Dance", "2026-10-13T03:10:00.000Z", null],
  [50, "Epsilon", "Pop Song", 64, 0, 1, 105, 1, 900000, "reccobeats", "2026-10-13T09:00:00.000Z", "Sony", "Pop", "2026-10-14T03:00:00.000Z", null],
  [60, "Zeta", "Keyless Seed", 128, null, null, 106, 1, 1500, "reccobeats-audio", "2026-10-14T12:00:09.000Z", null, null, null, null],
  [70, "Eta", "Bpm Only", 140, null, null, 107, 1, 40000, "deezer-bpm", "2026-10-15T12:00:08.000Z", "Eta Records", "Electro", "2026-10-15T13:00:00.000Z", null],
  [80, "Delta", "Second Peak", 131, 10, 0, 104, 0, 200000, "reccobeats", "2026-10-16T09:00:00.000Z", "Drumcode", "Techno", "2026-10-17T03:00:00.000Z", "2026-10-17T03:00:00.000Z"],
];
const ins = db.prepare(`INSERT INTO tracks (id, artist, title, artist_norm, title_norm, bpm, pitch, mode, energy, isrc,
  deezer_artist_id, preview_url, artist_fans, source, analyzed_at, label, genres, release_checked_at, preview_checked_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0.5, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
for (const t of T) ins.run(t[0], t[1], t[2], norm(t[1]), norm(t[2]), t[3], t[4], t[5], "ISRC" + t[0], t[6], t[7] ? PV : null, t[8], t[9], t[10], t[11], t[12], t[13], t[14]);

db.prepare("INSERT INTO expanded_artists VALUES (?, ?, ?)").run(101, "Alpha", "2026-10-05T09:00:00.000Z");
db.prepare("INSERT INTO expanded_artists VALUES (?, ?, ?)").run(104, "Delta", "2026-10-12T08:00:00.000Z");
db.prepare("INSERT INTO artist_related VALUES (?, ?)").run(101, 102);
db.prepare("INSERT INTO artist_related VALUES (?, ?)").run(104, 105);
db.prepare("INSERT INTO artist_related_checked VALUES (?, ?, ?)").run(101, "2026-10-05T09:00:00.000Z", 1);
db.prepare("INSERT INTO artist_related_checked VALUES (?, ?, ?)").run(104, "2026-10-12T08:00:00.000Z", 1);
db.prepare("INSERT INTO artist_related_checked VALUES (?, ?, ?)").run(102, "2026-10-14T03:00:00.000Z", 0);
db.prepare("INSERT INTO artist_tags VALUES (?, ?, ?, ?)").run("alpha", "Alpha", "techno", "2026-10-13T05:00:00.000Z");

db.prepare("INSERT INTO devices (device_id, name, invite_code, created_at, last_seen_at, pass) VALUES (?, ?, ?, ?, ?, ?)").run("devA", "Kave", "KAVE11", "2026-09-20T10:00:00.000Z", "2026-10-14T09:01:05.000Z", "4826");
db.prepare("INSERT INTO devices (device_id, name, invite_code, created_at, last_seen_at, pass) VALUES (?, ?, ?, ?, ?, ?)").run("devB", "Rafan", "RAFAN22", "2026-10-13T10:00:00.000Z", "2026-10-18T10:03:00.000Z", "7351");

// Exactly the shape MatchVote.tsx sends: JSON.stringify({ q, artist, title }) and, for a reason, { ...base, reason }
const J = (q, artist, title, reason) => JSON.stringify(reason ? { q, artist, title, reason } : { q, artist, title });
const E = [
  ["devA", "search", "Alpha - Dark One", "2026-10-06T10:00:00.000Z"],
  ["devA", "search", "Alpha - Dark One", "2026-10-06T10:02:00.000Z"],
  ["devA", "dislike", J("Alpha - Dark One", "Beta", "Night Drive"), "2026-10-06T10:03:00.000Z"],
  ["devA", "dislike_reason", J("Alpha - Dark One", "Beta", "Night Drive", "Vibe"), "2026-10-06T10:03:05.000Z"],
  ["devA", "dislike", J("Alpha - Dark One", "Gamma", "Slow Thing"), "2026-10-07T09:00:00.000Z"],
  ["devA", "undislike", J("Alpha - Dark One", "Gamma", "Slow Thing"), "2026-10-07T09:00:10.000Z"],
  ["devA", "save", null, "2026-10-08T09:00:00.000Z"],
  ["devA", "search", "Delta - Peak Time", "2026-10-14T09:00:00.000Z"],
  ["devA", "dislike", J("Delta - Peak Time", "Epsilon", "Pop Song"), "2026-10-14T09:01:00.000Z"],
  ["devA", "dislike_reason", J("Delta - Peak Time", "Epsilon", "Pop Song", "Genre / scene"), "2026-10-14T09:01:05.000Z"],
  ["devB", "search", "zeta keyless seed", "2026-10-14T12:00:05.000Z"],
  ["devB", "search", "Eta - Bpm Only", "2026-10-15T12:00:03.000Z"],
  ["devB", "search", "Eta - Bpm Only", "2026-10-15T12:05:00.000Z"],
  ["devB", "dislike", J("Eta - Bpm Only", "Delta", "Peak Time"), "2026-10-15T12:06:00.000Z"],
  ["devB", "dislike_reason", J("Eta - Bpm Only", "Delta", "Peak Time", "Tempo"), "2026-10-15T12:06:05.000Z"],
  ["devB", "search", "Daft Nobody", "2026-10-16T10:00:00.000Z"],
  ["devB", "dislike", J("daft nob", "Delta", "Peak Time"), "2026-10-16T10:05:00.000Z"],
  ["test-xyz", "search", "Alpha - Dark One", "2026-10-16T11:00:00.000Z"],
  ["devB", "search", "Alpha - Dark One", "2026-10-17T10:00:00.000Z"],
  ["devB", "dislike", J("Alpha - Dark One", "Beta", "Night Drive"), "2026-10-17T10:01:00.000Z"],
  ["devB", "dislike_reason", J("Alpha - Dark One", "Beta", "Night Drive", "Vibe"), "2026-10-17T10:01:05.000Z"],
  ["devB", "save", null, "2026-10-18T10:00:00.000Z"],
  ["devB", "like", J("Beta - Night Drive", "Alpha", "Dark One"), "2026-10-18T10:00:00.000Z"],
  ["devB", "play", null, "2026-10-18T10:01:00.000Z"],
  ["devB", "play", null, "2026-10-18T10:02:00.000Z"],
  ["devB", "play", null, "2026-10-18T10:03:00.000Z"],
];
const ie = db.prepare("INSERT INTO usage_events (device_id, event_type, detail, created_at) VALUES (?, ?, ?, ?)");
for (const e of E) ie.run(...e);

const is = db.prepare("INSERT INTO saved_tracks VALUES (?, ?, ?, ?)");
const item = (id, artist, title, bpm, q, at) => JSON.stringify({ id, artist, title, bpm, savedAt: at, savedFromQuery: q });
is.run("devA", "db-20", item("db-20", "Beta", "Night Drive", 126, "Alpha - Dark One", "2026-10-08T09:00:00.000Z"), "2026-10-08T09:00:00.000Z");
is.run("devB", "db-10", item("db-10", "Alpha", "Dark One", 128, "Beta - Night Drive", "2026-10-18T10:00:00.000Z"), "2026-10-18T10:00:00.000Z");
is.run("devB", "db-40", item("db-40", "Delta", "Peak Time", 130, "Delta - Peak Time", "2026-10-18T10:00:30.000Z"), "2026-10-18T10:00:30.000Z");
db.close();
console.log("built", P);
