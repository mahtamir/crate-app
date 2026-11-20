// Permanent local store of every analyzed track. Checked before any API call;
// matching runs against it, so it grows with every search.
import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";
import { normalize, normalizeTitle, queryMatchesTrack } from "./normalize";
import { sourceRank } from "./adapters";
import { AnalysisSource, AnalyzedTrack, AudioFeatures, TrackIdentity } from "./types";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS tracks (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    artist           TEXT NOT NULL,
    title            TEXT NOT NULL,
    artist_norm      TEXT NOT NULL,
    title_norm       TEXT NOT NULL,
    bpm              REAL NOT NULL,
    pitch            INTEGER,
    mode             INTEGER,
    energy           REAL,
    danceability     REAL,
    instrumentalness REAL,
    valence          REAL,
    acousticness     REAL,
    loudness         REAL,
    isrc             TEXT UNIQUE,
    deezer_id        INTEGER UNIQUE,
    deezer_artist_id INTEGER,
    reccobeats_id    TEXT,
    spotify_id       TEXT,
    preview_url      TEXT,
    cover_url        TEXT,
    artist_fans      INTEGER,
    duration_sec     INTEGER,
    release_date     TEXT,
    album_title      TEXT,
    source           TEXT NOT NULL,
    analyzed_at      TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tracks_artist_title ON tracks (artist_norm, title_norm);
  CREATE INDEX IF NOT EXISTS tracks_bpm ON tracks (bpm);
  CREATE TABLE IF NOT EXISTS expanded_artists (
    deezer_artist_id INTEGER PRIMARY KEY,
    artist           TEXT NOT NULL,
    expanded_at      TEXT NOT NULL
  );
  -- What MusicBrainz says about a label (see engine/labelinfo.ts). One row per label name, written only by the lookup job.
  -- status: found | none | ambiguous | conflict | error. Only 'found' rows are ever shown.
  CREATE TABLE IF NOT EXISTS label_info (
    label_key  TEXT PRIMARY KEY,
    label      TEXT NOT NULL,
    status     TEXT NOT NULL,
    mbid       TEXT,
    mb_name    TEXT,
    place      TEXT,
    since      INTEGER,
    tags       TEXT,
    score      INTEGER,
    note       TEXT,
    fetched_at TEXT NOT NULL
  );
  -- What Discogs' monthly data dump (CC0) says a label sounds like: its commonest styles over its whole catalogue (see engine/labelstyle.ts).
  -- One row per label name, written only by \`npm run labelstyle -- ... --write\`. status: found | none | ambiguous. Nothing in the app reads it yet.
  CREATE TABLE IF NOT EXISTS label_style (
    label_key    TEXT PRIMARY KEY,
    label        TEXT NOT NULL,
    status       TEXT NOT NULL,
    discogs_id   INTEGER,
    discogs_name TEXT,
    releases     INTEGER,
    overlap      INTEGER,
    styles       TEXT,
    genres       TEXT,
    year_from    INTEGER,
    year_to      INTEGER,
    note         TEXT,
    confidence   TEXT,
    country      TEXT,
    source       TEXT NOT NULL,
    fetched_at   TEXT NOT NULL
  );
  -- CRATE_NEW_HOME / Artists Crate Found: a hand-picked pool, not an algorithm guessing at
  -- "recent" - the home door shows up to 10 of these, reshuffled once a day (dailyArtistPicks).
  CREATE TABLE IF NOT EXISTS curated_artists (
    artist   TEXT PRIMARY KEY,
    added_at TEXT NOT NULL
  );
  -- CRATE_NEW_HOME / Mahta's Pick: a single row, whenever she sets one. No schedule - set it
  -- whenever, replace it whenever, or let it expire on its own. getDailyPick() returns null past
  -- 24h so a slot nobody touched in a while just quietly stops showing instead of going stale.
  CREATE TABLE IF NOT EXISTS daily_pick (
    id       INTEGER PRIMARY KEY CHECK (id = 1),
    track_id INTEGER NOT NULL,
    note     TEXT,
    set_at   TEXT NOT NULL
  );
`);
// Migration for databases created before album_title existed - CREATE TABLE IF NOT EXISTS above
// is a no-op on an already-existing table, so an older table needs the column added by hand.
try { db.exec("ALTER TABLE tracks ADD COLUMN album_title TEXT"); } catch { /* already has it */ }
// Set when a preview lookup came back empty, so the backfill skips that row next time round.
try { db.exec("ALTER TABLE tracks ADD COLUMN preview_checked_at TEXT"); } catch { /* already has it */ }
// The release a track came out on. A label is a scene in a way a genre tag is not - "Electro" covers
// both dark wave and peak-time techno, "Cold Transmission" covers one of them - so the label is the
// scene signal and the genres are a weak fallback. Deezer keeps both on the album, not the track,
// hence album_id: with it a lookup costs one call instead of two.
try { db.exec("ALTER TABLE tracks ADD COLUMN album_id INTEGER"); } catch { /* already has it */ }
try { db.exec("ALTER TABLE tracks ADD COLUMN label TEXT"); } catch { /* already has it */ }
try { db.exec("ALTER TABLE tracks ADD COLUMN genres TEXT"); } catch { /* already has it */ }
// label_style gained a confidence column (strong / weak) before it was ever filled; a copy made in between needs it added by hand.
try { db.exec("ALTER TABLE label_style ADD COLUMN confidence TEXT"); } catch { /* already has it */ }
try { db.exec("ALTER TABLE label_style ADD COLUMN country TEXT"); } catch { /* already has it */ }
try { db.exec("ALTER TABLE tracks ADD COLUMN release_checked_at TEXT"); } catch { /* already has it */ }

// What MusicBrainz says an artist plays, keyed by the same normalized name used everywhere else.
// Deezer leaves the genre blank on about a third of the library, and a track with no genre is one
// the guard cannot refuse - this is the second opinion that fills those blanks. Kept per artist in
// its own table rather than copied onto every track: it is answered once and read constantly.
// A row with empty tags means "asked, MusicBrainz had nothing", so the fetch never asks twice.
db.exec(`
  CREATE TABLE IF NOT EXISTS artist_tags (
    artist_norm TEXT PRIMARY KEY,
    artist      TEXT NOT NULL,
    tags        TEXT,
    checked_at  TEXT NOT NULL
  )
`);

// What each track sounds like (engine/sound.ts): one float16 vector per track, filled in by
// scripts/soundimport.ts from an analysis done off the server. Empty until then, and an empty table
// changes nothing - the re-rank falls back to today's order for any track it has no row for.
db.exec(`
  CREATE TABLE IF NOT EXISTS track_sound (
    track_id INTEGER PRIMARY KEY,
    dim      INTEGER NOT NULL,
    vec      BLOB NOT NULL
  )
`);

/** The stored sound vectors for these tracks, as raw bytes. Tracks with none are simply absent. */
export function soundVectors(trackIds: number[]): Map<number, Uint8Array> {
  const out = new Map<number, Uint8Array>();
  if (trackIds.length === 0) return out;
  const marks = trackIds.map(() => "?").join(",");
  const rows = db.prepare(`SELECT track_id, vec FROM track_sound WHERE track_id IN (${marks})`).all(...trackIds) as { track_id: number; vec: Uint8Array }[];
  for (const r of rows) out.set(r.track_id, r.vec);
  return out;
}

