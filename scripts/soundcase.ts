// For ONE song at a time: what does the sound-ordered list really offer, and how does it compare with
// everything in the library that could have matched? Read-only: prints, applies nothing, writes nothing.
//
//   npm run soundcase                          the default seeds (Ignez - A Love Dream and a few more)
//   npm run soundcase -- "Artist - Title" ...  your own songs
//   npm run soundcase -- --selftest            a made-up library with answers known in advance
//
// WHY. A card's number is the cosine between two tracks on a fixed ruler, so it cannot say "even the best of
// these is only so-so". Here, for each song, the closest tracks in the WHOLE tempo-matched pool are laid next
// to what the engine actually shows. Two things come out:
//   - how far above the pool's ordinary spread the best results sit (z, in standard deviations) and how
//     many tracks in the pool are really close (0.85+, 0.90+). A song with real twins has a handful far above
//     the rest; a song with none has a smooth slope and nothing near 0.90;
//   - whether the closest tracks in the pool are in the engine's list at all (the engine re-orders only the
//     best 80 by the old score, so a very close track the old score ranked low is never shown).
// The pool is every playable, fingerprinted track inside the engine's tempo gate (+-6.5%, also half and
// double time), the seed excluded. A song the library has never stored cannot be checked: search it once.
//
// CONTROLS (answers known in advance) run first; if one fails the numbers are NOT TO BE USED, exit code 2.
import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const SELFTEST = process.argv.includes("--selftest");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const DEFAULT_SEEDS = ["Ignez - A Love Dream", "Ignez - Euphoria", "Fred again.. - I Luv U", "100hz - The Field", "John Tejada - Feel It", "Front 242 - Matrix MegaHertz"];
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const RANKED_CEILING = 400, TEMPO_GATE = 0.065, DIM = 1280;

let state = 20261110;
const rnd = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
function toHalf(x: number): number {
  const f = new Float32Array(1); const u = new Uint32Array(f.buffer); f[0] = x;
  const b = u[0], sign = (b >>> 16) & 0x8000; let exp = ((b >>> 23) & 0xff) - 127 + 15; let man = b & 0x7fffff;
  if (exp <= 0) { if (exp < -10) return sign; man = (man | 0x800000) >> (1 - exp); if (man & 0x1000) man += 0x2000; return sign | (man >> 13); }
  if (exp >= 31) return sign | 0x7c00;
  if (man & 0x1000 && ((man & 0x2fff) !== 0x1000 || man & 0x2000)) { man += 0x2000; if (man & 0x800000) { man = 0; exp++; } }
  return exp >= 31 ? sign | 0x7c00 : sign | (exp << 10) | (man >> 13);
}
const halfBytes = (v: number[]) => { const o = new Uint8Array(DIM * 2); v.forEach((x, i) => { const h = toHalf(x); o[2 * i] = h & 0xff; o[2 * i + 1] = h >> 8; }); return o; };
const letters = (n: number) => { let s = ""; n += 26 * 26; while (n > 0) { s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); } return s; };

const quant = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "n/a");
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "n/a");
const f3 = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "n/a");

