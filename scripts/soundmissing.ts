// What came into the library lately, which searches and artists brought it, and which playable tracks
// still have no sound fingerprint. Read-only: the database is opened read-only, nothing is written.
//
//   npm run soundmissing                  the last 24 hours
//   npm run soundmissing -- --hours 144   the last six days
//   npm run soundmissing -- --export ids.csv   also write the playable tracks with no fingerprint as
//                                         "trackId,deezerId" lines, the list the fingerprint workers read
//   npm run soundmissing -- --selftest    a made-up library with answers known in advance
//
// Times are UTC, as stored.
//
// WHO BROUGHT A TRACK IN. The database does not record which job stored a track, so this works from what
// Crate does save: every successful growth writes the artist it grew from to `expanded_artists` (with the
// time) and that artist's ten Deezer neighbours to `artist_related`. A new track is then
//   - "own catalogue"   when its artist is one that was grown from inside the window (a search, or a name
//                        added with `npm run add -- --now`);
//   - "neighbour of X"  when its artist is a saved neighbour of such a seed (first seed in time wins);
//   - "unattributed"    otherwise: that artist's growth failed or was never saved, the neighbour link was
//                        overwritten later, or the row was re-stored. It is shown, never hidden.
// Artists are grouped by Deezer artist id, not by the credit text, so "Ben Klock, Fadi Mohem" counts under
// Ben Klock. `analyzed_at` is when a track was first stored, but saveTrack rewrites it when a better source
// replaces the analysis, so a few old tracks can read as new.
//
// "AFTER A SEARCH" is time-matching only: a track stored within 10 minutes after a tester's search is counted
// as that search's growth (fixed before the first run). It is not proof of which job stored it.
//
// Known-answer controls: --selftest builds a library whose counts are fixed by construction and checks every
// number; a live run checks that its own numbers add up. A failed control prints FAIL and exits 2.
import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import { normalize, queryMatchesTrack } from "../engine/normalize";

const SELFTEST = process.argv.includes("--selftest");
const hoursArg = process.argv.indexOf("--hours");
const HOURS = hoursArg >= 0 ? Number(process.argv[hoursArg + 1]) : 24;
const NEAR_SEARCH_MS = 10 * 60 * 1000;
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const PLAYABLE = "t.preview_url IS NOT NULL AND t.preview_url != ''";
const FAN_LIMITS = [15_000, 25_000, 50_000];

type Kind = "own catalogue" | "neighbour" | "unattributed";
interface ArtistRow { artist: string; n: number; playable: number; withSound: number; fans: number | null; kind: Kind; seed: string | null }
interface SearchRow {
  at: string; who: string; query: string;
  found: null | { artist: string; title: string; source: string; playable: boolean; hasSound: boolean; storedAt: string; keyKnown: boolean };
  artistFound: null | { tracks: number; playable: number; withSound: number };
}
interface Summary {
  hours: number; since: string; until: string;
  playable: number; withSound: number; missing: number;
  newTracks: number; newPlayable: number; newWithSound: number; nearSearch: number; notNearSearch: number;
  byDayNew: { day: string; total: number; playable: number; withSound: number; playableMissing: number }[];
  byHour: { hour: string; n: number; notNear: number }[];
  byTier: Record<string, number>;
  byKind: Record<Kind, number>;
  seedsGrown: { name: string; at: string; own: number; neighbours: number; neighbourArtists: number }[];
  artists: ArtistRow[];
  limits: { limit: number; tracks: number; artists: number; share: number }[];
  neighbourTracks: number;
  bigNeighbours: ArtistRow[];
  searches: SearchRow[];
  searchers: Record<string, number>;
  missingByDay: { day: string; n: number }[];
  missingByBand: Record<string, number>;
  missingBySource: Record<string, number>;
  missingArtists: { artist: string; n: number; fans: number | null }[];
}

/** A song stored within 10 minutes AFTER the search that asked for it was new to the library when searched. */
const isNewSong = (searchAt: string, storedAt: string) => { const d = Date.parse(storedAt) - Date.parse(searchAt); return d >= 0 && d <= NEAR_SEARCH_MS; };
const tierOf = (fans: number | null) => (fans === null ? "unknown" : fans < 5000 ? "under 5k" : fans <= 50000 ? "5k-50k" : "over 50k");
const bandOf = (bpm: number) => (bpm < 100 ? "under 100" : bpm < 115 ? "100-115" : bpm < 135 ? "115-135" : bpm < 150 ? "135-150" : "150 and over");