/** Stores (or replaces) sound vectors, all or nothing. Returns how many rows were written. */
export function saveSoundVectors(rows: { trackId: number; dim: number; vec: Uint8Array }[]): number {
  const ins = db.prepare("INSERT OR REPLACE INTO track_sound (track_id, dim, vec) VALUES (?, ?, ?)");
  db.exec("BEGIN");
  try {
    for (const r of rows) ins.run(r.trackId, r.dim, r.vec);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return rows.length;
}

/** How much of the playable library has a sound vector - the share the re-rank can speak for. */
export function soundCoverage(): { playable: number; withSound: number } {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return {
    playable: one("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''"),
    withSound: one("SELECT COUNT(*) AS n FROM track_sound s JOIN tracks t ON t.id = s.track_id WHERE t.preview_url IS NOT NULL AND t.preview_url != ''"),
  };
}

function rowToTrack(r: any): AnalyzedTrack {
  return {
    id: r.id,
    artist: r.artist,
    title: r.title,
    bpm: r.bpm,
    pitch: r.pitch,
    mode: r.mode,
    energy: r.energy,
    danceability: r.danceability,
    instrumentalness: r.instrumentalness,
    valence: r.valence,
    acousticness: r.acousticness,
    loudness: r.loudness,
    isrc: r.isrc,
    deezerId: r.deezer_id,
    deezerArtistId: r.deezer_artist_id,
    reccobeatsId: r.reccobeats_id,
    spotifyId: r.spotify_id,
    previewUrl: r.preview_url,
    coverUrl: r.cover_url,
    artistFans: r.artist_fans,
    durationSec: r.duration_sec,
    releaseDate: r.release_date,
    albumTitle: r.album_title,
    albumId: r.album_id ?? null,
    label: r.label ?? null,
    genres: r.genres ? String(r.genres).split("|").filter(Boolean) : [],
    source: r.source as AnalysisSource,
    analyzedAt: r.analyzed_at,
    releaseCheckedAt: r.release_checked_at ?? null,
  };
}

export function findByIsrc(isrc: string): AnalyzedTrack | null {
  const r = db.prepare("SELECT * FROM tracks WHERE isrc = ?").get(isrc.toUpperCase());
  return r ? rowToTrack(r) : null;
}

/** A stored track by its own row id - what the `db-<id>` the front end carries refers to. */
export function findByDbId(id: number): AnalyzedTrack | null {
  const r = db.prepare("SELECT * FROM tracks WHERE id = ?").get(id);
  return r ? rowToTrack(r) : null;
}

/** The record label of each of these tracks, by database id; ids with no label are left out. Read-only. */
export function labelsByTrackIds(ids: number[]): Map<number, string> {
  const out = new Map<number, string>();
  const unique = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const rows = db.prepare(`SELECT id, TRIM(label) AS label FROM tracks WHERE id IN (${chunk.map(() => "?").join(",")}) AND label IS NOT NULL AND TRIM(label) != ''`).all(...chunk) as { id: number; label: string }[];
    for (const r of rows) out.set(r.id, r.label);
  }
  return out;
}

export function findByDeezerId(deezerId: number): AnalyzedTrack | null {
  const r = db.prepare("SELECT * FROM tracks WHERE deezer_id = ?").get(deezerId);
  return r ? rowToTrack(r) : null;
}

function findExisting(identity: TrackIdentity): AnalyzedTrack | null {
  if (identity.isrc) {
    const hit = findByIsrc(identity.isrc);
    if (hit) return hit;
  }
  if (identity.deezerId) {
    const hit = findByDeezerId(identity.deezerId);
    if (hit) return hit;
  }
  const r = db
    .prepare("SELECT * FROM tracks WHERE artist_norm = ? AND title_norm = ?")
    .get(normalize(identity.artist), normalizeTitle(identity.title));
  return r ? rowToTrack(r) : null;
}

/** Finds a stored track that a free-text search query refers to. */
/**
 * Finds a track from one of its preview links, live or long dead. Deezer re-signs a preview on every
 * lookup - the query string carries an expiry - but the path is the file's own hash and never moves,
 * so the path is what identifies the track. This is how a saved track whose stored link expired hours
 * ago can be traced back to its row and handed a fresh link.
 */
export function findByPreviewPath(path: string): AnalyzedTrack | null {
  if (!path) return null;
  const r = db.prepare("SELECT * FROM tracks WHERE preview_url LIKE ? LIMIT 1").get(`%${path}%`);
  return r ? rowToTrack(r) : null;
}

export function findByQuery(query: string): AnalyzedTrack | null {
  const q = normalize(query);
  const qWords = q.split(" ").filter((w) => w.length > 1);
  if (qWords.length === 0) return null;
  // Narrow with SQL on the longest query word, then apply the strict matcher.
  const longest = qWords.reduce((a, b) => (b.length > a.length ? b : a));
  const rows = db
    .prepare("SELECT * FROM tracks WHERE artist_norm LIKE ? OR title_norm LIKE ?")
    .all(`%${longest}%`, `%${longest}%`);
  const hits = rows.map(rowToTrack).filter((t) => queryMatchesTrack(query, t.artist, t.title));
  if (hits.length === 0) return null;
  // Prefer an exact full-title match over a partial one, then the richest analysis.
  hits.sort((a, b) => {
    const aExact = q.endsWith(normalizeTitle(a.title)) || q.startsWith(normalizeTitle(a.title)) ? 1 : 0;
    const bExact = q.endsWith(normalizeTitle(b.title)) || q.startsWith(normalizeTitle(b.title)) ? 1 : 0;
    return bExact - aExact || sourceRank(b.source) - sourceRank(a.source);
  });
  return hits[0];
}

/**
 * Stores an analysis. If the track is already stored, metadata (preview, cover, fan count) is refreshed,
 * but measurements are only replaced by a strictly better source. ReccoBeats sometimes holds two
 * different analyses of the same recording (e.g. "Strings Of Life": 122 and 128 BPM), and the stored
 * value must not flip between them from one search to the next.
 */