let failedControls = 0;
const lines: string[] = [];
const out = (s = "") => lines.push(s);
const control = (name: string, ok: boolean, detail = "") => { out(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failedControls++; };

async function main() {
  let dbPath = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  let tmpDir = "";
  if (SELFTEST) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-soundcase-"));
    dbPath = path.join(tmpDir, "test.sqlite");
    process.env.CRATE_DB_PATH = dbPath;
  } else {
    if (!fs.existsSync(dbPath)) { console.error(`No database at ${dbPath}. Nothing was created. Set CRATE_DB_PATH to the file to read.`); process.exit(1); }
    const probe = new DatabaseSync(dbPath, { readOnly: true });
    const n = (probe.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''").get() as { n: number }).n;
    probe.close();
    if (n < MIN_TRACKS) { console.error(`${dbPath} holds only ${n} playable tracks (needs ${MIN_TRACKS}). Refusing: this is not the live library.`); process.exit(1); }
  }

  const db = await import("../engine/db");
  const { findMatches, lastSoundOutcome, scoreCandidate, blockedByGenre, tempoWindow } = await import("../engine/match");
  const { normalize } = await import("../engine/normalize");
  const { decodeSound, cosine, soundRange, soundScore } = await import("../engine/sound");
  // The live app runs with the genre guard on; the made-up library turns it on too so the guard can be checked.
  if (SELFTEST) process.env.CRATE_GENRE_GUARD = "1";
  type Track = NonNullable<ReturnType<typeof db.findByDbId>>;

  // The made-up library: 300 tracks, 3 scenes (cosine 0.735 inside a scene, about 0 across), tempo 120-128.
  // Seed A (track 0) also has 8 planted TWINS - tracks 300-307, A's vector plus a little noise (cosine ~0.98).
  // Seed B (track 100, scene 1) has none. So the answers are known: A has 8 tracks at 0.90+, B has none.
  const twinIds: number[] = [], twinCIds: number[] = [];
  let seedA = "", seedB = "", seedC = "", genreTwinId = -1;
  if (SELFTEST) {
    const centres = [0, 1, 2].map(() => Array.from({ length: DIM }, gauss));
    const rows: { trackId: number; dim: number; vec: Uint8Array }[] = [];
    const vecs: number[][] = [];
    const save = (n: number, vec: number[], artist?: string, genres: string[] = []) => {
      const saved = db.saveTrack(
        { artist: artist ?? `Artist ${letters(n)}`, title: `Title ${letters(n)}`, isrc: `TEST${String(n).padStart(8, "0")}`, deezerId: 1_000_000 + n, deezerArtistId: 5_000_000 + n, reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.example/${n}.mp3`, coverUrl: null, artistFans: 1000, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres },
        { bpm: 120 + rnd() * 8, pitch: Math.floor(rnd() * 12), mode: rnd() < 0.5 ? 1 : 0, energy: rnd(), danceability: rnd(), instrumentalness: rnd(), valence: rnd(), acousticness: rnd(), loudness: -14 + rnd() * 8 },
        "reccobeats",
      );
      rows.push({ trackId: saved.id, dim: DIM, vec: halfBytes(vec) });
      return saved;
    };
    for (let n = 0; n < 300; n++) { const v = centres[n % 3].map((x) => x + 0.6 * gauss()); vecs.push(v); save(n, v); }
    for (let t = 0; t < 8; t++) { const s = save(300 + t, vecs[0].map((x) => x + 0.25 * gauss())); twinIds.push(s.id); }
    // Seed C (track 200) has 8 twins too, but five of them are traps for the engine's own rules: four are
    // by ONE artist (only 3 survive the per-artist cap, so exactly one is cut), one is tagged Rock (the genre
    // guard blocks it), and three are ordinary. Known answer: 6 reach the list, 1 is cut by the cap, 1 is blocked.
    for (let t = 0; t < 4; t++) { const s = save(312 + t, vecs[200].map((x) => x + 0.25 * gauss()), "Artist capped"); twinCIds.push(s.id); }
    // Genres are not stored by saveTrack; they arrive with the release lookup, so they are attached the same way here.
    { const s = save(316, vecs[200].map((x) => x + 0.25 * gauss())); db.attachRelease(s.id, null, ["Rock"]); twinCIds.push(s.id); genreTwinId = s.id; }
    for (let t = 0; t < 3; t++) { const s = save(317 + t, vecs[200].map((x) => x + 0.25 * gauss())); twinCIds.push(s.id); }
    db.saveSoundVectors(rows);
    seedA = `Artist ${letters(0)} - Title ${letters(0)}`;
    seedB = `Artist ${letters(100)} - Title ${letters(100)}`;
    seedC = `Artist ${letters(200)} - Title ${letters(200)}`;
  }

  const raw = new DatabaseSync(dbPath, { readOnly: true });
  const inUse = soundRange();
  const seeds = SELFTEST ? [seedA, seedB, seedC] : (args.length ? args : DEFAULT_SEEDS);

  const run = (seed: Track, cap = false) => {
    process.env.CRATE_SOUND_RERANK = "1";
    if (cap) process.env.CRATE_SOUND_CAP_BY_SOUND = "1"; else delete process.env.CRATE_SOUND_CAP_BY_SOUND;
    try { return findMatches(seed, "match", "balanced", RANKED_CEILING, []); } finally { delete process.env.CRATE_SOUND_RERANK; delete process.env.CRATE_SOUND_CAP_BY_SOUND; }
  };

  type Result = {
    query: string; seed: Track | null; hasVector: boolean; reason: string;
    pool: number; mean: number; sd: number; p95: number; p99: number; max: number; n85: number; n90: number;
    closest: { id: number; cos: number }[]; listLen: number; rank: Map<number, number>;
    /** Rank by the OLD score in the full, unlimited list (no sound re-order); a track missing here was removed by a filter. */
    oldRank: Map<number, number>; fullLen: number; poolMs: number;
    /** For each of the closest tracks the list lacks: why. */
    why: Map<number, string>;
    /** The same search with CRATE_SOUND_CAP_BY_SOUND=1: rank of each track, and what the switch measured. */
    rankCap: Map<number, number>; capInfo: { examined: number; swapped: number; headSwapped: number; ms: number } | null;
    /** The first page (16 cards) today and with the cap switch on: sound closeness and the track. */
    page: { off: { id: number; cos: number | undefined; label: string }[]; on: { id: number; cos: number | undefined; label: string }[] };
    /** Each swap, artist by artist: the track that came in, the same artist's track it replaced, and the ranks (400-list). */
    swaps: { artist: string; inTitle: string; inCos: number; inRank: number; outTitle: string; outCos: number; outRank: number }[];
    atRank: { rank: number; cos: number | undefined; score: number; z: number }[];
  };
  const results: Result[] = [];

  for (const query of seeds) {
    const seed = db.findByQuery(query);
    const blank: Result = { query, seed, hasVector: false, reason: "", pool: 0, mean: NaN, sd: NaN, p95: NaN, p99: NaN, max: NaN, n85: 0, n90: 0, closest: [], listLen: 0, rank: new Map(), oldRank: new Map(), fullLen: 0, poolMs: 0, why: new Map(), rankCap: new Map(), capInfo: null, page: { off: [], on: [] }, swaps: [], atRank: [] };
    if (!seed) { blank.reason = "not in the library - search it once in the app first"; results.push(blank); continue; }
    const sv = db.soundVectors([seed.id]).get(seed.id);
    const seedVec = sv ? decodeSound(sv) : null;
    if (!seedVec) { blank.reason = "this song has NO fingerprint yet, so the engine falls back to the old order for it"; results.push(blank); continue; }
    blank.hasVector = true;

    const b = seed.bpm;
    const tPool = Date.now();
    // The engine's own tempo rule (engine/match.ts): a candidate is in when its distance to the seed - direct,
    // or against half or double time - is within max(4, 6.5% of the seed's BPM). In BPM terms that is
    // [b-w, b+w] direct, [(b-w)/2, (b+w)/2] for a half-time candidate and [2b-w, 2b+w] for a double-time one.
    const w = tempoWindow(b);
    const rows = raw.prepare(
      `SELECT t.id id, s.vec vec FROM tracks t JOIN track_sound s ON s.track_id = t.id
       WHERE t.preview_url IS NOT NULL AND t.preview_url != '' AND t.id != ?
         AND ((t.bpm BETWEEN ? AND ?) OR (t.bpm BETWEEN ? AND ?) OR (t.bpm BETWEEN ? AND ?))`,
    ).all(seed.id, b - w, b + w, (b - w) / 2, (b + w) / 2, 2 * b - w, 2 * b + w) as { id: number; vec: Uint8Array }[];
    const cos: { id: number; c: number }[] = [];
    for (const r of rows) { const v = decodeSound(r.vec); if (v) cos.push({ id: r.id, c: cosine(seedVec, v) }); }
    const cs = cos.map((x) => x.c);
    const mean = cs.reduce((s, v) => s + v, 0) / (cs.length || 1);
    const sd = Math.sqrt(cs.reduce((s, v) => s + (v - mean) ** 2, 0) / (cs.length || 1));
    cos.sort((x, y) => y.c - x.c);
    const poolMs = Date.now() - tPool;

    const list = run(seed);
    const o = lastSoundOutcome();
    const rank = new Map(list.map((m, i) => [m.track.id, i + 1]));
    // The same search again with the cap-by-sound switch on, to see what it would change for THIS song.
    const listCap = run(seed, true);
    const capInfo = lastSoundOutcome()?.cap ?? null;
    const rankCap = new Map(listCap.map((m, i) => [m.track.id, i + 1]));
    const pageOf = (l: typeof list) => l.slice(0, 16).map((m) => ({ id: m.track.id, cos: m.soundSimilarity, label: `${m.track.artist} - ${m.track.title}` }));
    const page = { off: pageOf(list), on: pageOf(listCap) };
    // What the switch actually swapped, artist by artist: the tracks that are in the switched list but not today's,
    // paired (closest with closest) with the same artist's tracks that dropped out. Sound closeness for a track that
    // sits in the tail (no stored score) is read straight from its vector.
    const swaps: Result["swaps"] = [];
    {
      const grp = (l: typeof list) => { const m = new Map<string, { id: number; title: string; rank: number; artist: string }[]>(); l.forEach((x, i) => { const a = normalize(x.track.artist); const v = m.get(a) ?? []; v.push({ id: x.track.id, title: x.track.title, rank: i + 1, artist: x.track.artist }); m.set(a, v); }); return m; };
      const offG = grp(list), onG = grp(listCap);
      const pairs: { inn: { id: number; title: string; rank: number; artist: string }[]; out: { id: number; title: string; rank: number }[] }[] = [];
      for (const [a, ons] of onG) {
        const offs = offG.get(a) ?? [];
        const inn = ons.filter((x) => !offs.some((y) => y.id === x.id)), outt = offs.filter((y) => !ons.some((x) => x.id === y.id));
        if (inn.length && outt.length) pairs.push({ inn, out: outt });
      }
      const need = [...new Set(pairs.flatMap((p) => [...p.inn.map((x) => x.id), ...p.out.map((x) => x.id)]))];
      const vecs = new Map<number, Uint8Array>();
      for (let i = 0; i < need.length; i += 500) for (const [id, b] of db.soundVectors(need.slice(i, i + 500))) vecs.set(id, b);
      const cosOf = (id: number) => { const b = vecs.get(id); const v = b ? decodeSound(b) : null; return v ? cosine(seedVec, v) : NaN; };
      for (const p of pairs) {
        const ins = p.inn.slice().sort((x, y) => cosOf(y.id) - cosOf(x.id)), outs = p.out.slice().sort((x, y) => cosOf(y.id) - cosOf(x.id));
        for (let k = 0; k < Math.min(ins.length, outs.length); k++) swaps.push({ artist: ins[k].artist, inTitle: ins[k].title, inCos: cosOf(ins[k].id), inRank: ins[k].rank, outTitle: outs[k].title, outCos: cosOf(outs[k].id), outRank: outs[k].rank });
      }
      swaps.sort((x, y) => (y.inCos - y.outCos) - (x.inCos - x.outCos));
    }
    // The same search with no limit and no sound re-order: where the OLD score puts every track. A track
    // that is missing from this full list was removed by a filter (genre guard, tempo, same-artist cap...)
    // before ranking; one that is in it but beyond rank 400 was simply ranked too low by the old score.
    delete process.env.CRATE_SOUND_RERANK;
    const full = findMatches(seed, "match", "balanced", 1_000_000, []);
    const oldRank = new Map(full.map((m, i) => [m.track.id, i + 1]));
    // For every one of the closest tracks the list lacks, the actual reason, by replaying the engine's own
    // steps in order: its tempo rule, the genre guard, then the 3-per-artist cap (which only ever cuts a
    // track whose artist already has 3 better-scored tracks in the list).
    const why = new Map<number, string>();
    for (const c of cos.slice(0, 8)) {
      if (rank.has(c.id)) continue;
      if (oldRank.has(c.id)) { why.set(c.id, `ranked ${oldRank.get(c.id)} of ${full.length} by the old score: beyond the 400 sent`); continue; }
      const t = db.findByDbId(c.id);
      if (!t) { why.set(c.id, "track not found"); continue; }
      if (!scoreCandidate(seed, t)) { why.set(c.id, `outside the engine's tempo window (${t.bpm.toFixed(0)} BPM against ${seed.bpm.toFixed(0)})`); continue; }
      if (blockedByGenre(t)) { why.set(c.id, `blocked by the genre guard (Deezer tags: ${t.genres.join(", ") || "none - judged by the artist's tags"})`); continue; }
      const kept = full.filter((m) => normalize(m.track.artist) === normalize(t.artist)).length;
      if (kept >= 3) { why.set(c.id, `cut by the 3-per-artist limit (${t.artist} already has ${kept} tracks in the list)`); continue; }
      why.set(c.id, "NOT EXPLAINED by the tempo rule, the genre guard or the 3-per-artist limit");
    }
    const at = [1, 5, 16, 64].filter((r) => r <= list.length).map((r) => { const m = list[r - 1]; return { rank: r, cos: m.soundSimilarity, score: m.score, z: m.soundSimilarity === undefined ? NaN : (m.soundSimilarity - mean) / (sd || 1) }; });

    results.push({
      ...blank, reason: o?.reason ?? "unknown", pool: cos.length, mean, sd, p95: quant(cs, 0.95), p99: quant(cs, 0.99), max: cos[0]?.c ?? NaN,
      n85: cs.filter((c) => c >= 0.85).length, n90: cs.filter((c) => c >= 0.9).length,
      closest: cos.slice(0, 8).map((x) => ({ id: x.id, cos: x.c })), listLen: list.length, rank, oldRank, fullLen: full.length, poolMs, why, rankCap, capInfo, page, swaps, atRank: at,
    });
  }

  // ---- controls ------------------------------------------------------------------------------------------
  out(`SOUND CASE  -  ${SELFTEST ? "MADE-UP LIBRARY (selftest)" : "the live library"}`);
  out(`Ruler in use: floor ${inUse.floor}  ceil ${inUse.ceil}.  The pool is every playable fingerprinted track inside the tempo gate (+-6.5%, half/double too), the seed excluded.`);
  out("");
  out("CONTROLS (answers known in advance)");
  control("score formula: floor reads 0, ceiling 10, midpoint 5", soundScore(inUse.floor) === 0 && soundScore(inUse.ceil) === 10 && soundScore((inUse.floor + inUse.ceil) / 2) === 5, `${soundScore(inUse.floor)} / ${soundScore(inUse.ceil)} / ${soundScore((inUse.floor + inUse.ceil) / 2)}`);
  const any = results.find((r) => r.hasVector && r.seed);
  const sv0 = any?.seed ? db.soundVectors([any.seed.id]).get(any.seed.id) : undefined;
  const v0 = sv0 ? decodeSound(sv0) : null;
  control("a stored vector against itself has cosine 1", !!v0 && Math.abs(cosine(v0, v0) - 1) < 1e-4, v0 ? f3(cosine(v0, v0)) : "no song with a vector to test with");
  if (SELFTEST) {
    const A = results[0], B = results[1];
    control("made-up library: seed A has exactly 8 tracks at 0.90 or closer (the planted twins)", A.n90 === 8, `${A.n90}`);
    control("made-up library: seed A's 8 closest in the whole pool ARE the 8 planted twins", A.closest.length === 8 && A.closest.every((c) => twinIds.includes(c.id)), A.closest.map((c) => c.id).join(","));
    control("made-up library: seed A's closest twin reads about 0.98 (accept 0.95-1.00)", A.max >= 0.95 && A.max <= 1.0, f3(A.max));
    control("made-up library: seed B has no tracks at 0.90 (its scene-mates read about 0.735)", B.n90 === 0 && B.max < 0.9 && B.max > 0.6, `${B.n90} at 0.90+, closest ${f3(B.max)}`);
    control("made-up library: both seeds were ordered by sound", A.reason === "ordered" && B.reason === "ordered", `${A.reason} / ${B.reason}`);
    control("made-up library: nothing is filtered, so every planted twin has an old-score rank in the full list", A.closest.every((c) => A.oldRank.has(c.id)) && A.fullLen >= A.pool - 2, `${A.closest.filter((c) => A.oldRank.has(c.id)).length} of 8 found; full list ${A.fullLen} of a pool of ${A.pool}`);
    control("made-up library: the pool had about 300 tracks each (all inside the tempo gate)", A.pool >= 290 && B.pool >= 290, `${A.pool} / ${B.pool}`);
    const C = results[2];
    const whys = [...C.why.values()];
    control("made-up library, seed C: its 8 closest in the whole pool are its 8 planted twins", C.closest.length === 8 && C.closest.every((x) => twinCIds.includes(x.id)), C.closest.map((x) => x.id).join(","));
    control("made-up library, seed C: 6 of the 8 reach the list (3 of the one artist + 3 ordinary)", C.closest.filter((x) => C.rank.has(x.id)).length === 6, `${C.closest.filter((x) => C.rank.has(x.id)).length} of 8`);
    control("made-up library, seed C: exactly one is reported as cut by the 3-per-artist limit", whys.filter((x) => x.startsWith("cut by the 3-per-artist limit")).length === 1, whys.filter((x) => x.startsWith("cut by")).join(" | "));
    control("made-up library, seed C: the Rock-tagged twin is reported as blocked by the genre guard", C.why.get(genreTwinId)?.startsWith("blocked by the genre guard") === true, C.why.get(genreTwinId) ?? "not missing");
    control("made-up library, seed C: nothing is left unexplained", !whys.some((x) => x.startsWith("NOT EXPLAINED")), `${whys.length} missing, all explained`);
    // With the cap switch on, the 4 "Artist capped" twins still fill only 3 places, but the 3 that sound closest.
    const capped = db.findByQuery("Artist capped - Title bmb") ? C.closest.filter((x) => { const t = db.findByDbId(x.id); return t?.artist === "Artist capped"; }) : [];
    const cappedByCos = capped.slice().sort((x, y) => y.cos - x.cos);
    control("made-up library, seed C, cap switch on: the 3 'Artist capped' tracks in the list are the 3 that sound closest", capped.length === 4 && cappedByCos.slice(0, 3).every((x) => C.rankCap.has(x.id)) && !C.rankCap.has(cappedByCos[3].id), `in list: ${cappedByCos.map((x) => (C.rankCap.has(x.id) ? "in" : "out")).join(",")} (closest first)`);
    control("made-up library, seed C, cap switch on: every swap brings in a track at least as like the seed as the one it replaces, and there is at least one swap", C.swaps.length >= 1 && C.swaps.every((w) => w.inCos >= w.outCos - 1e-6), C.swaps.map((w) => `${f3(w.outCos)}->${f3(w.inCos)}`).join(", "));
    control("made-up library, cap switch on: seeds A and B (no artist with more tracks than places) change nothing; seed C changes something", A.capInfo?.swapped === 0 && B.capInfo?.swapped === 0 && (C.capInfo?.swapped ?? 0) >= 1, `A ${A.capInfo?.swapped}, B ${B.capInfo?.swapped}, C ${C.capInfo?.swapped}`);
  }
  out("");
  if (failedControls > 0) { out("*** A CONTROL FAILED. Everything below is NOT TO BE USED until the tool or the pool is understood. ***"); out(""); }

  // ---- per song ------------------------------------------------------------------------------------------
  for (const r of results) {
    out(`SONG  ${r.query}${r.seed ? `   ->  ${r.seed.artist} - ${r.seed.title}, ${r.seed.bpm.toFixed(0)} BPM` : ""}`);
    if (!r.hasVector) { out(`  ${r.reason}`); out(""); continue; }
    out(`  engine: ${r.reason === "ordered" ? "ordered by sound" : "FELL BACK: " + r.reason}; list of ${r.listLen}.`);
    out(`  the whole pool: ${r.pool} tracks.  cosine to this song: mean ${f3(r.mean)}, spread (sd) ${f3(r.sd)}, 95th ${f3(r.p95)}, 99th ${f3(r.p99)}, closest of all ${f3(r.max)}.  (reading and scoring the whole pool took ${r.poolMs} ms)`);
    out(`  the full search with no limit and no sound re-order returns ${r.fullLen} tracks; the engine sends the first 400 of those.`);
    out(`  tracks in the pool at 0.85 or closer: ${r.n85}   at 0.90 or closer: ${r.n90}`);
    for (const a of r.atRank) out(`  card at rank ${String(a.rank).padEnd(2)}  cosine ${f3(a.cos ?? NaN)}  -> shows ${f1(a.score)}   ${Number.isFinite(a.z) ? f1(a.z) : "n/a"} spreads above the pool average`);
    out(`  closest tracks in the WHOLE pool (not just the engine's best 80), and where the engine put them:`);
    for (const c of r.closest) {
      const t = db.findByDbId(c.id); const k = r.rank.get(c.id);
      const kc = r.rankCap.get(c.id);
      const withCap = k && kc ? (kc === k ? "" : `   [cap switch on: rank ${kc}]`) : !k && kc ? `   [cap switch on: RANK ${kc} - brought in]` : k && !kc ? "   [cap switch on: DROPPED]" : "";
      out(`    ${f3(c.cos)}  ${k ? `rank ${String(k).padEnd(3)}` : "NOT IN LIST"}  ${t ? `${t.artist} - ${t.title}` : `track ${c.id}`}${k ? "" : `   (${r.why.get(c.id)})`}${withCap}`);
    }
    const inNow = r.closest.filter((c) => r.rank.has(c.id)).length, inCap = r.closest.filter((c) => r.rankCap.has(c.id)).length;
    out(`  with CRATE_SOUND_CAP_BY_SOUND=1: ${inCap} of the 8 closest are in the list (today ${inNow}).${r.capInfo ? `  It changed ${r.capInfo.swapped} places (${r.capInfo.headSwapped} of them in the sound-ordered first 80, the rest in the tail), looked at ${r.capInfo.examined} tracks, took ${r.capInfo.ms} ms.` : "  It changed nothing for this song."}`);
    // One line of totals, by reason, so the pattern reads at a glance.
    const tally = new Map<string, number>();
    for (const [, v] of r.why) { const key = v.replace(/\(.*$/, "").replace(/ranked \d+ of \d+ by the old score: beyond the 400 sent/, "ranked below the 400 sent by the old score").trim(); tally.set(key, (tally.get(key) ?? 0) + 1); }
    const offIds = new Set(r.page.off.map((x) => x.id)), onIds = new Set(r.page.on.map((x) => x.id));
    const newOn = r.page.on.filter((x) => !offIds.has(x.id)).length;
    out(`  THE FIRST PAGE (16 cards), today and with the cap switch on - ${16 - newOn} of the 16 tracks are on both pages, ${newOn} are new (sound closeness to the seed, then the track; rows shift when something enters, so compare the names):`);
    for (let i = 0; i < Math.min(16, r.page.off.length); i++) {
      const a = r.page.off[i], b = r.page.on[i];
      const cell = (x: { cos: number | undefined; label: string } | undefined) => x ? `${f3(x.cos ?? NaN)} ${x.label.slice(0, 38).padEnd(38)}` : "".padEnd(44);
      out(`    ${String(i + 1).padStart(2)}  ${cell(a)}${onIds.has(a.id) ? "   " : " X "}| ${cell(b)}${b && !offIds.has(b.id) ? "  NEW" : ""}`);
    }
    out("    (X = on today's page but not on the switched one;  NEW = on the switched page but not today's)");
    if (r.swaps.length) {
      out(`  WHAT THE SWITCH SWAPPED, artist by artist - the track that comes IN, and the same artist's track that goes OUT (the ${Math.min(12, r.swaps.length)} biggest gains of ${r.swaps.length}):`);
      for (const w of r.swaps.slice(0, 12)) out(`    ${w.artist.slice(0, 26).padEnd(26)}  IN  ${f3(w.inCos)} (rank ${String(w.inRank).padEnd(3)}) ${w.inTitle.slice(0, 34).padEnd(34)}  OUT ${f3(w.outCos)} (was rank ${String(w.outRank).padEnd(3)}) ${w.outTitle.slice(0, 34)}`);
      const worse = r.swaps.filter((w) => w.inCos < w.outCos - 1e-6).length;
      out(`  swaps that bring in a track LESS like the seed than the one they replace: ${worse} of ${r.swaps.length}  (must be 0)`);
    }
    out(`  of the 8 closest: ${r.closest.filter((c) => r.rank.has(c.id)).length} in the list; missing because: ${[...tally.entries()].map(([k, n]) => `${n} x ${k}`).join(";  ") || "none missing"}`);
    out("");
  }

  // ---- side by side --------------------------------------------------------------------------------------
  const ok = results.filter((r) => r.hasVector && r.atRank.length);
  if (ok.length >= 2) {
    out("SIDE BY SIDE  (one line per song: do the songs with real neighbours look different from the ones without?)");
    out("  song                                   closest  at 0.85+  at 0.90+  rank-1 reads  rank-16 reads   closest-in-pool in the list?");
    for (const r of ok) {
      const r1 = r.atRank.find((a) => a.rank === 1), r16 = r.atRank.find((a) => a.rank === 16);
      const top = r.closest[0]; const inList = top ? (r.rank.has(top.id) ? `yes (rank ${r.rank.get(top.id)})` : "NO") : "n/a";
      out(`  ${r.query.slice(0, 38).padEnd(38)}  ${f3(r.max)}   ${String(r.n85).padStart(6)}    ${String(r.n90).padStart(6)}    ${f1(r1?.score ?? NaN).padStart(8)}      ${f1(r16?.score ?? NaN).padStart(8)}      ${inList}`);
    }
    out("  A song with real twins should show a high 'closest', a few tracks at 0.90+, and its closest in the list. A song with none shows nothing at 0.90+ and a smooth slope.");
  }
  out("");
  out("  Nothing is applied. This only measures.");
  if (failedControls > 0) out("\n*** A CONTROL FAILED - see the top. Do not use these numbers. ***\n");
  console.log("\n" + lines.join("\n"));
  raw.close();
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  if (failedControls > 0) process.exit(2);
}

main();
