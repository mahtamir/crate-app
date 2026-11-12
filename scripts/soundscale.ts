// Does the sound score tell a match from a non-match? Measured on real pairs. Read-only: prints, applies
// nothing, writes nothing.
//
//   npm run soundscale                  on the live library
//   npm run soundscale -- --selftest    on a made-up library whose answers are known in advance
//
// WHY IT EXISTS. The 0-10 number on a card is (cosine - floor) / (ceiling - floor). That ruler was fitted to
// the 80 BEST candidates of random seeds (5th and 99th percentile), so it spreads the best of each list
// across the scale whether or not any of them is a real match: a song with no true neighbours still reads
// high. This tool lays the ruler against pairs whose answer is known or voted:
//   - random pairs: different artists at a similar tempo (the baseline for "not a match" - it still holds
//     some real scene neighbours, so it reads a little high as a baseline);
//   - same-artist pairs at a similar tempo (likely to sound alike);
//   - pairs the testers voted on: a search typed and a track it returned, liked or disliked.
// It then says how well the cosine separates them (AUC: the chance a better pair has the higher cosine;
// 0.5 = a coin flip, 1.0 = perfect), and what each ruler would show at those points.
//
// What it cannot speak for: the votes come from a handful of testers and are mostly on top-ranked cards, so
// they are not a rate; same-artist pairs are not always similar; library songs are not what DJs type.
//
// CONTROLS (answers known in advance) run first. If one fails, the numbers below are NOT TO BE USED and the
// exit code is 2.
import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const SELFTEST = process.argv.includes("--selftest");
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const SAMPLE = 6000, N_RANDOM = 4000, N_ARTISTS = 1500, TEMPO_GATE = 0.065;
const DIM = 1280;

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
/** Chance a value drawn from `pos` is above one drawn from `neg` (ties count half). 0.5 = no separation. */
function auc(pos: number[], neg: number[]): number {
  if (!pos.length || !neg.length) return NaN;
  const sn = [...neg].sort((a, b) => a - b);
  let total = 0;
  for (const p of pos) {
    let lo = 0, hi = sn.length;           // count of neg < p
    while (lo < hi) { const m = (lo + hi) >> 1; if (sn[m] < p) lo = m + 1; else hi = m; }
    let eq = lo; while (eq < sn.length && sn[eq] === p) eq++;
    total += lo + (eq - lo) / 2;
  }
  return total / (pos.length * sn.length);
}