export function saveTrack(identity: TrackIdentity, features: AudioFeatures, source: AnalysisSource): AnalyzedTrack {
  const existing = findExisting(identity);
  const now = new Date().toISOString();

  if (existing) {
    const replaceFeatures = sourceRank(source) > sourceRank(existing.source);
    const f = replaceFeatures ? features : existing;
    db.prepare(`
      UPDATE tracks SET
        bpm = ?, pitch = ?, mode = ?, energy = ?, danceability = ?, instrumentalness = ?, valence = ?,
        acousticness = ?, loudness = ?, source = ?, analyzed_at = ?,
        isrc = COALESCE(isrc, ?), deezer_id = COALESCE(deezer_id, ?), deezer_artist_id = COALESCE(?, deezer_artist_id),
        reccobeats_id = COALESCE(?, reccobeats_id), spotify_id = COALESCE(?, spotify_id),
        preview_url = COALESCE(?, preview_url), cover_url = COALESCE(?, cover_url),
        artist_fans = COALESCE(?, artist_fans), duration_sec = COALESCE(duration_sec, ?),
        release_date = COALESCE(release_date, ?), album_title = COALESCE(album_title, ?)
      WHERE id = ?
    `).run(
      f.bpm, f.pitch, f.mode, f.energy, f.danceability, f.instrumentalness, f.valence,
      f.acousticness, f.loudness,
      replaceFeatures ? source : existing.source, replaceFeatures ? now : existing.analyzedAt,
      identity.isrc?.toUpperCase() ?? null, identity.deezerId, identity.deezerArtistId,
      identity.reccobeatsId, identity.spotifyId,
      identity.previewUrl, identity.coverUrl,
      identity.artistFans, identity.durationSec,
      identity.releaseDate, identity.albumTitle,
      existing.id,
    );
    return rowToTrack(db.prepare("SELECT * FROM tracks WHERE id = ?").get(existing.id));
  }

  const result = db.prepare(`
    INSERT INTO tracks (
      artist, title, artist_norm, title_norm, bpm, pitch, mode, energy, danceability, instrumentalness,
      valence, acousticness, loudness, isrc, deezer_id, deezer_artist_id, reccobeats_id, spotify_id,
      preview_url, cover_url, artist_fans, duration_sec, release_date, album_title, album_id, source, analyzed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    identity.artist, identity.title, normalize(identity.artist), normalizeTitle(identity.title),
    features.bpm, features.pitch, features.mode, features.energy, features.danceability, features.instrumentalness,
    features.valence, features.acousticness, features.loudness,
    identity.isrc?.toUpperCase() ?? null, identity.deezerId, identity.deezerArtistId, identity.reccobeatsId, identity.spotifyId,
    identity.previewUrl, identity.coverUrl, identity.artistFans, identity.durationSec, identity.releaseDate, identity.albumTitle,
    identity.albumId,
    source, now,
  );
  return rowToTrack(db.prepare("SELECT * FROM tracks WHERE id = ?").get(Number(result.lastInsertRowid)));
}

/** Tracks with no label looked up yet. Ones whose album id is known are done first: one call, not two. */
export function tracksMissingRelease(limit: number): AnalyzedTrack[] {
  const rows = db
    .prepare(`
      SELECT * FROM tracks
      WHERE label IS NULL AND release_checked_at IS NULL AND (album_id IS NOT NULL OR isrc IS NOT NULL)
      ORDER BY (album_id IS NULL), id ASC LIMIT ?
    `)
    .all(limit);
  return rows.map(rowToTrack);
}

/** The first-named artist of a credit, as the cards show it: "Charlie, Delta" -> "Charlie". */
function firstCredit(artist: string): string {
  return (artist.split(",")[0] ?? "").trim() || artist.trim();
}

/**
 * Everyone credited on a track: "Fadi Mohem, Rodhad" is two people. Each as { key, name } where key is the name compared the way every
 * name here is (case, accents and punctuation ignored). A credit with nothing in it counts as one name, the whole string.
 */
function credits(artist: string): { key: string; name: string }[] {
  const out: { key: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const part of artist.split(",")) {
    const name = part.trim();
    const key = name ? normalize(name) : "";
    if (key && !seen.has(key)) { seen.add(key); out.push({ key, name }); }
  }
  if (out.length === 0) { const key = normalize(artist); out.push({ key: key || artist.trim().toLowerCase(), name: artist.trim() }); }
  return out;
}

/**
 * WHO IS "AN ARTIST" ON THE LABEL AND ARTIST PAGES: a NAME, anyone credited on a track, compared case/accent/punctuation-blind. Two earlier
 * rules were wrong on live data. Keying on Deezer's artist id listed one artist twice (two profiles). Keying on the first-named artist
 * folded a whole roster into one entry, because on a label like WSNWG every track credits the label owner and carries HIS Deezer id.
 * Two different artists who share a name are merged by this rule; in a curated library that is far rarer than the problems above.
 */

/**
 * Whose Deezer profile is each id? A track's deezer_artist_id is the profile of the track's MAIN artist, which is often a co-credited name
 * (the label owner), not the artist a row is being counted for. The owner of an id is the name credited on at least 80% of the tracks that
 * carry it, library-wide (more than one name when every one of those tracks credits both). A fan count may only be used for an artist
 * if that artist owns the profile it came from; otherwise it is some other person's popularity and the answer is "not known".
 */
function profileOwners(ids: number[]): Map<number, Set<string>> {
  const owners = new Map<number, Set<string>>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 500) {
    const chunk = unique.slice(i, i + 500);
    const rows = db.prepare(`SELECT deezer_artist_id AS aid, artist FROM tracks WHERE deezer_artist_id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as { aid: number; artist: string }[];
    const per = new Map<number, { n: number; names: Map<string, number> }>();
    for (const r of rows) {
      let e = per.get(r.aid); if (!e) { e = { n: 0, names: new Map() }; per.set(r.aid, e); }
      e.n++;
      for (const c of credits(r.artist)) e.names.set(c.key, (e.names.get(c.key) ?? 0) + 1);
    }
    for (const [aid, e] of per) owners.set(aid, new Set([...e.names.entries()].filter(([, c]) => c >= 0.8 * e.n).map(([k]) => k)));
  }
  return owners;
}

export interface LabelArtist {
  /** As the app shows it (the commonest spelling of the name). */
  name: string;
  /** Deezer fans, from a profile this artist actually owns (see profileOwners). null when never looked up or only a co-credit's profile is known. */
  fans: number | null;
  /** Newest release date among their tracks on this label, YYYY-MM-DD. null when no usable date is stored. */
  latest: string | null;
  /** Playable tracks on this label that credit them. */
  tracks: number;
  /** A cover from one of their tracks on this label, for the artist row's avatar. null when none has one on file. */
  cover: string | null;
}
/** What the library itself says about a label's music. Computed, never written by hand, for every label. */
export interface LabelFacts {
  /** Deezer's genre tags on the label's releases, the commonest first (at most 3, each on at least a fifth of the tagged tracks). Coarse. */
  genres: string[];
  /** The tempo the middle half of its tracks sit in, or min and max when there are fewer than 8. null with no tracks. */
  bpmLow: number | null;
  bpmHigh: number | null;
  /** First and last release year among tracks with a usable date. */
  fromYear: number | null;
  toYear: number | null;
}
export interface LabelPage {
  artists: LabelArtist[];
  totalArtists: number;
  totalTracks: number;
  facts: LabelFacts;
  /** A cover from one of the label's own tracks, for the label page's header image. null when none has one on file. */
  cover: string | null;
}
/** An artist list longer than this is cut (the totals still say the truth). The biggest label in the live library is ~470 tracks. */
export const LABEL_ARTIST_CAP = 600;

const validDate = (d: string | null | undefined): string | null => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= "1900-01-01" ? d : null);

/**
 * The artists credited on PLAYABLE tracks of a label, from what Crate holds - not the label's full catalogue, plus facts about its music.
 * The label is compared exactly (spaces at either end ignored, case matters), which is how the app sends it. One entry per name (see
 * above); a track with three credits counts for all three. Newest release first; ties by name. Read-only.
 */
export function labelArtists(label: string): LabelPage {
  const empty: LabelFacts = { genres: [], bpmLow: null, bpmHigh: null, fromYear: null, toYear: null };
  const name = label.trim();
  if (!name) return { artists: [], totalArtists: 0, totalTracks: 0, facts: empty, cover: null };
  const rows = db.prepare(
    `SELECT artist, deezer_artist_id AS aid, artist_fans AS fans, release_date AS rd, bpm, genres, cover_url AS cover
     FROM tracks WHERE TRIM(label) = ? AND preview_url IS NOT NULL AND preview_url != ''`
  ).all(name) as { artist: string; aid: number | null; fans: number | null; rd: string | null; bpm: number; genres: string | null; cover: string | null }[];
  const owners = profileOwners(rows.map((r) => r.aid).filter((x): x is number => x !== null));
  const groups = new Map<string, { names: Map<string, number>; fans: number | null; latest: string | null; tracks: number; cover: string | null }>();
  const genreCount = new Map<string, number>();
  let tagged = 0;
  let labelCover: string | null = null;
  const bpms: number[] = []; let fromYear: number | null = null, toYear: number | null = null;
  for (const r of rows) {
    if (!labelCover && r.cover) labelCover = r.cover;
    const d = validDate(r.rd);
    for (const c of credits(r.artist)) {
      let g = groups.get(c.key);
      if (!g) { g = { names: new Map(), fans: null, latest: null, tracks: 0, cover: null }; groups.set(c.key, g); }
      g.names.set(c.name, (g.names.get(c.name) ?? 0) + 1);
      if (typeof r.fans === "number" && r.aid !== null && owners.get(r.aid)?.has(c.key) && (g.fans === null || r.fans > g.fans)) g.fans = r.fans;
      if (d && (g.latest === null || d > g.latest)) g.latest = d;
      if (!g.cover && r.cover) g.cover = r.cover;
      g.tracks++;
    }
    if (typeof r.bpm === "number" && r.bpm > 0) bpms.push(r.bpm);
    if (d) { const y = Number(d.slice(0, 4)); if (fromYear === null || y < fromYear) fromYear = y; if (toYear === null || y > toYear) toYear = y; }
    const tags = (r.genres ?? "").split("|").map((t) => t.trim()).filter(Boolean);
    if (tags.length) tagged++;
    for (const t of new Set(tags)) genreCount.set(t, (genreCount.get(t) ?? 0) + 1);
  }
  const all: LabelArtist[] = [...groups.values()].map((g) => ({
    name: [...g.names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
    fans: g.fans, latest: g.latest, tracks: g.tracks, cover: g.cover,
  }));
  all.sort((a, b) => (a.latest === b.latest ? 0 : a.latest === null ? 1 : b.latest === null ? -1 : a.latest < b.latest ? 1 : -1) || a.name.localeCompare(b.name));
  const sorted = [...bpms].sort((x, y) => x - y);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const facts: LabelFacts = {
    genres: [...genreCount.entries()].filter(([, c]) => tagged > 0 && c >= Math.max(1, Math.ceil(tagged * 0.2))).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([g]) => g),
    bpmLow: sorted.length === 0 ? null : Math.round(sorted.length >= 8 ? at(0.25) : sorted[0]),
    bpmHigh: sorted.length === 0 ? null : Math.round(sorted.length >= 8 ? at(0.75) : sorted[sorted.length - 1]),
    fromYear, toYear,
  };
  return { artists: all.slice(0, LABEL_ARTIST_CAP), totalArtists: all.length, totalTracks: rows.length, facts, cover: labelCover };
}