function analyze(db: DatabaseSync, now: Date, hours: number): Summary {
  const until = now.toISOString();
  const since = new Date(now.getTime() - hours * 3600_000).toISOString();
  const one = (sql: string, ...p: any[]) => (db.prepare(sql).get(...p) as { n: number }).n;
  const hasTable = (name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const soundJoin = hasTable("track_sound") ? "LEFT JOIN track_sound s ON s.track_id = t.id" : "LEFT JOIN (SELECT NULL AS track_id) s ON 1 = 0";

  const playable = one(`SELECT COUNT(*) n FROM tracks t WHERE ${PLAYABLE}`);
  const missing = one(`SELECT COUNT(*) n FROM tracks t ${soundJoin} WHERE ${PLAYABLE} AND s.track_id IS NULL`);

  const searchRows = hasTable("usage_events")
    ? (db.prepare("SELECT e.detail, e.created_at, COALESCE(d.name, '?') AS who FROM usage_events e LEFT JOIN devices d ON d.device_id = e.device_id WHERE e.event_type = 'search' AND e.detail IS NOT NULL ORDER BY e.created_at").all() as { detail: string; created_at: string; who: string }[])
    : [];
  const searchTimes = searchRows.map((r) => Date.parse(r.created_at)).filter((x) => Number.isFinite(x));

  // Who was grown from inside the window, and who their saved neighbours are.
  const seeds = hasTable("expanded_artists")
    ? (db.prepare("SELECT deezer_artist_id id, artist name, expanded_at at FROM expanded_artists WHERE expanded_at >= ? AND expanded_at <= ? ORDER BY expanded_at").all(since, until) as { id: number; name: string; at: string }[])
    : [];
  const seedById = new Map(seeds.map((s) => [s.id, s]));
  const neighbourOf = new Map<number, number>();               // neighbour artist id -> the seed that listed it first
  if (hasTable("artist_related")) {
    for (const s of seeds) {
      for (const r of db.prepare("SELECT related_id id FROM artist_related WHERE artist_id = ?").all(s.id) as { id: number }[]) {
        if (!seedById.has(r.id) && !neighbourOf.has(r.id)) neighbourOf.set(r.id, s.id);
      }
    }
  }
  const classify = (id: number | null): { kind: Kind; seed: number | null } => {
    if (id !== null && seedById.has(id)) return { kind: "own catalogue", seed: id };
    if (id !== null && neighbourOf.has(id)) return { kind: "neighbour", seed: neighbourOf.get(id)! };
    return { kind: "unattributed", seed: null };
  };

  // What was first stored inside the window.
  const fresh = db.prepare(
    `SELECT t.artist, t.artist_norm, t.deezer_artist_id id, t.artist_fans fans, t.analyzed_at at,
            (CASE WHEN ${PLAYABLE} THEN 1 ELSE 0 END) playable, (CASE WHEN s.track_id IS NULL THEN 0 ELSE 1 END) hasSound
     FROM tracks t ${soundJoin} WHERE t.analyzed_at >= ? AND t.analyzed_at <= ?`
  ).all(since, until) as { artist: string; artist_norm: string; id: number | null; fans: number | null; at: string; playable: number; hasSound: number }[];

  const nearSearch = (iso: string) => { const t = Date.parse(iso); return searchTimes.some((s) => t - s >= 0 && t - s <= NEAR_SEARCH_MS); };
  const hourMap = new Map<string, { n: number; notNear: number }>();
  const dayMap = new Map<string, { total: number; playable: number; withSound: number; playableMissing: number }>();
  const tier: Record<string, number> = {};
  const byKind: Record<Kind, number> = { "own catalogue": 0, neighbour: 0, unattributed: 0 };
  const art = new Map<string, { names: Map<string, number>; n: number; playable: number; withSound: number; fans: number | null; id: number | null }>();
  let near = 0, notNear = 0, newPlayable = 0, newWithSound = 0;
  for (const f of fresh) {
    const isNear = nearSearch(f.at);
    if (isNear) near++; else notNear++;
    const h = hourMap.get(f.at.slice(0, 13)) ?? { n: 0, notNear: 0 };
    h.n++; if (!isNear) h.notNear++;
    hourMap.set(f.at.slice(0, 13), h);
    const d = dayMap.get(f.at.slice(0, 10)) ?? { total: 0, playable: 0, withSound: 0, playableMissing: 0 };
    d.total++;
    if (f.playable) { d.playable++; newPlayable++; if (f.hasSound) { d.withSound++; newWithSound++; } else d.playableMissing++; }
    dayMap.set(f.at.slice(0, 10), d);
    tier[tierOf(f.fans)] = (tier[tierOf(f.fans)] ?? 0) + 1;
    byKind[classify(f.id).kind]++;
    // Grouped by Deezer artist id, so a joint credit counts under the artist it was grown from.
    const key = f.id !== null ? `id:${f.id}` : `name:${f.artist_norm}`;
    const a = art.get(key) ?? { names: new Map(), n: 0, playable: 0, withSound: 0, fans: f.fans, id: f.id };
    a.names.set(f.artist, (a.names.get(f.artist) ?? 0) + 1);
    a.n++; if (f.playable) { a.playable++; if (f.hasSound) a.withSound++; }
    if (f.fans !== null && (a.fans === null || f.fans > a.fans)) a.fans = f.fans;
    art.set(key, a);
  }
  const artists: ArtistRow[] = [...art.values()].map((a) => {
    const c = classify(a.id);
    // The plainest credit (shortest text) stands for the artist; joint credits are the longer ones.
    const name = [...a.names.keys()].sort((x, y) => x.length - y.length)[0];
    return { artist: name, n: a.n, playable: a.playable, withSound: a.withSound, fans: a.fans, kind: c.kind, seed: c.seed !== null ? seedById.get(c.seed)!.name : null };
  }).sort((x, y) => y.n - x.n);

  const seedsGrown = seeds.map((s) => {
    const own = [...art.values()].filter((a) => a.id === s.id).reduce((t, a) => t + a.n, 0);
    const mine = [...art.values()].filter((a) => a.id !== null && neighbourOf.get(a.id) === s.id);
    return { name: s.name, at: s.at, own, neighbours: mine.reduce((t, a) => t + a.n, 0), neighbourArtists: mine.length };
  });

  // What a fan limit on NEIGHBOURS would have removed (the artist that was searched or chosen is never limited,
  // and an unknown fan count is never removed).
  const nbr = artists.filter((a) => a.kind === "neighbour");
  const neighbourTracks = nbr.reduce((t, a) => t + a.n, 0);
  const limits = FAN_LIMITS.map((limit) => {
    const cut = nbr.filter((a) => a.fans !== null && a.fans > limit);
    const tracks = cut.reduce((t, a) => t + a.n, 0);
    return { limit, tracks, artists: cut.length, share: neighbourTracks ? tracks / neighbourTracks : 0 };
  });
  const bigNeighbours = nbr.filter((a) => a.fans !== null && a.fans > 50_000);

  // Searches inside the window, each matched by its text to the best stored track; an artist-only search
  // (no title) is matched to the artist's name instead.
  const searches: SearchRow[] = [];
  const searchers: Record<string, number> = {};
  for (const r of searchRows.filter((r) => r.created_at >= since && r.created_at <= until)) {
    searchers[r.who] = (searchers[r.who] ?? 0) + 1;
    const words = normalize(r.detail).split(" ").filter((w) => w.length > 1);
    let found: SearchRow["found"] = null, artistFound: SearchRow["artistFound"] = null;
    if (words.length) {
      const longest = words.reduce((a, b) => (b.length > a.length ? b : a));
      const rows = db.prepare(
        `SELECT t.id, t.artist, t.title, t.source, t.pitch, t.analyzed_at, (CASE WHEN ${PLAYABLE} THEN 1 ELSE 0 END) playable, (CASE WHEN s.track_id IS NULL THEN 0 ELSE 1 END) hasSound
         FROM tracks t ${soundJoin} WHERE t.artist_norm LIKE ? OR t.title_norm LIKE ?`
      ).all(`%${longest}%`, `%${longest}%`) as any[];
      const hits = rows.filter((t) => queryMatchesTrack(r.detail, t.artist, t.title))
        .sort((a, b) => b.playable - a.playable || b.hasSound - a.hasSound || (a.source === "reccobeats" ? -1 : 1) - (b.source === "reccobeats" ? -1 : 1));
      if (hits[0]) found = { artist: hits[0].artist, title: hits[0].title, source: hits[0].source, playable: !!hits[0].playable, hasSound: !!hits[0].hasSound, storedAt: hits[0].analyzed_at, keyKnown: hits[0].pitch !== null };
      else {
        const rows2 = db.prepare(`SELECT (CASE WHEN ${PLAYABLE} THEN 1 ELSE 0 END) playable, (CASE WHEN s.track_id IS NULL THEN 0 ELSE 1 END) hasSound FROM tracks t ${soundJoin} WHERE t.artist_norm = ?`).all(normalize(r.detail)) as { playable: number; hasSound: number }[];
        if (rows2.length) artistFound = { tracks: rows2.length, playable: rows2.filter((x) => x.playable).length, withSound: rows2.filter((x) => x.playable && x.hasSound).length };
      }
    }
    searches.push({ at: r.created_at, who: r.who, query: r.detail, found, artistFound });
  }

  // Playable tracks with no fingerprint, split four ways.
  const miss = db.prepare(`SELECT t.artist, t.artist_norm, t.artist_fans fans, t.bpm, t.source, t.analyzed_at at FROM tracks t ${soundJoin} WHERE ${PLAYABLE} AND s.track_id IS NULL`)
    .all() as { artist: string; artist_norm: string; fans: number | null; bpm: number; source: string; at: string }[];
  const mDay = new Map<string, number>(), band: Record<string, number> = {}, src: Record<string, number> = {};
  const mArt = new Map<string, { artist: string; n: number; fans: number | null }>();
  for (const m of miss) {
    mDay.set(m.at.slice(0, 10), (mDay.get(m.at.slice(0, 10)) ?? 0) + 1);
    band[bandOf(m.bpm)] = (band[bandOf(m.bpm)] ?? 0) + 1;
    src[m.source] = (src[m.source] ?? 0) + 1;
    const a = mArt.get(m.artist_norm) ?? { artist: m.artist, n: 0, fans: m.fans };
    a.n++; mArt.set(m.artist_norm, a);
  }

  return {
    hours, since, until, playable, withSound: playable - missing, missing,
    newTracks: fresh.length, newPlayable, newWithSound, nearSearch: near, notNearSearch: notNear,
    byDayNew: [...dayMap.entries()].sort().map(([day, v]) => ({ day, ...v })),
    byHour: [...hourMap.entries()].sort().map(([hour, v]) => ({ hour, n: v.n, notNear: v.notNear })),
    byTier: tier, byKind, seedsGrown, artists, limits, neighbourTracks, bigNeighbours, searches, searchers,
    missingByDay: [...mDay.entries()].sort().reverse().map(([day, n]) => ({ day, n })),
    missingByBand: band, missingBySource: src,
    missingArtists: [...mArt.values()].sort((a, b) => b.n - a.n).slice(0, 15),
  };
}

/**
 * The list the fingerprint workers read (worker/analyze_pool.py --ids): a header line, then trackId,deezerId for
 * every playable track with no fingerprint. A playable track with no Deezer id cannot be fetched by the workers
 * (they ask Deezer for a fresh clip link by that id), so it is counted and left out, never guessed at.
 * Refuses to overwrite an existing file. The database itself is only read.
 */
function exportMissing(db: DatabaseSync, file: string): { written: number; noDeezerId: number } {
  if (fs.existsSync(file)) throw new Error(`${file} already exists - not overwriting. Pick another name.`);
  const hasSound = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='track_sound'").get();
  const soundJoin = hasSound ? "LEFT JOIN track_sound s ON s.track_id = t.id" : "LEFT JOIN (SELECT NULL AS track_id) s ON 1 = 0";
  const rows = db.prepare(`SELECT t.id, t.deezer_id FROM tracks t ${soundJoin} WHERE ${PLAYABLE} AND s.track_id IS NULL ORDER BY t.id`).all() as { id: number; deezer_id: number | null }[];
  const usable = rows.filter((r) => r.deezer_id !== null);
  fs.writeFileSync(file, "trackId,deezerId\n" + usable.map((r) => `${r.id},${r.deezer_id}`).join("\n") + (usable.length ? "\n" : ""));
  return { written: usable.length, noDeezerId: rows.length - usable.length };
}

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : "n/a");