let failedControls = 0;
const lines: string[] = [];
const out = (s = "") => lines.push(s);
const control = (name: string, ok: boolean, detail = "") => { out(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failedControls++; };

async function main() {
  let dbPath = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  let tmpDir = "";
  if (SELFTEST) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-soundscale-"));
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
  const { decodeSound, cosine, soundRange, soundScore, SOUND_FLOOR, SOUND_CEIL } = await import("../engine/sound");

  // The made-up library: 300 tracks, 100 artists of 3 tracks, each artist in one of 3 scenes. Vectors are
  // scene centre + 0.6 noise, so two tracks of one scene have cosine 1/1.36 = 0.735 and different scenes
  // about 0. All tempos 120-128, inside the gate. Votes are planted: like = same scene (other artist),
  // dislike = other scene.
  const planted: { seed: number; match: number; liked: boolean }[] = [];
  if (SELFTEST) {
    const access = await import("../engine/access");
    const centres = [0, 1, 2].map(() => Array.from({ length: DIM }, gauss));
    const rows: { trackId: number; dim: number; vec: Uint8Array }[] = [];
    const idOf: number[] = [], sceneOf: number[] = [];
    for (let n = 0; n < 300; n++) {
      const k = Math.floor(n / 3), scene = k % 3;
      const saved = db.saveTrack(
        { artist: `Artist ${letters(k)}`, title: `Title ${letters(n)}`, isrc: `TEST${String(n).padStart(8, "0")}`, deezerId: 1_000_000 + n, deezerArtistId: 5_000_000 + k, reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.example/${n}.mp3`, coverUrl: null, artistFans: 1000, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] },
        { bpm: 120 + rnd() * 8, pitch: Math.floor(rnd() * 12), mode: rnd() < 0.5 ? 1 : 0, energy: rnd(), danceability: rnd(), instrumentalness: rnd(), valence: rnd(), acousticness: rnd(), loudness: -14 + rnd() * 8 },
        "reccobeats",
      );
      idOf.push(saved.id); sceneOf.push(scene);
      rows.push({ trackId: saved.id, dim: DIM, vec: halfBytes(centres[scene].map((x) => x + 0.6 * gauss())) });
    }
    db.saveSoundVectors(rows);
    const byId = new Map(idOf.map((id, n) => [id, n]));
    for (let i = 0; i < 60; i++) {
      const sn = Math.floor(rnd() * 300);
      const sameScene = i % 2 === 0;
      let mn = Math.floor(rnd() * 300);
      while (Math.floor(mn / 3) === Math.floor(sn / 3) || (sceneOf[mn] === sceneOf[sn]) !== sameScene) mn = Math.floor(rnd() * 300);
      const seed = db.findByDbId(idOf[sn])!, match = db.findByDbId(idOf[mn])!;
      access.logEvent(`dev-${i % 4}`, sameScene ? "like" : "dislike", JSON.stringify({ q: `${seed.artist} - ${seed.title}`, artist: match.artist, title: match.title }));
      planted.push({ seed: idOf[sn], match: idOf[mn], liked: sameScene });
    }
    void byId;
  }

  const raw = new DatabaseSync(dbPath, { readOnly: true });
  const inUse = soundRange();
  const test = { floor: 0.29, ceil: 0.89 };
  const read = (cs: number, r: { floor: number; ceil: number }) => Math.round(Math.min(1, Math.max(0, (cs - r.floor) / (r.ceil - r.floor))) * 100) / 10;

  // ---- samples -------------------------------------------------------------------------------------------
  type Row = { id: number; artist: string; bpm: number; v: Float32Array };
  const dec = (blob: Uint8Array) => decodeSound(blob);
  const sample: Row[] = [];
  for (const r of raw.prepare("SELECT t.id id, t.artist_norm a, t.bpm bpm, s.vec vec FROM tracks t JOIN track_sound s ON s.track_id = t.id WHERE t.preview_url IS NOT NULL AND t.preview_url != '' ORDER BY RANDOM() LIMIT ?").all(SAMPLE) as any[]) {
    const v = dec(r.vec); if (v) sample.push({ id: r.id, artist: r.a, bpm: r.bpm, v });
  }
  const near = (a: number, b: number) => Math.abs(a - b) <= TEMPO_GATE * a;

  const random: number[] = [];
  for (let tries = 0; random.length < N_RANDOM && tries < 600_000 && sample.length > 10; tries++) {
    const a = sample[Math.floor(rnd() * sample.length)], b = sample[Math.floor(rnd() * sample.length)];
    if (a.artist === b.artist || !near(a.bpm, b.bpm)) continue;
    random.push(cosine(a.v, b.v));
  }

  const same: number[] = [];
  const artistRows = raw.prepare(`
    SELECT t.artist_norm a, t.id id, t.bpm bpm, s.vec vec FROM tracks t JOIN track_sound s ON s.track_id = t.id
    WHERE t.preview_url IS NOT NULL AND t.preview_url != '' AND t.artist_norm IN (
      SELECT t2.artist_norm FROM tracks t2 JOIN track_sound s2 ON s2.track_id = t2.id
      WHERE t2.preview_url IS NOT NULL AND t2.preview_url != '' AND t2.artist_norm NOT IN ('', 'various artists')
      GROUP BY t2.artist_norm HAVING COUNT(*) >= 2 ORDER BY RANDOM() LIMIT ?)`).all(N_ARTISTS) as any[];
  const byArtist = new Map<string, Row[]>();
  for (const r of artistRows) { const v = dec(r.vec); if (v) { const l = byArtist.get(r.a) ?? []; l.push({ id: r.id, artist: r.a, bpm: r.bpm, v }); byArtist.set(r.a, l); } }
  for (const rows of byArtist.values()) {
    const pairs: [Row, Row][] = [];
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) if (near(rows[i].bpm, rows[j].bpm)) pairs.push([rows[i], rows[j]]);
    if (pairs.length) { const [a, b] = pairs[Math.floor(rnd() * pairs.length)]; same.push(cosine(a.v, b.v)); }
  }

  // The votes: a search typed and a track it returned. like/unlike and dislike/undislike are netted per
  // device + search + track, so a vote that was taken back does not count.
  type Vote = { liked: boolean; disliked: boolean; reason: string | null };
  const votes = new Map<string, Vote>();
  let voteEvents = 0;
  for (const e of raw.prepare("SELECT device_id d, event_type t, detail FROM usage_events WHERE event_type IN ('like','unlike','dislike','undislike','dislike_reason') AND detail IS NOT NULL ORDER BY created_at").all() as any[]) {
    let j: any; try { j = JSON.parse(e.detail); } catch { continue; }
    if (!j || typeof j.q !== "string" || typeof j.artist !== "string" || typeof j.title !== "string") continue;
    voteEvents++;
    const key = JSON.stringify([e.d, j.q, j.artist, j.title]);
    const v = votes.get(key) ?? { liked: false, disliked: false, reason: null };
    if (e.t === "like") v.liked = true; else if (e.t === "unlike") v.liked = false;
    else if (e.t === "dislike") v.disliked = true; else if (e.t === "undislike") { v.disliked = false; v.reason = null; }
    else if (e.t === "dislike_reason") v.reason = typeof j.reason === "string" ? j.reason : null;
    votes.set(key, v);
  }
  const liked: number[] = [], disliked: number[] = [], both: number[] = [], byReason = new Map<string, number[]>();
  let standing = 0, resolved = 0;
  for (const [key, v] of votes) {
    if (!v.liked && !v.disliked) continue;
    standing++;
    const [, q, artist, title] = JSON.parse(key) as [string, string, string, string];
    const s = db.findByQuery(q), m = db.findByQuery(`${artist} - ${title}`);
    if (!s || !m || s.id === m.id) continue;
    const vec = db.soundVectors([s.id, m.id]);
    const a = vec.get(s.id), b = vec.get(m.id);
    if (!a || !b) continue;
    const da = dec(a), db_ = dec(b); if (!da || !db_) continue;
    resolved++;
    const c = cosine(da, db_);
    // Saved and flagged are independent now: a pair can be both ("a good track, the wrong match"). Those are
    // counted apart, so neither the saved group nor the flagged group mixes in a mixed answer.
    if (v.liked && v.disliked) { both.push(c); continue; }
    if (v.liked) liked.push(c);
    if (v.disliked) { disliked.push(c); const r = v.reason ?? "no reason given"; const l = byReason.get(r) ?? []; l.push(c); byReason.set(r, l); }
  }

  // ---- controls ------------------------------------------------------------------------------------------
  out(`SOUND SCALE  -  ${SELFTEST ? "MADE-UP LIBRARY (selftest)" : "the live library"}`);
  out(`Ruler in use: floor ${inUse.floor}  ceil ${inUse.ceil}${inUse.floor !== SOUND_FLOOR || inUse.ceil !== SOUND_CEIL ? "  (from CRATE_SOUND_FLOOR / CRATE_SOUND_CEIL)" : "  (code defaults)"}.  Test-copy ruler: ${test.floor} / ${test.ceil}.`);
  out("");
  out("CONTROLS (answers known in advance)");
  control("score formula: floor reads 0, ceiling 10, midpoint 5", soundScore(inUse.floor) === 0 && soundScore(inUse.ceil) === 10 && soundScore((inUse.floor + inUse.ceil) / 2) === 5, `${soundScore(inUse.floor)} / ${soundScore(inUse.ceil)} / ${soundScore((inUse.floor + inUse.ceil) / 2)}`);
  control("a stored vector against itself has cosine 1", sample.length > 0 && Math.abs(cosine(sample[0].v, sample[0].v) - 1) < 1e-4, sample.length ? f3(cosine(sample[0].v, sample[0].v)) : "no vector to test with");
  const needSame = SELFTEST ? 90 : 200;   // the made-up library has only 100 artists
  control(`enough pairs to say anything: 1000+ random, ${needSame}+ same-artist`, random.length >= 1000 && same.length >= needSame, `${random.length} random, ${same.length} same-artist`);
  control("same-artist pairs read higher than random pairs (median)", quant(same, 0.5) > quant(random, 0.5), `${f3(quant(same, 0.5))} vs ${f3(quant(random, 0.5))}`);
  if (SELFTEST) {
    control("made-up library: same-artist pairs read cosine 0.735 (accept 0.70-0.77)", Math.abs(quant(same, 0.5) - 0.735) <= 0.035, f3(quant(same, 0.5)));
    control("made-up library: the median random pair (2 in 3 are other scenes) reads about 0 (accept -0.05 to 0.05)", Math.abs(quant(random, 0.5)) <= 0.05, f3(quant(random, 0.5)));
    control("made-up library: the 95th-percentile random pair is a same-scene pair, 0.735 (accept 0.70-0.77)", Math.abs(quant(random, 0.95) - 0.735) <= 0.035, f3(quant(random, 0.95)));
    control("made-up library: all 60 planted votes were found and resolved", resolved === planted.length, `${resolved} of ${planted.length}`);
    const likedPlanted = planted.filter((p) => p.liked).length;
    control("made-up library: liked votes read 0.735 (accept 0.70-0.77), disliked about 0 (accept -0.05 to 0.05)", liked.length === likedPlanted && Math.abs(quant(liked, 0.5) - 0.735) <= 0.035 && Math.abs(quant(disliked, 0.5)) <= 0.05, `liked ${f3(quant(liked, 0.5))} (${liked.length}), disliked ${f3(quant(disliked, 0.5))} (${disliked.length})`);
    control("made-up library: the cosine separates liked from disliked perfectly (AUC 1.00)", auc(liked, disliked) > 0.99, f2(auc(liked, disliked)));
  }
  out("");
  if (failedControls > 0) { out("*** A CONTROL FAILED. Everything below is NOT TO BE USED until the tool or the pool is understood. ***"); out(""); }

  // ---- the measurement -----------------------------------------------------------------------------------
  const dist = (label: string, xs: number[]) => out(`  ${label.padEnd(34)} n ${String(xs.length).padStart(5)}   p5 ${f3(quant(xs, 0.05))}  p25 ${f3(quant(xs, 0.25))}  median ${f3(quant(xs, 0.5))}  p75 ${f3(quant(xs, 0.75))}  p95 ${f3(quant(xs, 0.95))}`);
  out("COSINE (how alike two tracks sound; higher = more alike) - the middle of the spread, not the extremes");
  dist("random pairs (different artists)", random);
  dist("same-artist pairs", same);
  dist("pairs a tester LIKED", liked);
  dist("pairs a tester DISLIKED", disliked);
  if (both.length) dist("pairs SAVED and flagged (both)", both);
  out(`  votes: ${voteEvents} vote events in the log, ${standing} standing after un-votes, ${resolved} resolved to two stored tracks with a vector (${liked.length} saved only, ${disliked.length} flagged only, ${both.length} both).`);
  if (byReason.size) out(`  dislike reasons (median cosine, n): ${[...byReason.entries()].sort((a, b) => b[1].length - a[1].length).map(([r, xs]) => `${r} ${f3(quant(xs, 0.5))} (${xs.length})`).join("  |  ")}`);
  out("");
  out("HOW WELL DOES THE COSINE TELL THEM APART  (AUC: 0.50 = a coin flip, 1.00 = perfect)");
  out(`  same-artist vs random pairs:  ${f2(auc(same, random))}   (${same.length} vs ${random.length} pairs)`);
  out(`  liked vs disliked votes:      ${f2(auc(liked, disliked))}   (${liked.length} vs ${disliked.length} votes${liked.length < 30 || disliked.length < 30 ? " - TOO FEW to rely on" : ""})`);
  out("");
  out("WHAT A CARD READS (0-10) AT THOSE POINTS");
  out("  cosine at                      value    live ruler   test-copy ruler");
  const rows: [string, number][] = [["random pair, median", quant(random, 0.5)], ["random pair, 75th percentile", quant(random, 0.75)], ["random pair, 95th percentile", quant(random, 0.95)], ["same-artist pair, median", quant(same, 0.5)], ["liked pair, median", quant(liked, 0.5)], ["disliked pair, median", quant(disliked, 0.5)]];
  for (const [l, c] of rows) out(`  ${l.padEnd(30)} ${f3(c)}   ${f1(read(c, inUse)).padStart(6)}       ${f1(read(c, test)).padStart(6)}`);
  out("  A median RANDOM pair should read low. If it reads 5 or more, the ruler is too generous.");
  out("");
  const fl = quant(random, 0.5), ce = quant(same, 0.75);
  if (ce > fl + 0.05) {
    const cand = { floor: fl, ceil: ce };
    out("A CANDIDATE RULER, set from these pairs and NOT applied: floor = median random pair, ceiling = 75th-percentile same-artist pair");
    out(`  floor ${f3(fl)}  ceil ${f3(ce)}.  It would read: random median ${f1(read(quant(random, 0.5), cand))}, random p95 ${f1(read(quant(random, 0.95), cand))}, same-artist median ${f1(read(quant(same, 0.5), cand))}, liked median ${f1(read(quant(liked, 0.5), cand))}, disliked median ${f1(read(quant(disliked, 0.5), cand))}.`);
  }
  out("  Nothing is applied. engine/sound.ts keeps what it has.");
  out("");
  if (failedControls > 0) out("*** A CONTROL FAILED - see the top. Do not use these numbers. ***\n");
  console.log("\n" + lines.join("\n"));
  raw.close();
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  if (failedControls > 0) process.exit(2);
}

main();