export interface ArtistPage {
  /** As the app shows it (the commonest spelling of the name). */
  name: string;
  /** Deezer fans from a profile this artist owns; null when only a co-credit's profile is known. */
  fans: number | null;
  /** Labels their playable tracks here came out on, most tracks first. */
  labels: { name: string; tracks: number }[];
  /** Their playable tracks, newest release first (unknown dates last), then by title. At most ARTIST_TRACK_CAP. */
  tracks: AnalyzedTrack[];
  /** How many playable tracks credit them here in all (may be more than `tracks`). */
  totalTracks: number;
  /** The Deezer profile this artist owns (the one most of their tracks sit under), so their whole catalogue can be asked for; null when only co-credit profiles are known. */
  deezerArtistId: number | null;
  /** MusicBrainz tags on this artist (npm run tags), most specific scene info Crate holds on them.
   *  Empty when never asked or MusicBrainz had nothing - about half of artists, see artist_tags. */
  tags: string[];
}
export const ARTIST_TRACK_CAP = 300;

/**
 * One artist's page, from what Crate holds - not their full catalogue. The artist is a NAME: found by `name`, or from any one of their
 * tracks (`trackId`: the first-named artist of that track, which is what a card shows), or from a Deezer artist id (`artistId`, for older
 * callers: the first-named artist of one of that profile's tracks). Every playable track that CREDITS that name is on the page, as first
 * or later name, whichever Deezer profile it came in under. Read-only. null when nobody by that name is in the library.
 */
export function artistPage(by: { name?: string; trackId?: number; artistId?: number }): ArtistPage | null {
  let who: string | null = by.name?.trim() || null;
  if (!who && by.trackId !== undefined) {
    const t = db.prepare("SELECT artist FROM tracks WHERE id = ?").get(by.trackId) as { artist: string } | undefined;
    who = t ? firstCredit(t.artist) : null;
  }
  if (!who && by.artistId !== undefined) {
    const t = db.prepare("SELECT artist FROM tracks WHERE deezer_artist_id = ? LIMIT 1").get(by.artistId) as { artist: string } | undefined;
    who = t ? firstCredit(t.artist) : null;
  }
  const key = who ? normalize(who) : "";
  if (!key) return null;
  const rows = (db.prepare(
    "SELECT * FROM tracks WHERE artist_norm LIKE ? AND preview_url IS NOT NULL AND preview_url != ''"
  ).all(`%${key.replace(/[%_]/g, "")}%`) as any[]).filter((r) => credits(r.artist).some((c) => c.key === key));
  if (rows.length === 0) return null;
  const owners = profileOwners(rows.map((r) => r.deezer_artist_id).filter((x): x is number => typeof x === "number"));
  const tracks = rows.map(rowToTrack);
  const names = new Map<string, number>();
  const labels = new Map<string, number>();
  const profiles = new Map<number, number>();
  let fans: number | null = null;
  for (const t of tracks) {
    // Deezer files a track under its MAIN artist, who is the first name credited. A name that only appears after a comma is a guest on that profile, not its
    // owner - asking Deezer for that profile's songs would put someone else's catalogue on this artist's page.
    if (t.deezerArtistId !== null && credits(t.artist)[0]?.key === key) profiles.set(t.deezerArtistId, (profiles.get(t.deezerArtistId) ?? 0) + 1);
    const me = credits(t.artist).find((c) => c.key === key)!;
    names.set(me.name, (names.get(me.name) ?? 0) + 1);
    if (typeof t.artistFans === "number" && t.deezerArtistId !== null && owners.get(t.deezerArtistId)?.has(key) && (fans === null || t.artistFans > fans)) fans = t.artistFans;
    const l = (t.label ?? "").trim();
    if (l) labels.set(l, (labels.get(l) ?? 0) + 1);
  }
  tracks.sort((a, b) => {
    const da = validDate(a.releaseDate), dbb = validDate(b.releaseDate);
    if (da !== dbb) return da === null ? 1 : dbb === null ? -1 : da < dbb ? 1 : -1;
    return a.title.localeCompare(b.title);
  });
  const tagStr = artistTagMap().get(key);
  return {
    name: [...names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
    fans,
    labels: [...labels.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, tracks]) => ({ name, tracks })),
    tracks: tracks.slice(0, ARTIST_TRACK_CAP),
    totalTracks: tracks.length,
    deezerArtistId: [...profiles.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null,
    tags: tagStr ? tagStr.split("|").map((t) => t.trim()).filter(Boolean) : [],
  };
}

export interface LabelInfoRow {
  label: string; status: "found" | "none" | "ambiguous" | "conflict" | "error";
  mbid: string | null; mbName: string | null; place: string | null; since: number | null; tags: string[]; score: number | null; note: string | null;
}

/** Labels worth asking about, biggest first, with the first release year Crate holds for each (a sanity check on the answer). Read-only. */
export function labelsForLookup(minTracks: number): { label: string; tracks: number; firstYear: number | null }[] {
  const rows = db.prepare(
    `SELECT TRIM(label) AS label, COUNT(*) AS n,
            MIN(CASE WHEN release_date >= '1900-01-01' AND release_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN CAST(substr(release_date, 1, 4) AS INTEGER) END) AS y
     FROM tracks WHERE label IS NOT NULL AND TRIM(label) != '' AND preview_url IS NOT NULL AND preview_url != ''
     GROUP BY TRIM(label) HAVING n >= ? ORDER BY n DESC`
  ).all(minTracks) as { label: string; n: number; y: number | null }[];
  const best = new Map<string, { label: string; tracks: number; firstYear: number | null }>();
  for (const r of rows) { const k = normalize(r.label); if (k && !best.has(k)) best.set(k, { label: r.label, tracks: r.n, firstYear: r.y }); }   // biggest spelling first
  return [...best.values()];
}

/** Label names already asked about, with their status and when. */
export function labelInfoKnown(): Map<string, { status: string; fetchedAt: string }> {
  const out = new Map<string, { status: string; fetchedAt: string }>();
  for (const r of db.prepare("SELECT label_key AS k, status, fetched_at AS f FROM label_info").all() as { k: string; status: string; f: string }[]) out.set(r.k, { status: r.status, fetchedAt: r.f });
  return out;
}

