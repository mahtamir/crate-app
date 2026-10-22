// What came into the library lately, which artists brought it, what testers searched, and which playable
// tracks still have no sound fingerprint. Read-only: the database is opened read-only, nothing is written.
//
//   npm run soundmissing                 the last 24 hours
//   npm run soundmissing -- --hours 12   a shorter window ("last night")
//   npm run soundmissing -- --selftest   a made-up library with answers known in advance
//
// Times are UTC, as stored. THE DATABASE DOES NOT RECORD WHICH JOB STORED A TRACK, so "off-time" is shown
// the only way it can be: a track stored within 10 minutes AFTER a tester's search is counted as growth from
// that search (growth runs in the background right behind it); any other is "no search just before" - the
// overnight job, a slow growth run, or a script. That is time-matching, not proof, and the 10 minutes was
// fixed before the first run.
//
// `analyzed_at` is the day a track was first stored, but saveTrack rewrites it when a better source replaces
// the analysis, so a few old tracks can read as new.
//
// Known-answer controls: --selftest builds a library whose counts are fixed by construction and checks every
// number; a live run checks that its own numbers add up (fingerprinted + missing = playable, the by-day,
// by-tempo and by-hour splits each sum to their total). A failed control prints FAIL and exits 2.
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

interface Summary {
  hours: number; since: string; until: string;
  playable: number; withSound: number; missing: number;
  newTracks: number; newPlayable: number; newWithSound: number; nearSearch: number; notNearSearch: number;
  byHour: { hour: string; n: number; notNear: number }[];
  byTier: Record<string, number>;
  byHow: Record<string, number>;
  artists: { artist: string; n: number; playable: number; withSound: number; fans: number | null; how: string }[];
  searches: { at: string; who: string; query: string; found: null | { artist: string; title: string; source: string; playable: boolean; hasSound: boolean; storedAt: string; keyKnown: boolean } }[];
  missingByDay: { day: string; n: number }[];
  missingByBand: Record<string, number>;
  missingBySource: Record<string, number>;
  missingArtists: { artist: string; n: number; fans: number | null }[];
}

/** A song stored within 10 minutes AFTER the search that asked for it was new to the library when searched. */
const isNewSong = (searchAt: string, storedAt: string) => { const d = Date.parse(storedAt) - Date.parse(searchAt); return d >= 0 && d <= NEAR_SEARCH_MS; };
const tierOf = (fans: number | null) => (fans === null ? "unknown" : fans < 5000 ? "under 5k" : fans <= 50000 ? "5k-50k" : "over 50k");
const bandOf = (bpm: number) => (bpm < 100 ? "under 100" : bpm < 115 ? "100-115" : bpm < 135 ? "115-135" : bpm < 150 ? "135-150" : "150 and over");