async function selftest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-soundmissing-"));
  const file = path.join(dir, "test.sqlite");
  process.env.CRATE_DB_PATH = file;
  const edb = await import("../engine/db");
  await import("../engine/access");   // creates usage_events and devices
  const raw = new DatabaseSync(file);
  const ids: Record<string, number[]> = {};
  let serial = 0;
  const plant = (group: string, count: number, at: string, fans: number, playableCount: number, vectored: number[], artistId: number, credit?: (i: number) => string) => {
    ids[group] = [];
    for (let i = 0; i < count; i++) {
      serial++;
      const t = edb.saveTrack(
        { artist: credit ? credit(i) : `${group} Artist`, title: `${group} Title ${i}`, isrc: `TEST${String(serial).padStart(8, "0")}`, deezerId: 7_000_000 + serial, deezerArtistId: artistId, reccobeatsId: null, spotifyId: null, previewUrl: i < playableCount ? `https://cdn.example/${serial}.mp3` : null, coverUrl: null, artistFans: fans, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] },
        { bpm: 124, pitch: 5, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 },
        "reccobeats",
      );
      raw.prepare("UPDATE tracks SET analyzed_at = ? WHERE id = ?").run(at, t.id);
      ids[group].push(t.id);
    }
    edb.saveSoundVectors(vectored.map((i) => ({ trackId: ids[group][i], dim: 1280, vec: new Uint8Array(2560) })));
  };
  // now = 2026-10-22 12:00Z, window 24 h -> since 2026-10-21 12:00Z
  plant("Alpha", 10, "2026-10-19T10:00:00.000Z", 1000, 10, [0, 1, 2, 3, 4], 100);     // outside the window
  plant("Beta", 6, "2026-10-22T09:00:00.000Z", 100000, 4, [0, 1, 2], 200, (i) => (i === 5 ? "Beta Artist, Zed" : "Beta Artist")); // joint credit on #5
  plant("Gamma", 3, "2026-10-22T03:00:00.000Z", 3000, 3, [], 300);                    // grown from, no neighbours saved
  plant("Delta", 2, "2026-10-21T11:00:00.000Z", 3000, 2, [], 400);                    // one hour outside the window
  plant("Epsilon", 2, "2026-10-22T09:30:00.000Z", 80000, 2, [], 500);                 // a saved neighbour of Beta
  raw.prepare("UPDATE tracks SET deezer_id = NULL WHERE id = ?").run(ids["Delta"][0]);          // playable, no fingerprint, no Deezer id
  edb.markArtistExpanded(200, "Beta Artist");
  edb.markArtistExpanded(300, "Gamma Artist");
  edb.markArtistExpanded(100, "Alpha Artist");                                         // grown, but before the window
  raw.prepare("UPDATE expanded_artists SET expanded_at = ? WHERE deezer_artist_id = ?").run("2026-10-22T08:56:00.000Z", 200);
  raw.prepare("UPDATE expanded_artists SET expanded_at = ? WHERE deezer_artist_id = ?").run("2026-10-22T07:01:00.000Z", 300);
  raw.prepare("UPDATE expanded_artists SET expanded_at = ? WHERE deezer_artist_id = ?").run("2026-10-19T10:01:00.000Z", 100);
  edb.saveRelated(200, [500]);                                                         // Epsilon is Beta's neighbour
  raw.prepare("INSERT INTO devices (device_id, name, invite_code, created_at, last_seen_at) VALUES ('dev-1', 'Tester', 'X', '2026-10-01', '2026-10-01')").run();
  const ev = (at: string, q: string) => raw.prepare("INSERT INTO usage_events (device_id, event_type, detail, created_at) VALUES ('dev-1', 'search', ?, ?)").run(q, at);
  ev("2026-10-22T08:55:00.000Z", "Beta Artist - Beta Title 0");   // 5 min before Beta: has a vector
  ev("2026-10-22T07:00:00.000Z", "Gamma Artist - Gamma Title 1"); // stored, no vector
  ev("2026-10-22T06:00:00.000Z", "Nobody - Nothing");             // not in the library
  ev("2026-10-22T05:00:00.000Z", "Epsilon Artist");               // artist only, no title
  ev("2026-10-20T10:00:00.000Z", "Alpha Artist - Alpha Title 1"); // outside the window
  raw.close();

  const ro = new DatabaseSync(file, { readOnly: true });
  const s = analyze(ro, new Date("2026-10-22T12:00:00.000Z"), 24);
  ro.close();
  console.log("\nSOUND MISSING  -  SELFTEST on a made-up library (answers fixed by construction)\n");
  check("playable tracks 21, fingerprinted 8, missing 13", s.playable === 21 && s.withSound === 8 && s.missing === 13, `${s.playable} / ${s.withSound} / ${s.missing}`);
  check("stored in the window: 11, of which 9 playable, 3 fingerprinted", s.newTracks === 11 && s.newPlayable === 9 && s.newWithSound === 3, `${s.newTracks} / ${s.newPlayable} / ${s.newWithSound}`);
  check("per day: 10-22 -> 11 added, 9 playable, 3 fingerprinted, 6 playable without", JSON.stringify(s.byDayNew) === JSON.stringify([{ day: "2026-10-22", total: 11, playable: 9, withSound: 3, playableMissing: 6 }]), JSON.stringify(s.byDayNew));
  check("the tracks stored 1 hour before the window and 2 days before are left out", !s.artists.some((a) => a.artist === "Delta Artist" || a.artist === "Alpha Artist"));
  check("after a search: 6 (Beta, 5 min after); no search just before: 5 (Gamma 3, Epsilon 2)", s.nearSearch === 6 && s.notNearSearch === 5, `${s.nearSearch} / ${s.notNearSearch}`);
  check("by hour: 03 -> 3, 09 -> 8", JSON.stringify(s.byHour.map((h) => [h.hour, h.n])) === JSON.stringify([["2026-10-22T03", 3], ["2026-10-22T09", 8]]), JSON.stringify(s.byHour.map((h) => [h.hour, h.n])));
  check("by fans: over 50k 8, under 5k 3", s.byTier["over 50k"] === 8 && s.byTier["under 5k"] === 3 && sum(s.byTier) === 11, JSON.stringify(s.byTier));
  check("who brought them: own catalogue 9, neighbour 2, unattributed 0", s.byKind["own catalogue"] === 9 && s.byKind.neighbour === 2 && s.byKind.unattributed === 0, JSON.stringify(s.byKind));
  check("a joint credit counts under its artist: Beta has 6 tracks, not 5 + 1", s.artists.find((a) => a.artist === "Beta Artist")?.n === 6 && !s.artists.some((a) => a.artist === "Beta Artist, Zed"), s.artists.map((a) => `${a.artist}:${a.n}`).join());
  check("artists ordered Beta 6, Gamma 3, Epsilon 2; Epsilon is a neighbour of Beta", s.artists.map((a) => `${a.artist}:${a.n}`).join() === "Beta Artist:6,Gamma Artist:3,Epsilon Artist:2" && s.artists[2].kind === "neighbour" && s.artists[2].seed === "Beta Artist");
  check("seeds grown in the window: Alpha (grown before it) is not listed; Beta own 6 + 2 neighbours from 1 artist; Gamma own 3 + 0",
    s.seedsGrown.length === 2 && s.seedsGrown[0].name === "Gamma Artist" && s.seedsGrown[0].own === 3 && s.seedsGrown[0].neighbours === 0 &&
    s.seedsGrown[1].name === "Beta Artist" && s.seedsGrown[1].own === 6 && s.seedsGrown[1].neighbours === 2 && s.seedsGrown[1].neighbourArtists === 1, JSON.stringify(s.seedsGrown));
  check("fan limits on neighbours only: Epsilon (80k) is cut at 15k, 25k and 50k, Beta (100k, the seed) never", s.neighbourTracks === 2 && s.limits.every((l) => l.tracks === 2 && l.artists === 1) && s.bigNeighbours.length === 1, JSON.stringify(s.limits));
  check("4 searches in the window (the 5th is outside), 2 found as songs, 1 as an artist, 1 not in the library",
    s.searches.length === 4 && s.searches.filter((x) => x.found).length === 2 && s.searches.filter((x) => x.artistFound).length === 1 && s.searches.filter((x) => !x.found && !x.artistFound).length === 1, `${s.searches.length} searches`);
  const eps = s.searches.find((x) => x.query === "Epsilon Artist");
  check("the artist-only search finds Epsilon's 2 tracks, 2 playable, 0 fingerprinted", eps?.artistFound?.tracks === 2 && eps.artistFound.playable === 2 && eps.artistFound.withSound === 0, JSON.stringify(eps?.artistFound));
  const beta = s.searches.find((x) => x.query.startsWith("Beta")), gamma = s.searches.find((x) => x.query.startsWith("Gamma"));
  check("Beta search: found, has a fingerprint; Gamma search: found, has none", !!beta?.found?.hasSound && !!gamma?.found && !gamma.found.hasSound);
  check("new-song marker: Beta search (stored 5 min after it) is new; Gamma search (stored 4 h before it) is not", !!beta?.found && isNewSong(beta.at, beta.found.storedAt) && !!gamma?.found && !isNewSong(gamma.at, gamma.found.storedAt));
  check("missing by day: 10-22 -> 6, 10-21 -> 2, 10-19 -> 5", JSON.stringify(s.missingByDay.map((d) => [d.day, d.n])) === JSON.stringify([["2026-10-22", 6], ["2026-10-21", 2], ["2026-10-19", 5]]), JSON.stringify(s.missingByDay.map((d) => [d.day, d.n])));
  check("missing artists: Alpha 5, Gamma 3, then Delta 2 and Epsilon 2, then Beta 1", s.missingArtists.map((a) => a.n).join() === "5,3,2,2,1", s.missingArtists.map((a) => `${a.artist}:${a.n}`).join());
  const ro2 = new DatabaseSync(file, { readOnly: true });
  const exportFile = path.join(dir, "ids.csv");
  const ex = exportMissing(ro2, exportFile);
  const lines = fs.readFileSync(exportFile, "utf8").split("\n").filter(Boolean);
  const exportedIds = new Set(lines.slice(1).map((l) => Number(l.split(",")[0])));
  const haveSound = new Set((ro2.prepare("SELECT track_id FROM track_sound").all() as { track_id: number }[]).map((r) => r.track_id));
  let refused = false;
  try { exportMissing(ro2, exportFile); } catch { refused = true; }
  ro2.close();
  check("export: header line, then 12 rows (13 missing, 1 has no Deezer id and is counted, not exported)", lines[0] === "trackId,deezerId" && lines.length === 13 && ex.written === 12 && ex.noDeezerId === 1, `${lines.length - 1} rows, ${ex.noDeezerId} without a Deezer id`);
  check("export: no fingerprinted track is in the list, and every exported row's Deezer id is the track's own", ![...exportedIds].some((id) => haveSound.has(id)) && lines.slice(1).every((l) => { const [i, d] = l.split(",").map(Number); return d >= 7_000_000 && !!i; }));
  check("export: refuses to overwrite an existing file", refused);
  if (process.env.SOUNDMISSING_KEEP) console.log(`(kept ${file})`); else fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed === 0 ? "\nAll checks passed.\n" : `\n${failed} CHECK(S) FAILED.\n`);
  process.exit(failed === 0 ? 0 : 2);
}