export function labelInfoPut(row: LabelInfoRow, now = new Date()): void {
  db.prepare(
    `INSERT OR REPLACE INTO label_info (label_key, label, status, mbid, mb_name, place, since, tags, score, note, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(normalize(row.label), row.label, row.status, row.mbid, row.mbName, row.place, row.since, row.tags.length ? row.tags.join("|") : null, row.score, row.note, now.toISOString());
}

/** What is known about a label to SHOW: only a row that passed every check, and only if it has something to say. null otherwise. */
export function labelInfoGet(label: string): { place: string | null; since: number | null; tags: string[] } | null {
  const r = db.prepare("SELECT place, since, tags FROM label_info WHERE label_key = ? AND status = 'found'").get(normalize(label)) as { place: string | null; since: number | null; tags: string | null } | undefined;
  if (!r || (r.place === null && r.since === null)) return null;
  return { place: r.place, since: r.since, tags: r.tags ? r.tags.split("|").filter(Boolean) : [] };
}

/**
 * Every label with enough playable tracks, with who is credited on it - what engine/labelstyle.ts needs to tell a label from its namesakes.
 * One entry per label name (case, accents and punctuation ignored, biggest spelling kept). Read-only.
 */
export function labelsForStyleMatch(minTracks: number): { label: string; tracks: number; artists: string[] }[] {
  const rows = db.prepare(
    `SELECT TRIM(label) AS label, artist FROM tracks
     WHERE label IS NOT NULL AND TRIM(label) != '' AND preview_url IS NOT NULL AND preview_url != ''`
  ).all() as { label: string; artist: string }[];
  const groups = new Map<string, { spellings: Map<string, number>; tracks: number; artists: Map<string, string> }>();
  for (const r of rows) {
    const k = normalize(r.label);
    if (!k) continue;
    let g = groups.get(k);
    if (!g) { g = { spellings: new Map(), tracks: 0, artists: new Map() }; groups.set(k, g); }
    g.spellings.set(r.label, (g.spellings.get(r.label) ?? 0) + 1);
    g.tracks++;
    for (const c of credits(r.artist)) if (!g.artists.has(c.key)) g.artists.set(c.key, c.name);
  }
  return [...groups.values()].filter((g) => g.tracks >= minTracks).map((g) => ({
    label: [...g.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
    tracks: g.tracks,
    artists: [...g.artists.values()],
  })).sort((a, b) => b.tracks - a.tracks || a.label.localeCompare(b.label));
}

export interface LabelStyleRow {
  label: string; status: "found" | "none" | "ambiguous";
  discogsId: number | null; discogsName: string | null; releases: number | null; overlap: number | null;
  styles: [string, number][]; genres: [string, number][]; yearFrom: number | null; yearTo: number | null; note: string | null;
  /** 'strong' = two or more shared artists, or one on 3+ of the label's releases; 'weak' = one artist on 1-2 releases. null for none/ambiguous. */
  confidence: "strong" | "weak" | null;
  /** The label's home country as best Discogs' release countries show it (see engine/labelstyle.ts pickCountry); null when not clear. */
  country: string | null;
}
const packPairs = (p: [string, number][]) => (p.length ? p.map(([n, c]) => `${n.replace(/[|:]/g, " ")}:${c}`).join("|") : null);
const unpackPairs = (s: string | null): [string, number][] => (s ? s.split("|").map((x) => { const i = x.lastIndexOf(":"); return [x.slice(0, i), Number(x.slice(i + 1))] as [string, number]; }) : []);

export function labelStylePut(row: LabelStyleRow, source: string, now = new Date()): void {
  db.prepare(
    `INSERT OR REPLACE INTO label_style (label_key, label, status, discogs_id, discogs_name, releases, overlap, styles, genres, year_from, year_to, note, confidence, country, source, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(normalize(row.label), row.label, row.status, row.discogsId, row.discogsName, row.releases, row.overlap, packPairs(row.styles), packPairs(row.genres), row.yearFrom, row.yearTo, row.note, row.confidence, row.country, source, now.toISOString());
}

/** What is known about a label's styles to SHOW: only a 'found' row. null otherwise. */
export function labelStyleGet(label: string): { styles: [string, number][]; genres: [string, number][]; releases: number | null; confidence: "strong" | "weak" | null; country: string | null } | null {
  const r = db.prepare("SELECT styles, genres, releases, confidence, country FROM label_style WHERE label_key = ? AND status = 'found'").get(normalize(label)) as { styles: string | null; genres: string | null; releases: number | null; confidence: string | null; country: string | null } | undefined;
  if (!r) return null;
  return { styles: unpackPairs(r.styles), genres: unpackPairs(r.genres), releases: r.releases, confidence: r.confidence === "strong" || r.confidence === "weak" ? r.confidence : null, country: r.country };
}

/**
 * Everything the Label Hunting list needs, one entry per label (case, accents and punctuation ignored, biggest spelling kept): how many playable
 * tracks, how many different artists are credited on them, and what label_style knows (only 'found' rows). Read-only. See engine/labelBrowse.ts.
 */
export function labelBrowseInputs(minTracks: number): { label: string; tracks: number; artists: number; style: { styles: [string, number][]; confidence: "strong" | "weak" | null; country: string | null } | null }[] {
  const rows = db.prepare(
    `SELECT TRIM(label) AS label, artist FROM tracks
     WHERE label IS NOT NULL AND TRIM(label) != '' AND preview_url IS NOT NULL AND preview_url != ''`
  ).all() as { label: string; artist: string }[];
  const groups = new Map<string, { spellings: Map<string, number>; tracks: number; artists: Set<string> }>();
  for (const r of rows) {
    const k = normalize(r.label);
    if (!k) continue;
    let g = groups.get(k);
    if (!g) { g = { spellings: new Map(), tracks: 0, artists: new Set() }; groups.set(k, g); }
    g.spellings.set(r.label, (g.spellings.get(r.label) ?? 0) + 1);
    g.tracks++;
    for (const c of credits(r.artist)) g.artists.add(c.key);
  }
  const styleByKey = new Map<string, { styles: [string, number][]; confidence: "strong" | "weak" | null; country: string | null }>();
  try {
    for (const r of db.prepare("SELECT label_key AS k, styles, confidence, country FROM label_style WHERE status = 'found'").all() as { k: string; styles: string | null; confidence: string | null; country: string | null }[]) {
      styleByKey.set(r.k, { styles: unpackPairs(r.styles), confidence: r.confidence === "strong" || r.confidence === "weak" ? r.confidence : null, country: r.country });
    }
  } catch { /* the table is created above; a failure here only means no styles are shown */ }
  return [...groups.entries()].filter(([, g]) => g.tracks >= minTracks).map(([k, g]) => ({
    label: [...g.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
    tracks: g.tracks,
    artists: g.artists.size,
    style: styleByKey.get(k) ?? null,
  }));
}

export function labelStyleStats(): { status: string; n: number }[] {
  return db.prepare("SELECT CASE WHEN status = 'found' AND confidence IS NOT NULL THEN 'found (' || confidence || ')' ELSE status END AS status, COUNT(*) AS n FROM label_style GROUP BY 1 ORDER BY n DESC").all() as { status: string; n: number }[];
}

/** Stores a track's release details. Called with a null label to record that there is none to find. */
export function attachRelease(id: number, label: string | null, genres: string[]): void {
  db.prepare("UPDATE tracks SET label = ?, genres = ?, release_checked_at = ? WHERE id = ?")
    .run(label, genres.length ? genres.join("|") : null, new Date().toISOString(), id);
}

/**
 * Stores one release's details on EVERY track of that album at once. A label belongs to the release,
 * not to the track, so asking Deezer about the same album once per track spends a dozen calls on one
 * answer - which is why label coverage never got anywhere while it rode along with live searches.
 * Returns how many tracks it filled in.
 */
export function attachReleaseByAlbum(albumId: number, label: string | null, genres: string[]): number {
  const res = db
    .prepare("UPDATE tracks SET label = ?, genres = ?, release_checked_at = ? WHERE album_id = ? AND label IS NULL AND release_checked_at IS NULL")
    .run(label, genres.length ? genres.join("|") : null, new Date().toISOString(), albumId);
  return Number(res.changes ?? 0);
}

export function setAlbumId(id: number, albumId: number): void {
  db.prepare("UPDATE tracks SET album_id = COALESCE(album_id, ?) WHERE id = ?").run(albumId, id);
}

export function updatePreviewUrl(id: number, previewUrl: string): void {
  db.prepare("UPDATE tracks SET preview_url = ? WHERE id = ?").run(previewUrl, id);
}

/** Tracks whose BPM is within `window` of the target, including half/double-time. */
export function findByBpmWindow(bpm: number, window: number): AnalyzedTrack[] {
  const rows = db.prepare(`
    SELECT * FROM tracks
    WHERE bpm BETWEEN ? AND ? OR bpm BETWEEN ? AND ? OR bpm BETWEEN ? AND ?
  `).all(
    bpm - window, bpm + window,
    bpm * 2 - window, bpm * 2 + window,
    bpm / 2 - window, bpm / 2 + window,
  );
  return rows.map(rowToTrack);
}

export function countTracks(): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM tracks").get() as any).n;
}

/**
 * Tracks that matching can't reach yet: fully analyzed, but with no preview clip, so findMatches
 * filters them out. Only rows with an ISRC, which is what a preview is looked up by, and never one
 * already found to have none - so a repeated backfill works through the backlog instead of retrying
 * the same dead rows. Oldest first.
 */
export function tracksMissingPreview(limit: number): AnalyzedTrack[] {
  const rows = db
    .prepare(`
      SELECT * FROM tracks
      WHERE preview_url IS NULL AND isrc IS NOT NULL AND preview_checked_at IS NULL
      ORDER BY id ASC LIMIT ?
    `)
    .all(limit);
  return rows.map(rowToTrack);
}

/**
 * Notes that Deezer had no clip for this track. Deliberately a separate column rather than a
 * placeholder in preview_url: anything stored there reads as truthy to findMatches, which would make
 * an unplayable track matchable again - the exact thing that filter exists to prevent.
 */
export function markPreviewChecked(id: number): void {
  db.prepare("UPDATE tracks SET preview_checked_at = ? WHERE id = ?").run(new Date().toISOString(), id);
}

export interface PoolStats {
  total: number;
  /** Tracks findMatches can actually return: these are the only ones a search can ever surface. */
  matchable: number;
  /** Stored but unreachable for matching, and why. */
  noPreview: number;
  noPreviewButHasIsrc: number;
  /** Still waiting on a preview lookup - what the backfill has left to do. */
  previewBacklog: number;
  /** Looked up and Deezer genuinely had no clip; these can never be matched. */
  previewUnavailable: number;
  /** Tracks whose record label is known - the scene signal scoring can use. */
  withLabel: number;
  /** Still waiting on a label lookup. */
  labelBacklog: number;
  withKey: number;
  withEnergy: number;
  withValence: number;
  artists: number;
  expandedArtists: number;
  /** Matchable track counts per 10-BPM band, so a thin tempo range is visible at a glance. */
  bpmBands: { band: string; total: number; matchable: number }[];
  topArtists: { artist: string; total: number; matchable: number }[];
}

/** A read-only picture of the library: how big it is, and how much of it matching can actually use. */
export function poolStats(): PoolStats {
  const one = (sql: string) => (db.prepare(sql).get() as any).n as number;
  const bands = db
    .prepare(`
      SELECT CAST(bpm / 10 AS INTEGER) * 10 AS band,
             COUNT(*) AS total,
             SUM(CASE WHEN preview_url IS NOT NULL THEN 1 ELSE 0 END) AS matchable
      FROM tracks GROUP BY band ORDER BY band
    `)
    .all() as { band: number; total: number; matchable: number }[];
  const topArtists = db
    .prepare(`
      SELECT artist, COUNT(*) AS total,
             SUM(CASE WHEN preview_url IS NOT NULL THEN 1 ELSE 0 END) AS matchable
      FROM tracks GROUP BY artist_norm ORDER BY total DESC LIMIT 10
    `)
    .all() as { artist: string; total: number; matchable: number }[];

  return {
    total: one("SELECT COUNT(*) AS n FROM tracks"),
    matchable: one("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NOT NULL"),
    noPreview: one("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NULL"),
    noPreviewButHasIsrc: one("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NULL AND isrc IS NOT NULL"),
    previewBacklog: one("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NULL AND isrc IS NOT NULL AND preview_checked_at IS NULL"),
    previewUnavailable: one("SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NULL AND preview_checked_at IS NOT NULL"),
    withLabel: one("SELECT COUNT(*) AS n FROM tracks WHERE label IS NOT NULL"),
    labelBacklog: one("SELECT COUNT(*) AS n FROM tracks WHERE label IS NULL AND release_checked_at IS NULL AND (album_id IS NOT NULL OR isrc IS NOT NULL)"),
    withKey: one("SELECT COUNT(*) AS n FROM tracks WHERE pitch IS NOT NULL AND mode IS NOT NULL"),
    withEnergy: one("SELECT COUNT(*) AS n FROM tracks WHERE energy IS NOT NULL"),
    withValence: one("SELECT COUNT(*) AS n FROM tracks WHERE valence IS NOT NULL"),
    artists: one("SELECT COUNT(DISTINCT artist_norm) AS n FROM tracks"),
    expandedArtists: one("SELECT COUNT(*) AS n FROM expanded_artists"),
    bpmBands: bands.map((b) => ({ band: `${b.band}-${b.band + 9}`, total: b.total, matchable: b.matchable })),
    topArtists,
  };
}

export function knownIsrcs(isrcs: string[]): Set<string> {
  const found = new Set<string>();
  const stmt = db.prepare("SELECT 1 FROM tracks WHERE isrc = ?");
  for (const isrc of isrcs) if (stmt.get(isrc.toUpperCase())) found.add(isrc.toUpperCase());
  return found;
}

/** When the library was last grown from this artist's neighbourhood (null = never). */
export function artistExpandedAt(deezerArtistId: number): Date | null {
  const r = db.prepare("SELECT expanded_at FROM expanded_artists WHERE deezer_artist_id = ?").get(deezerArtistId) as any;
  return r ? new Date(r.expanded_at) : null;
}

/**
 * The two numbers that say whether the pool is actually widening: how many different artists are in
 * it, and how much of it sits in one narrow tempo band. Track count alone hides the real problem -
 * a thousand tracks from twenty-five artists is still one scene.
 */
// Which artists Deezer calls related to which - "people who like X also like Y", built from what real
// listeners play. The library is grown along these links but until now the link itself was thrown
// away, so a track by an artist Deezer places right beside the seed's scored no better than one by a
// stranger. Related is not symmetric (a small artist lists a big one, not always the reverse), so a
// lookup reads both directions. artist_related_checked records who has been asked, including the ones
// with no relations, so they are not asked again.
db.exec(`
  CREATE TABLE IF NOT EXISTS artist_related (
    artist_id  INTEGER NOT NULL,
    related_id INTEGER NOT NULL,
    PRIMARY KEY (artist_id, related_id)
  );
  CREATE INDEX IF NOT EXISTS idx_artist_related_rel ON artist_related(related_id);
  CREATE TABLE IF NOT EXISTS artist_related_checked (
    artist_id  INTEGER PRIMARY KEY,
    checked_at TEXT NOT NULL,
    found      INTEGER NOT NULL
  );
`);

/** Stores an artist's related artists, replacing any earlier answer, and marks them as asked. */
export function saveRelated(artistId: number, relatedIds: number[]): void {
  const unique = [...new Set(relatedIds.filter((id) => Number.isInteger(id) && id > 0 && id !== artistId))];
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM artist_related WHERE artist_id = ?").run(artistId);
    const ins = db.prepare("INSERT OR IGNORE INTO artist_related (artist_id, related_id) VALUES (?, ?)");
    for (const id of unique) ins.run(artistId, id);
    db.prepare("INSERT OR REPLACE INTO artist_related_checked (artist_id, checked_at, found) VALUES (?, ?, ?)")
      .run(artistId, new Date().toISOString(), unique.length);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** Artists with a playable track that nobody has asked Deezer about yet, busiest first. */
export function relatedBacklog(limit: number): number[] {
  return (db.prepare(
    `SELECT deezer_artist_id AS id FROM tracks
     WHERE deezer_artist_id IS NOT NULL AND preview_url IS NOT NULL AND preview_url != ''
       AND deezer_artist_id NOT IN (SELECT artist_id FROM artist_related_checked)
     GROUP BY deezer_artist_id ORDER BY COUNT(*) DESC LIMIT ?`
  ).all(limit) as { id: number }[]).map((r) => r.id);
}

/** Every artist related to this one, in either direction. */
export function relatedArtistIds(artistId: number): Set<number> {
  const rows = db.prepare(
    `SELECT related_id AS id FROM artist_related WHERE artist_id = ?
     UNION SELECT artist_id AS id FROM artist_related WHERE related_id = ?`
  ).all(artistId, artistId) as { id: number }[];
  return new Set(rows.map((r) => r.id));
}

/**
 * Where a seed's related artists actually are in the library: for each one that has any tracks, how
 * many, how many play, and how many sit near the seed's tempo. The lift can only act on a track that
 * is in the candidate list, so a related artist with nothing playable at that tempo is invisible to it.
 */
export function relatedPresence(
  artistIds: number[],
  bpm: number,
): { present: { artist: string; tracks: number; playable: number; nearTempo: number }[]; notInLibrary: number } {
  if (artistIds.length === 0) return { present: [], notInLibrary: 0 };
  const marks = artistIds.map(() => "?").join(",");
  const lo = bpm * 0.93, hi = bpm * 1.07;
  const rows = db.prepare(
    `SELECT deezer_artist_id AS id, MIN(artist) AS artist, COUNT(*) AS tracks,
            SUM(CASE WHEN preview_url IS NOT NULL AND preview_url != '' THEN 1 ELSE 0 END) AS playable,
            SUM(CASE WHEN preview_url IS NOT NULL AND preview_url != '' AND bpm BETWEEN ? AND ? THEN 1 ELSE 0 END) AS nearTempo
     FROM tracks WHERE deezer_artist_id IN (${marks})
     GROUP BY deezer_artist_id ORDER BY nearTempo DESC, playable DESC`
  ).all(lo, hi, ...artistIds) as { id: number; artist: string; tracks: number; playable: number; nearTempo: number }[];
  return {
    present: rows.map((r) => ({ artist: r.artist, tracks: r.tracks, playable: r.playable, nearTempo: r.nearTempo })),
    notInLibrary: artistIds.length - rows.length,
  };
}

/** How much of the library the related-artist signal can speak for. */
export function relatedCoverage(): { artists: number; asked: number; withRelations: number } {
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  return {
    artists: one("SELECT COUNT(DISTINCT deezer_artist_id) AS n FROM tracks WHERE deezer_artist_id IS NOT NULL AND preview_url IS NOT NULL AND preview_url != ''"),
    asked: one("SELECT COUNT(*) AS n FROM artist_related_checked"),
    withRelations: one("SELECT COUNT(*) AS n FROM artist_related_checked WHERE found > 0"),
  };
}

/** Tracks that can still be asked about: no clip, an ISRC to ask with, and never asked before. */
export function previewBacklog(): number {
  return (db.prepare(
    "SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NULL AND isrc IS NOT NULL AND preview_checked_at IS NULL"
  ).get() as { n: number }).n;
}

/** Playable tracks whose tempo sits in [lo, hi) - the population a band's health is judged on. */
/**
 * Playable tracks analysed a particular way. "reccobeats-audio" is the interesting one: those were
 * measured from a 30-second preview and have no key, which is what every seed a tester searches for
 * becomes when ReccoBeats' catalog does not have the record.
 */
export function samplePlayableBySource(source: string, limit: number): AnalyzedTrack[] {
  const rows = db
    .prepare("SELECT * FROM tracks WHERE preview_url IS NOT NULL AND source = ? ORDER BY RANDOM() LIMIT ?")
    .all(source, limit);
  return rows.map(rowToTrack);
}

export function countPlayableInBand(lo: number, hi: number): number {
  return (db.prepare(
    "SELECT COUNT(*) AS n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != '' AND bpm >= ? AND bpm < ?"
  ).get(lo, hi) as { n: number }).n;
}

/**
 * A random handful of playable tracks from a tempo band, to use as test seeds. Random on purpose:
 * the tracks stored first arrived together from the same few artists, so taking the first N would
 * judge a band by its best-connected corner and flatter it.
 */
export function samplePlayableInBand(lo: number, hi: number, limit: number): AnalyzedTrack[] {
  const rows = db.prepare(
    `SELECT * FROM tracks
     WHERE preview_url IS NOT NULL AND preview_url != '' AND bpm >= ? AND bpm < ?
     ORDER BY RANDOM() LIMIT ?`
  ).all(lo, hi, limit);
  return (rows as any[]).map(rowToTrack);
}

/**
 * CRATE_NEW_HOME only. Labels to browse from home, deepest first - counted by distinct ARTIST
 * STRING, not the full credit-split labelArtists() does (too slow to run per label for a list of
 * hundreds). That's an approximation, not the precise count the label page shows, but it is the
 * same "many artists, not one self-release" test AUDIT-RESULTS.md used to judge which labels are
 * real entry points, so the ordering is right even if an exact count would differ by one or two.
 */
export function labelsBrowse(minArtists: number, limit: number): { label: string; tracks: number; artists: number }[] {
  const rows = db.prepare(
    `SELECT TRIM(label) AS label, COUNT(*) AS tracks, COUNT(DISTINCT artist) AS artists
     FROM tracks WHERE label IS NOT NULL AND TRIM(label) != '' AND preview_url IS NOT NULL AND preview_url != ''
     GROUP BY TRIM(label) HAVING artists >= ? ORDER BY artists DESC, tracks DESC LIMIT ?`
  ).all(minArtists, limit) as { label: string; tracks: number; artists: number }[];
  const best = new Map<string, { label: string; tracks: number; artists: number }>();
  for (const r of rows) { const k = normalize(r.label); if (k && !best.has(k)) best.set(k, r); }
  return [...best.values()];
}

const SURPRISE_FOLLOWER_CEILING = 5000;

/**
 * One random underground track for Surprise Me / Shuffle - CRATE_NEW_HOME only. `excludeIds` is
 * whatever the tester has already seen this session (sent by the client), so hitting Shuffle a few
 * times in a row never hands back the same track twice - that's the whole "not shit" bar for a
 * shuffle: no repeats, not a scored recommendation.
 */
export function surprisePick(excludeIds: number[] = []): AnalyzedTrack | null {
  const placeholders = excludeIds.map(() => "?").join(",");
  const row = db.prepare(
    `SELECT * FROM tracks
     WHERE preview_url IS NOT NULL AND preview_url != ''
       AND artist_fans IS NOT NULL AND artist_fans < ?
       ${excludeIds.length ? `AND id NOT IN (${placeholders})` : ""}
     ORDER BY RANDOM() LIMIT 1`
  ).get(SURPRISE_FOLLOWER_CEILING, ...excludeIds);
  return row ? rowToTrack(row) : null;
}

/**
 * CRATE_NEW_HOME / Artists Crate Found. Adds a name to the hand-picked pool - validated against
 * artistPage() first (the same lookup the artist page itself uses), so nothing goes in that can't
 * actually open. Mirrors the bug this replaced: a raw multi-artist credit string ("A, B") read as
 * one name opened nothing, because the real artist page matches individually credited names.
 */
export function addCuratedArtist(name: string): { ok: true } | { ok: false; error: string } {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "Type an artist name." };
  if (!artistPage({ name: trimmed })) return { ok: false, error: "No playable tracks from this artist are in Crate - check the spelling." };
  db.prepare("INSERT OR REPLACE INTO curated_artists (artist, added_at) VALUES (?, ?)").run(trimmed, new Date().toISOString());
  return { ok: true };
}

export function removeCuratedArtist(name: string): void {
  db.prepare("DELETE FROM curated_artists WHERE artist = ?").run(name.trim());
}

export function listCuratedArtists(): { artist: string; addedAt: string }[] {
  return (db.prepare("SELECT artist, added_at AS addedAt FROM curated_artists ORDER BY added_at DESC").all()) as
    { artist: string; addedAt: string }[];
}

/** A small, stable (within one UTC day) string hash - good enough to seed a daily shuffle, not for anything else. */
function dayHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

/**
 * Up to `count` of the hand-picked pool, reshuffled once a day - stable all day, different the
 * next, never growing past `count` ("don't make it infinite" - Mahta). All of the pool shows when
 * it has `count` or fewer entries. Each comes with a real cover image - one of that artist's own
 * tracks in Crate (artistPage's own lookup, so it's the same "does this name actually exist" check
 * addCuratedArtist already made) - instead of a blank circle with just a letter in it.
 */
export function dailyArtistPicks(count: number): { artist: string; coverUrl: string | null }[] {
  const pool = listCuratedArtists().map((r) => r.artist);
  const picked = pool.length <= count
    ? pool
    : (() => {
        const today = new Date().toISOString().slice(0, 10);
        return [...pool].sort((a, b) => dayHash(today + a) - dayHash(today + b)).slice(0, count);
      })();
  return picked.map((artist) => ({
    artist,
    coverUrl: artistPage({ name: artist })?.tracks.find((t) => t.coverUrl)?.coverUrl ?? null,
  }));
}

const DAILY_PICK_HOURS = 24;

/** CRATE_NEW_HOME only. Mahta's pick, if she's set one and it's under 24h old; null otherwise - no
 *  schedule, just a window. Set from the admin dashboard, never by a tester. */
export function getDailyPick(): { track: AnalyzedTrack; note: string | null; setAt: string } | null {
  const row = db.prepare("SELECT * FROM daily_pick WHERE id = 1").get() as
    | { track_id: number; note: string | null; set_at: string }
    | undefined;
  if (!row) return null;
  const ageMs = Date.now() - new Date(row.set_at).getTime();
  if (ageMs > DAILY_PICK_HOURS * 3600000) return null;
  const track = findByDbId(row.track_id);
  if (!track) return null;
  return { track, note: row.note, setAt: row.set_at };
}

/** Admin only. Replaces whatever pick exists; overwrites the 24h clock too. */
export function setDailyPick(trackId: number, note: string | null): void {
  db.prepare(
    "INSERT INTO daily_pick (id, track_id, note, set_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET track_id = excluded.track_id, note = excluded.note, set_at = excluded.set_at"
  ).run(trackId, note, new Date().toISOString());
}

/** Admin only. Clears it early instead of waiting out the 24h. */
export function clearDailyPick(): void {
  db.prepare("DELETE FROM daily_pick WHERE id = 1").run();
}

export function libraryShape(): { tracks: number; artists: number; inCoreTempoBand: number } {
  const row = db.prepare(`
    SELECT COUNT(*) AS tracks,
           COUNT(DISTINCT deezer_artist_id) AS artists,
           SUM(CASE WHEN bpm BETWEEN 115 AND 135 THEN 1 ELSE 0 END) AS inCoreTempoBand
    FROM tracks
  `).get() as any;
  return { tracks: row.tracks ?? 0, artists: row.artists ?? 0, inCoreTempoBand: row.inCoreTempoBand ?? 0 };
}

export function markArtistExpanded(deezerArtistId: number, artist: string): void {
  db.prepare("INSERT OR REPLACE INTO expanded_artists (deezer_artist_id, artist, expanded_at) VALUES (?, ?, ?)")
    .run(deezerArtistId, artist, new Date().toISOString());
}

/**
 * Adds just the preview clip and cover, leaving deezer_id alone - for when another row already holds
 * that Deezer id (two stored recordings of the same track). The clip is what matching needs, so the
 * track still becomes reachable; without this the insert fails and the row is retried forever.
 */
export function attachPreviewOnly(id: number, previewUrl: string | null, coverUrl: string | null): void {
  db.prepare("UPDATE tracks SET preview_url = COALESCE(?, preview_url), cover_url = COALESCE(?, cover_url) WHERE id = ?")
    .run(previewUrl, coverUrl, id);
}

/** Adds Deezer playback metadata (preview clip, cover) to a stored track. */
export function attachDeezer(id: number, deezerId: number, deezerArtistId: number, previewUrl: string | null, coverUrl: string | null): AnalyzedTrack {
  db.prepare(`
    UPDATE tracks SET deezer_id = ?, deezer_artist_id = COALESCE(deezer_artist_id, ?),
      preview_url = COALESCE(?, preview_url), cover_url = COALESCE(?, cover_url)
    WHERE id = ?
  `).run(deezerId, deezerArtistId, previewUrl, coverUrl, id);
  return rowToTrack(db.prepare("SELECT * FROM tracks WHERE id = ?").get(id));
}

/**
 * Each individual person credited on a playable track that MusicBrainz has not been asked about,
 * busiest first.
 *
 * Splitting matters. A track's artist field is the whole credit - "BICEP, Clara La San" - and the
 * first version of this asked MusicBrainz about that string as if it were one artist. It is nobody,
 * so every collaboration came back empty: on the live library 1,707 real artists turned into 4,000+
 * strings, most of them unanswerable. Worse, blockedByGenre splits the credit apart before looking
 * anyone up, so a row stored under the joint name could never be read back anyway.
 */
export function creditedNames(artist: string): string[] {
  return String(artist)
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bvs\.?\b|\bwith\b|\bx\b/i)
    .map((n) => n.trim())
    .filter((n) => n.length > 1);
}

export function artistsNeedingTags(limit: number): string[] {
  const rows = db
    .prepare(`
      SELECT artist, COUNT(*) AS n FROM tracks
      WHERE preview_url IS NOT NULL
      GROUP BY artist_norm ORDER BY n DESC
    `)
    .all();
  // Busiest credit first, so the people on the most tracks are asked about first and a capped run
  // covers the artists a search is most likely to reach.
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows as any[]) {
    for (const name of creditedNames(r.artist)) {
      const key = normalize(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
  }
  const asked = new Set(
    db.prepare("SELECT artist_norm FROM artist_tags").all().map((r: any) => String(r.artist_norm)),
  );
  return out.filter((n) => !asked.has(normalize(n))).slice(0, limit);
}

export function saveArtistTags(artist: string, tags: string[]): void {
  db.prepare("INSERT OR REPLACE INTO artist_tags (artist_norm, artist, tags, checked_at) VALUES (?, ?, ?, ?)")
    .run(normalize(artist), artist, tags.length ? tags.join("|") : null, new Date().toISOString());
}

export function artistTagCoverage(): { asked: number; withTags: number; artistsPlayable: number } {
  const one = (sql: string) => (db.prepare(sql).get() as any).n as number;
  return {
    asked: one("SELECT COUNT(*) AS n FROM artist_tags"),
    withTags: one("SELECT COUNT(*) AS n FROM artist_tags WHERE tags IS NOT NULL AND tags != ''"),
    artistsPlayable: one("SELECT COUNT(DISTINCT artist_norm) AS n FROM tracks WHERE preview_url IS NOT NULL"),
  };
}

/**
 * Every stored artist's tags, as one map. Read once and cached: findMatches asks about hundreds of
 * candidates per search, and a query each would turn one search into hundreds. The table is small
 * (one row per artist, not per track) so holding it in memory costs nothing.
 */
let tagCache: Map<string, string> | null = null;
let tagCacheAt = 0;
// `npm run tags` writes to the same file from its own process, so a cache held for the life of the
// server goes stale the moment a fetch runs - and silently: the guard keeps working, just on an old
// list. That happened for two days. A short expiry means a fetch's results are live within minutes
// with no restart, and reloading a few thousand rows costs nothing at this size.
const TAG_CACHE_MS = 5 * 60 * 1000;
export function artistTagMap(): Map<string, string> {
  if (tagCache && Date.now() - tagCacheAt < TAG_CACHE_MS) return tagCache;
  tagCache = new Map(
    db.prepare("SELECT artist_norm, tags FROM artist_tags WHERE tags IS NOT NULL AND tags != ''")
      .all()
      .map((r: any) => [String(r.artist_norm), String(r.tags)] as [string, string]),
  );
  tagCacheAt = Date.now();
  return tagCache;
}

/** Drops the cache so a fetch that just wrote new tags is visible without a restart. */
export function forgetArtistTags(): void {
  tagCache = null;
  tagCacheAt = 0;
}