function analyze(db: DatabaseSync, now: Date, hours: number, seedsFile: string | null): Summary {
  const until = now.toISOString();
  const since = new Date(now.getTime() - hours * 3600_000).toISOString();
  const one = (sql: string, ...p: any[]) => (db.prepare(sql).get(...p) as { n: number }).n;
  const hasTable = (name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const soundJoin = hasTable("track_sound") ? "LEFT JOIN track_sound s ON s.track_id = t.id" : "LEFT JOIN (SELECT NULL AS track_id) s ON 1 = 0";

  const playable = one(`SELECT COUNT(*) n FROM tracks t WHERE ${PLAYABLE}`);
  const missing = one(`SELECT COUNT(*) n FROM tracks t ${soundJoin} WHERE ${PLAYABLE} AND s.track_id IS NULL`);

  // Searches, all time (for "who searched them") and inside the window (for the list).
  const searchRows = hasTable("usage_events")
    ? (db.prepare("SELECT e.detail, e.created_at, COALESCE(d.name, '?') AS who FROM usage_events e LEFT JOIN devices d ON d.device_id = e.device_id WHERE e.event_type = 'search' AND e.detail IS NOT NULL ORDER BY e.created_at").all() as { detail: string; created_at: string; who: string }[])
    : [];
  const searchedText = [...new Set(searchRows.map((r) => normalize(String(r.detail))))];
  const searchTimes = searchRows.map((r) => Date.parse(r.created_at)).filter((x) => Number.isFinite(x));

  const seeds = new Set<string>();
  if (seedsFile && fs.existsSync(seedsFile)) {
    for (const l of fs.readFileSync(seedsFile, "utf8").split("\n")) { const t = l.trim(); if (t && !t.startsWith("#")) seeds.add(normalize(t)); }
  }
  const grownFrom = new Set<number>(hasTable("expanded_artists") ? (db.prepare("SELECT deezer_artist_id id FROM expanded_artists").all() as { id: number }[]).map((r) => r.id) : []);
  const howIn = (artist: string, id: number | null) => {
    const key = normalize(artist);
    if (seeds.has(key)) return "on your list (seeds.txt)";
    if (key.length > 3 && searchedText.some((s) => s.includes(key))) return "a tester searched them";
    return id !== null && grownFrom.has(id) ? "came in alone, then grew" : "RELATED ARTIST - nobody chose them";
  };

  // What was first stored inside the window.
  const fresh = db.prepare(
    `SELECT t.artist, t.artist_norm, t.deezer_artist_id id, t.artist_fans fans, t.analyzed_at at,
            (CASE WHEN ${PLAYABLE} THEN 1 ELSE 0 END) playable, (CASE WHEN s.track_id IS NULL THEN 0 ELSE 1 END) hasSound
     FROM tracks t ${soundJoin} WHERE t.analyzed_at >= ? AND t.analyzed_at <= ?`
  ).all(since, until) as { artist: string; artist_norm: string; id: number | null; fans: number | null; at: string; playable: number; hasSound: number }[];

  const nearSearch = (iso: string) => { const t = Date.parse(iso); return searchTimes.some((s) => t - s >= 0 && t - s <= NEAR_SEARCH_MS); };
  const hourMap = new Map<string, { n: number; notNear: number }>();
  const tier: Record<string, number> = {}, how: Record<string, number> = {};
  const art = new Map<string, { artist: string; n: number; playable: number; withSound: number; fans: number | null; id: number | null }>();
  let near = 0, notNear = 0, newPlayable = 0, newWithSound = 0;
  for (const f of fresh) {
    const isNear = nearSearch(f.at);
    if (isNear) near++; else notNear++;
    const h = hourMap.get(f.at.slice(0, 13)) ?? { n: 0, notNear: 0 };
    h.n++; if (!isNear) h.notNear++;
    hourMap.set(f.at.slice(0, 13), h);
    if (f.playable) newPlayable++;
    if (f.playable && f.hasSound) newWithSound++;
    tier[tierOf(f.fans)] = (tier[tierOf(f.fans)] ?? 0) + 1;
    const a = art.get(f.artist_norm) ?? { artist: f.artist, n: 0, playable: 0, withSound: 0, fans: f.fans, id: f.id };
    a.n++; if (f.playable) a.playable++; if (f.playable && f.hasSound) a.withSound++;
    if (f.fans !== null && (a.fans === null || f.fans > a.fans)) a.fans = f.fans;
    art.set(f.artist_norm, a);
  }
  const artists = [...art.values()].sort((x, y) => y.n - x.n).map((a) => ({ ...a, how: howIn(a.artist, a.id) }));
  for (const a of artists) how[a.how] = (how[a.how] ?? 0) + a.n;

  // Searches inside the window, each matched by its text to the best stored track (the same idea as the
  // app's own text lookup; a search made by tapping a picker row carries an id this cannot see).
  const searches: Summary["searches"] = [];
  for (const r of searchRows.filter((r) => r.created_at >= since && r.created_at <= until)) {
    const words = normalize(r.detail).split(" ").filter((w) => w.length > 1);
    let found: Summary["searches"][number]["found"] = null;
    if (words.length) {
      const longest = words.reduce((a, b) => (b.length > a.length ? b : a));
      const rows = db.prepare(
        `SELECT t.id, t.artist, t.title, t.source, t.pitch, t.analyzed_at, (CASE WHEN ${PLAYABLE} THEN 1 ELSE 0 END) playable, (CASE WHEN s.track_id IS NULL THEN 0 ELSE 1 END) hasSound
         FROM tracks t ${soundJoin} WHERE t.artist_norm LIKE ? OR t.title_norm LIKE ?`
      ).all(`%${longest}%`, `%${longest}%`) as any[];
      const hits = rows.filter((t) => queryMatchesTrack(r.detail, t.artist, t.title))
        .sort((a, b) => b.playable - a.playable || b.hasSound - a.hasSound || (a.source === "reccobeats" ? -1 : 1) - (b.source === "reccobeats" ? -1 : 1));
      if (hits[0]) found = { artist: hits[0].artist, title: hits[0].title, source: hits[0].source, playable: !!hits[0].playable, hasSound: !!hits[0].hasSound, storedAt: hits[0].analyzed_at, keyKnown: hits[0].pitch !== null };
    }
    searches.push({ at: r.created_at, who: r.who, query: r.detail, found });
  }

  // Playable tracks with no fingerprint, split four ways.
  const miss = db.prepare(`SELECT t.artist, t.artist_norm, t.artist_fans fans, t.bpm, t.source, t.analyzed_at at FROM tracks t ${soundJoin} WHERE ${PLAYABLE} AND s.track_id IS NULL`)
    .all() as { artist: string; artist_norm: string; fans: number | null; bpm: number; source: string; at: string }[];
  const dayMap = new Map<string, number>(), band: Record<string, number> = {}, src: Record<string, number> = {};
  const mArt = new Map<string, { artist: string; n: number; fans: number | null }>();
  for (const m of miss) {
    dayMap.set(m.at.slice(0, 10), (dayMap.get(m.at.slice(0, 10)) ?? 0) + 1);
    band[bandOf(m.bpm)] = (band[bandOf(m.bpm)] ?? 0) + 1;
    src[m.source] = (src[m.source] ?? 0) + 1;
    const a = mArt.get(m.artist_norm) ?? { artist: m.artist, n: 0, fans: m.fans };
    a.n++; mArt.set(m.artist_norm, a);
  }

  return {
    hours, since, until, playable, withSound: playable - missing, missing,
    newTracks: fresh.length, newPlayable, newWithSound, nearSearch: near, notNearSearch: notNear,
    byHour: [...hourMap.entries()].sort().map(([hour, v]) => ({ hour, n: v.n, notNear: v.notNear })),
    byTier: tier, byHow: how, artists, searches,
    missingByDay: [...dayMap.entries()].sort().reverse().map(([day, n]) => ({ day, n })),
    missingByBand: band, missingBySource: src,
    missingArtists: [...mArt.values()].sort((a, b) => b.n - a.n).slice(0, 15),
  };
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
  const plant = (group: string, count: number, at: string, fans: number, playableCount: number, vectored: number[], artistId: number) => {
    ids[group] = [];
    for (let i = 0; i < count; i++) {
      serial++;
      const t = edb.saveTrack(
        { artist: `${group} Artist`, title: `${group} Title ${i}`, isrc: `TEST${String(serial).padStart(8, "0")}`, deezerId: 7_000_000 + serial, deezerArtistId: artistId, reccobeatsId: null, spotifyId: null, previewUrl: i < playableCount ? `https://cdn.example/${serial}.mp3` : null, coverUrl: null, artistFans: fans, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] },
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
  plant("Beta", 6, "2026-10-22T09:00:00.000Z", 100000, 4, [0, 1, 2], 200);            // 2 unplayable; 4 playable, 3 with vector
  plant("Gamma", 3, "2026-10-22T03:00:00.000Z", 3000, 3, [], 300);                    // no search just before
  plant("Delta", 2, "2026-10-21T11:00:00.000Z", 3000, 2, [], 400);                    // one hour outside the window
  plant("Epsilon", 2, "2026-10-22T09:30:00.000Z", 80000, 2, [], 500);                 // 35 min after the last search
  edb.markArtistExpanded(200, "Beta Artist");
  raw.prepare("INSERT INTO devices (device_id, name, invite_code, created_at, last_seen_at) VALUES ('dev-1', 'Tester', 'X', '2026-10-01', '2026-10-01')").run();
  const ev = (at: string, q: string) => raw.prepare("INSERT INTO usage_events (device_id, event_type, detail, created_at) VALUES ('dev-1', 'search', ?, ?)").run(q, at);
  ev("2026-10-22T08:55:00.000Z", "Beta Artist - Beta Title 0");   // 5 min before Beta: has a vector
  ev("2026-10-22T07:00:00.000Z", "Gamma Artist - Gamma Title 1"); // stored, no vector
  ev("2026-10-22T06:00:00.000Z", "Nobody - Nothing");             // not in the library
  ev("2026-10-20T10:00:00.000Z", "Alpha Artist - Alpha Title 1"); // outside the window
  raw.close();

  const ro = new DatabaseSync(file, { readOnly: true });
  const s = analyze(ro, new Date("2026-10-22T12:00:00.000Z"), 24, null);
  ro.close();
  console.log("\nSOUND MISSING  -  SELFTEST on a made-up library (answers fixed by construction)\n");
  check("playable tracks 21, fingerprinted 8, missing 13", s.playable === 21 && s.withSound === 8 && s.missing === 13, `${s.playable} / ${s.withSound} / ${s.missing}`);
  check("stored in the window: 11, of which 9 playable, 3 fingerprinted", s.newTracks === 11 && s.newPlayable === 9 && s.newWithSound === 3, `${s.newTracks} / ${s.newPlayable} / ${s.newWithSound}`);
  check("the track stored 1 hour before the window and the 2-days-old ones are left out", !s.artists.some((a) => a.artist === "Delta Artist" || a.artist === "Alpha Artist"));
  check("after a search: 6 (Beta, 5 min after); no search just before: 5 (Gamma 3, Epsilon 2)", s.nearSearch === 6 && s.notNearSearch === 5, `${s.nearSearch} / ${s.notNearSearch}`);
  check("by hour: 03 -> 3, 09 -> 8", JSON.stringify(s.byHour.map((h) => [h.hour, h.n])) === JSON.stringify([["2026-10-22T03", 3], ["2026-10-22T09", 8]]), JSON.stringify(s.byHour.map((h) => [h.hour, h.n])));
  check("by fans: over 50k 8, under 5k 3", s.byTier["over 50k"] === 8 && s.byTier["under 5k"] === 3 && sum(s.byTier) === 11, JSON.stringify(s.byTier));
  check("how they got in: searched 9, related 2", s.byHow["a tester searched them"] === 9 && s.byHow["RELATED ARTIST - nobody chose them"] === 2, JSON.stringify(s.byHow));
  check("artists ordered Beta 6, Gamma 3, Epsilon 2", s.artists.map((a) => `${a.artist}:${a.n}`).join() === "Beta Artist:6,Gamma Artist:3,Epsilon Artist:2", s.artists.map((a) => `${a.artist}:${a.n}`).join());
  check("3 searches in the window (the 4th is outside), 2 found, 1 not in the library", s.searches.length === 3 && s.searches.filter((x) => x.found).length === 2, `${s.searches.length} searches`);
  const beta = s.searches.find((x) => x.query.startsWith("Beta")), gamma = s.searches.find((x) => x.query.startsWith("Gamma"));
  check("Beta search: found, has a fingerprint; Gamma search: found, has none", !!beta?.found?.hasSound && !!gamma?.found && !gamma.found.hasSound);
  check("new-song marker: Beta search (stored 5 min after it) is new; Gamma search (stored 4 h before it) is not", !!beta?.found && isNewSong(beta.at, beta.found.storedAt) && !!gamma?.found && !isNewSong(gamma.at, gamma.found.storedAt));
  check("missing by day: 10-22 -> 6, 10-21 -> 2, 10-19 -> 5", JSON.stringify(s.missingByDay.map((d) => [d.day, d.n])) === JSON.stringify([["2026-10-22", 6], ["2026-10-21", 2], ["2026-10-19", 5]]), JSON.stringify(s.missingByDay.map((d) => [d.day, d.n])));
  check("missing artists: Alpha 5, Gamma 3, then Delta 2 and Epsilon 2, then Beta 1", s.missingArtists.map((a) => a.n).join() === "5,3,2,2,1", s.missingArtists.map((a) => `${a.artist}:${a.n}`).join());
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
  const seedsFile = process.env.CRATE_SEEDS_PATH || path.resolve(process.cwd(), "data", "seeds.txt");
  const s = analyze(db, process.env.SOUNDMISSING_NOW ? new Date(process.env.SOUNDMISSING_NOW) : new Date(), HOURS, seedsFile);
  db.close();

  console.log(`\nSOUND MISSING  -  last ${s.hours} h (${s.since.slice(0, 16)} to ${s.until.slice(0, 16)} UTC)`);
  console.log(`Library: ${s.playable} playable, ${s.withSound} (${pct(s.withSound, s.playable)}) fingerprinted, ${s.missing} (${pct(s.missing, s.playable)}) NOT.`);
  console.log("\nCONTROLS (the numbers must add up)");
  check("fingerprinted + missing = playable", s.withSound + s.missing === s.playable);
  check("missing split by day adds up", s.missingByDay.reduce((a, d) => a + d.n, 0) === s.missing);
  check("missing split by tempo adds up", sum(s.missingByBand) === s.missing);
  check("missing split by source adds up", sum(s.missingBySource) === s.missing);
  check("new tracks split by hour, by fan tier and by 'how in' each add up", s.byHour.reduce((a, h) => a + h.n, 0) === s.newTracks && sum(s.byTier) === s.newTracks && sum(s.byHow) === s.newTracks);
  check("after-a-search + no-search-just-before = new tracks", s.nearSearch + s.notNearSearch === s.newTracks);
  if (failed) { console.log("\n*** A CONTROL FAILED - do not use the numbers below. ***\n"); }

  console.log(`\n1. WHAT CAME IN  -  ${s.newTracks} tracks first stored in the window (${s.newPlayable} playable, ${s.newWithSound} of those fingerprinted)`);
  console.log(`   stored within 10 min after a tester search: ${s.nearSearch};  no search just before: ${s.notNearSearch}   (time-matching, not proof of which job)`);
  for (const h of s.byHour) console.log(`   ${h.hour.replace("T", " ")}:00   ${String(h.n).padStart(5)}   ${"#".repeat(Math.min(40, Math.ceil(h.n / Math.max(1, Math.ceil(s.newTracks / 400)))))}   (${h.notNear} with no search just before)`);

  console.log(`\n2. WHICH ARTISTS  -  by fans: ${Object.entries(s.byTier).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`);
  console.log(`   how they got in (tracks): ${Object.entries(s.byHow).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" | ") || "none"}`);
  console.log(`   ${"new".padStart(4)} ${"playable".padStart(8)} ${"fingerpr".padStart(8)} ${"fans".padStart(8)}  artist / how in`);
  for (const a of s.artists.slice(0, 25)) console.log(`   ${String(a.n).padStart(4)} ${String(a.playable).padStart(8)} ${String(a.withSound).padStart(8)} ${String(a.fans ?? "?").padStart(8)}  ${a.artist.slice(0, 28).padEnd(28)} ${a.how}`);
  if (s.artists.length > 25) console.log(`   ... and ${s.artists.length - 25} more artists`);

  console.log(`\n3. SEARCHES in the window: ${s.searches.length}  (matched to the library by their text - a search made by tapping a picker row may differ)`);
  const found = s.searches.filter((x) => x.found);
  console.log(`   found in the library: ${found.length} (${found.filter((x) => isNewSong(x.at, x.found!.storedAt)).length} of them NEW songs this search added, ${found.filter((x) => isNewSong(x.at, x.found!.storedAt) && !x.found!.hasSound).length} of those with no fingerprint);  of those fingerprinted: ${found.filter((x) => x.found!.hasSound).length}, NOT: ${found.filter((x) => !x.found!.hasSound).length};  not found: ${s.searches.length - found.length}`);
  for (const x of s.searches.slice(-40)) {
    const f = x.found;
    const isNew = f ? isNewSong(x.at, f.storedAt) : false;
    console.log(`   ${x.at.slice(5, 16).replace("T", " ")}  ${x.who.slice(0, 10).padEnd(10)} ${x.query.slice(0, 38).padEnd(38)} ${f ? `${f.hasSound ? "fingerprinted" : "NO FINGERPRINT"} | ${f.source} | ${f.keyKnown ? "key" : "no key"} | stored ${f.storedAt.slice(5, 16).replace("T", " ")}${isNew ? " (NEW SONG: this search added it)" : ""}${f.playable ? "" : " | not playable"}` : "not in library"}`);
  }

  console.log(`\n4. NO FINGERPRINT  -  ${s.missing} playable tracks`);
  console.log(`   by day first stored (newest first): ${s.missingByDay.slice(0, 14).map((d) => `${d.day.slice(5)} ${d.n}`).join(" | ")}${s.missingByDay.length > 14 ? ` | older ${s.missingByDay.slice(14).reduce((a, d) => a + d.n, 0)}` : ""}`);
  console.log(`   by tempo:  ${Object.entries(s.missingByBand).map(([k, v]) => `${k} ${v}`).join(" | ")}`);
  console.log(`   by source: ${Object.entries(s.missingBySource).map(([k, v]) => `${k} ${v}`).join(" | ")}`);
  console.log(`   artists with the most missing:`);
  for (const a of s.missingArtists) console.log(`   ${String(a.n).padStart(5)}  ${a.artist.slice(0, 30).padEnd(30)} ${a.fans ?? "?"} fans`);
  console.log(`   At about 1,000 tracks per 10 minutes per machine (the 10-21 run), ${s.missing} tracks is about ${Math.ceil(s.missing / 100)} machine-minutes.`);
  console.log("\nNothing was changed.\n");
  if (failed) process.exit(2);
}

if (SELFTEST) selftest(); else live();