function live() {
  const dbPath = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  if (!fs.existsSync(dbPath)) { console.error(`No database at ${dbPath}. Set CRATE_DB_PATH to the file to read.`); process.exit(1); }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const total = (db.prepare(`SELECT COUNT(*) n FROM tracks t WHERE ${PLAYABLE}`).get() as { n: number }).n;
  if (total < MIN_TRACKS) { console.error(`${dbPath} holds only ${total} playable tracks (needs ${MIN_TRACKS}). Refusing: this is not the live library.`); process.exit(1); }
  const s = analyze(db, process.env.SOUNDMISSING_NOW ? new Date(process.env.SOUNDMISSING_NOW) : new Date(), HOURS);
  const exportArg = process.argv.indexOf("--export");
  let exported: { written: number; noDeezerId: number } | null = null;
  if (exportArg >= 0) {
    const file = process.argv[exportArg + 1];
    if (!file || file.startsWith("--")) { console.error("--export needs a file name, e.g. --export ~/ids-to-fingerprint.csv"); process.exit(1); }
    try { exported = exportMissing(db, file); } catch (e) { console.error((e as Error).message); process.exit(1); }
    if (exported.written + exported.noDeezerId !== s.missing) { console.error(`EXPORT CONTROL FAILED: ${exported.written} + ${exported.noDeezerId} is not the ${s.missing} tracks missing a fingerprint.`); process.exit(2); }
  }
  db.close();

  console.log(`\nSOUND MISSING  -  last ${s.hours} h (${s.since.slice(0, 16)} to ${s.until.slice(0, 16)} UTC)`);
  console.log(`Library now: ${s.playable} playable, ${s.withSound} (${pct(s.withSound, s.playable)}) fingerprinted, ${s.missing} (${pct(s.missing, s.playable)}) NOT.`);
  console.log("\nCONTROLS (the numbers must add up)");
  check("fingerprinted + missing = playable", s.withSound + s.missing === s.playable);
  check("missing split by day, tempo and source each add up", s.missingByDay.reduce((a, d) => a + d.n, 0) === s.missing && sum(s.missingByBand) === s.missing && sum(s.missingBySource) === s.missing);
  check("new tracks split by day, hour, fan tier and who-brought-them each add up",
    s.byDayNew.reduce((a, d) => a + d.total, 0) === s.newTracks && s.byHour.reduce((a, h) => a + h.n, 0) === s.newTracks && sum(s.byTier) === s.newTracks && sum(s.byKind) === s.newTracks);
  check("after-a-search + no-search-just-before = new tracks", s.nearSearch + s.notNearSearch === s.newTracks);
  check("the per-artist rows add up to the new tracks", s.artists.reduce((a, r) => a + r.n, 0) === s.newTracks);
  if (failed) console.log("\n*** A CONTROL FAILED - do not use the numbers below. ***\n");

  console.log(`\n1. ADDED  -  ${s.newTracks} tracks first stored in the window; ${s.newPlayable} playable now, ${s.newWithSound} of those fingerprinted, ${s.newPlayable - s.newWithSound} playable with NO fingerprint`);
  console.log(`   ${"day".padEnd(11)} ${"added".padStart(6)} ${"playable".padStart(9)} ${"fingerpr".padStart(9)} ${"no fingerprint".padStart(15)}`);
  for (const d of s.byDayNew) console.log(`   ${d.day.padEnd(11)} ${String(d.total).padStart(6)} ${String(d.playable).padStart(9)} ${String(d.withSound).padStart(9)} ${String(d.playableMissing).padStart(15)}`);
  console.log(`   stored within 10 min after a tester search: ${s.nearSearch};  no search just before: ${s.notNearSearch}   (time-matching, not proof of which job)`);
  if (s.hours <= 48) for (const h of s.byHour) console.log(`   ${h.hour.replace("T", " ")}:00   ${String(h.n).padStart(5)}   (${h.notNear} with no search just before)`);

  console.log(`\n2. WHO BROUGHT THEM IN  -  ${Object.entries(s.byKind).map(([k, v]) => `${k} ${v}`).join(" | ")}`);
  console.log(`   (grown from = the artist searched or added; neighbour = one of the ten Deezer neighbours saved when that growth ran; unattributed = no saved link)`);
  console.log(`   artists grown from inside the window: ${s.seedsGrown.length}`);
  for (const g of s.seedsGrown.slice(-40)) console.log(`   ${g.at.slice(5, 16).replace("T", " ")}  ${g.name.slice(0, 28).padEnd(28)} own catalogue +${g.own}   neighbours +${g.neighbours} (from ${g.neighbourArtists} artists)`);
  console.log(`\n   top artists by new tracks (grouped by artist, joint credits included):`);
  console.log(`   ${"new".padStart(4)} ${"playable".padStart(8)} ${"fingerpr".padStart(8)} ${"fans".padStart(8)}  artist / kind`);
  for (const a of s.artists.slice(0, 25)) console.log(`   ${String(a.n).padStart(4)} ${String(a.playable).padStart(8)} ${String(a.withSound).padStart(8)} ${String(a.fans ?? "?").padStart(8)}  ${a.artist.slice(0, 28).padEnd(28)} ${a.kind}${a.seed ? " of " + a.seed : ""}`);
  if (s.artists.length > 25) console.log(`   ... and ${s.artists.length - 25} more artists`);

  console.log(`\n3. FANS  -  all new tracks: ${Object.entries(s.byTier).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
  console.log(`   If neighbours over a fan limit had been skipped (the searched artist is never limited, unknown fans never removed), out of ${s.neighbourTracks} neighbour tracks:`);
  for (const l of s.limits) console.log(`     over ${String(l.limit).padStart(6)} fans: ${String(l.tracks).padStart(4)} tracks (${pct(l.tracks, s.neighbourTracks)}) from ${l.artists} artists`);
  if (s.bigNeighbours.length) {
    console.log(`   neighbour artists over 50k fans (judge each yourself - fame is not the same as commercial):`);
    for (const a of s.bigNeighbours.slice(0, 40)) console.log(`     ${String(a.n).padStart(4)} tracks  ${String(a.fans).padStart(8)} fans  ${a.artist.slice(0, 30).padEnd(30)} neighbour of ${a.seed}`);
  }

  const found = s.searches.filter((x) => x.found), artistOnly = s.searches.filter((x) => x.artistFound), none = s.searches.filter((x) => !x.found && !x.artistFound);
  console.log(`\n4. SEARCHES in the window: ${s.searches.length}  by ${Object.entries(s.searchers).map(([k, v]) => `${k} ${v}`).join(", ") || "nobody"}`);
  console.log(`   matched to a song: ${found.length} (${found.filter((x) => isNewSong(x.at, x.found!.storedAt)).length} were NEW songs this search added, ${found.filter((x) => isNewSong(x.at, x.found!.storedAt) && !x.found!.hasSound).length} of those with no fingerprint; ${found.filter((x) => !x.found!.hasSound).length} songs without a fingerprint in all);  artist only: ${artistOnly.length};  not found: ${none.length}`);
  console.log(`   (matched by their text - a search made by tapping a picker row carries an id this cannot see)`);
  for (const x of s.searches.slice(-40)) {
    const f = x.found, a = x.artistFound;
    const tail = f
      ? `${f.hasSound ? "fingerprinted" : "NO FINGERPRINT"} | ${f.source} | ${f.keyKnown ? "key" : "no key"} | stored ${f.storedAt.slice(5, 16).replace("T", " ")}${isNewSong(x.at, f.storedAt) ? " (NEW SONG: this search added it)" : ""}${f.playable ? "" : " | not playable"}`
      : a ? `ARTIST search: ${a.tracks} tracks stored, ${a.playable} playable, ${a.withSound} fingerprinted` : "not found";
    console.log(`   ${x.at.slice(5, 16).replace("T", " ")}  ${x.who.slice(0, 10).padEnd(10)} ${x.query.slice(0, 38).padEnd(38)} ${tail}`);
  }

  console.log(`\n5. NO FINGERPRINT, whole library  -  ${s.missing} playable tracks`);
  console.log(`   by day first stored (newest first): ${s.missingByDay.slice(0, 14).map((d) => `${d.day.slice(5)} ${d.n}`).join(" | ")}${s.missingByDay.length > 14 ? ` | older ${s.missingByDay.slice(14).reduce((a, d) => a + d.n, 0)}` : ""}`);
  console.log(`   by tempo:  ${Object.entries(s.missingByBand).map(([k, v]) => `${k} ${v}`).join(" | ")}`);
  console.log(`   by source: ${Object.entries(s.missingBySource).map(([k, v]) => `${k} ${v}`).join(" | ")}`);
  console.log(`   artists with the most missing:`);
  for (const a of s.missingArtists) console.log(`   ${String(a.n).padStart(5)}  ${a.artist.slice(0, 30).padEnd(30)} ${a.fans ?? "?"} fans`);
  if (exported) console.log(`\nEXPORT: ${exported.written} tracks written for the fingerprint workers; ${exported.noDeezerId} playable tracks have no Deezer id and were left out. (written + left out = the ${s.missing} missing, checked)`);
  console.log(`\nNothing in the database was changed.${exported ? " The only thing written is the list file." : ""}\n`);
  if (failed) process.exit(2);
}

if (SELFTEST) selftest(); else live();
