// How does the 0-10 number read on a list that was ordered by sound? Measured on the real engine over
// random seeds. Read-only: prints, applies nothing, writes nothing.
//
//   npm run soundcalibrate            60 random seeds, a third from each tempo band
//   npm run soundcalibrate -- 100     steadier
//   npm run soundcalibrate -- --selftest   no real library: a made-up one with answers known in advance
//
// Run on the live server with DOTENV_CONFIG_PATH=/root/Crate/.env in front, so the genre guard is on as
// it is for testers. The seeds are random tracks FROM THE LIBRARY, not what DJs really type (real
// searches are often songs the library has never seen), so nothing here is a rate for real searches.
//
// WHAT IT ANSWERS (the brief's Phase 1): at rank 1, 5, 16 and 64 of a sound-ordered list, what number does
// the DJ read; how many cards read exactly 10.0 or 0.0; how many neighbours tie; what happens past rank 80;
// how much of each seed's head has a vector; and what floor and ceiling the live cosines suggest.
//
// KNOWN-ANSWER CONTROLS, run first. If one fails the numbers below it are labelled NOT TO BE USED and the
// exit code is 2:
//   1. the score formula: the floor reads 0, the ceiling 10, the midpoint 5;
//   2. a stored vector against itself has cosine 1;
//   3. the 8 seeds the range in engine/sound.ts was set from must reproduce its 5th and 99th percentile.
//      TOLERANCE FIXED BEFORE THE FIRST LIVE RUN (2026-10-22): within 0.03 of 0.472 / 0.880, and at least
//      6 of the 8 seeds found. The pool has grown since they were measured, so a small drift is expected;
//      a larger one means the tool is wrong or the pool moved a lot - find out which before trusting it.
//   --selftest swaps control 3 for the made-up library's analytic answer (see below).
import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const SELFTEST = process.argv.includes("--selftest");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const SAMPLES = Number(args[0] || 60);
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);

// Same constants as server.ts (not exported there): what one search ranks, sends, and shows first.
const RANKED_CEILING = 400, MATCHES_SENT = 64, PAGE_SIZE = 16;
const DIM = 1280;
const TOLERANCE = 0.03;
const DEFAULT_SEEDS = [
  "Ignez - Euphoria", "Fred again.. - I Luv U", "Finit - Andy Bros remix", "100hz - The Field",
  "Bloodtone - Axiom", "John Tejada - Feel It", "GRoost - Plague", "Front 242 - Matrix MegaHertz",
];

// ---- a made-up library, for --selftest only (same idea as soundtest.ts: three sound "scenes") -----------
let state = 20261022;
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

// ---- small helpers ---------------------------------------------------------------------------------------
const quant = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const f1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "n/a");
const f3 = (x: number) => (Number.isFinite(x) ? x.toFixed(3) : "n/a");
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(0)}%` : "n/a");
let failedControls = 0;
const lines: string[] = [];
const out = (s = "") => lines.push(s);
const control = (name: string, ok: boolean, detail = "") => { out(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failedControls++; };

async function main() {
  let dbPath = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  let tmpDir = "";
  if (SELFTEST) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-soundcalibrate-"));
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
  const { findMatches, lastSoundOutcome } = await import("../engine/match");
  const { SOUND_FLOOR, SOUND_CEIL, SOUND_HEAD, soundRange, soundScore, decodeSound, cosine } = await import("../engine/sound");
  const inUse = soundRange();   // the defaults, or CRATE_SOUND_FLOOR / CRATE_SOUND_CEIL when those are set
  type Seed = NonNullable<ReturnType<typeof db.findByDbId>>;
  type Match = ReturnType<typeof findMatches>[number];

  // The made-up library: 300 tracks in 3 scenes, vectors = scene centre + 0.6 noise. Two tracks of one
  // scene then have cosine 1/1.36 = 0.735 by construction, tracks of different scenes about 0.
  const sceneOf = new Map<number, number>();
  let plantedIds: number[] = [];
  if (SELFTEST) {
    const centres = [0, 1, 2].map(() => Array.from({ length: DIM }, gauss));
    const rows: { trackId: number; dim: number; vec: Uint8Array }[] = [];
    for (let n = 0; n < 300; n++) {
      const saved = db.saveTrack(
        { artist: `Artist ${n}`, title: `Title ${n}`, isrc: `TEST${String(n).padStart(8, "0")}`, deezerId: 1_000_000 + n, deezerArtistId: 5_000_000 + n, reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.example/${n}.mp3`, coverUrl: null, artistFans: 1000, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] },
        { bpm: 120 + rnd() * 8, pitch: Math.floor(rnd() * 12), mode: rnd() < 0.5 ? 1 : 0, energy: rnd(), danceability: rnd(), instrumentalness: rnd(), valence: rnd(), acousticness: rnd(), loudness: -14 + rnd() * 8 },
        "reccobeats",
      );
      sceneOf.set(saved.id, n % 3);
      plantedIds.push(saved.id);
      rows.push({ trackId: saved.id, dim: DIM, vec: halfBytes(centres[n % 3].map((x) => x + 0.6 * gauss())) });
    }
    db.saveSoundVectors(rows);
  }

  const run = (seed: Seed, on: boolean, n: number): Match[] => {
    if (on) process.env.CRATE_SOUND_RERANK = "1"; else delete process.env.CRATE_SOUND_RERANK;
    try { return findMatches(seed, "match", "balanced", n, []); } finally { delete process.env.CRATE_SOUND_RERANK; }
  };
  const headCosines = (ms: Match[]) => ms.slice(0, SOUND_HEAD).map((m) => m.soundSimilarity).filter((v): v is number => v !== undefined);

  const cov = db.soundCoverage();
  out(`SOUND CALIBRATE  -  ${SELFTEST ? "MADE-UP LIBRARY (selftest)" : `library ${cov.playable} playable, ${cov.withSound} (${pct(cov.withSound, cov.playable)}) with a sound vector`}`);
  out(process.env.CRATE_GENRE_GUARD ? "Genre guard: ON (as on the live app)." : "Genre guard: OFF  <-- the live app runs it ON. Run again with DOTENV_CONFIG_PATH=/root/Crate/.env in front.");
  out(`Range in use: floor ${inUse.floor}  ceil ${inUse.ceil}  (cosine -> 0..10)${inUse.floor !== SOUND_FLOOR || inUse.ceil !== SOUND_CEIL ? `  <- from CRATE_SOUND_FLOOR / CRATE_SOUND_CEIL (code default ${SOUND_FLOOR} / ${SOUND_CEIL})` : ""}`);
  out("");
  out("CONTROLS (answers known in advance)");

  // 1. The formula.
  control("score formula: floor reads 0, ceiling 10, midpoint 5",
    soundScore(inUse.floor) === 0 && soundScore(inUse.ceil) === 10 && soundScore((inUse.floor + inUse.ceil) / 2) === 5,
    `${soundScore(inUse.floor)} / ${soundScore(inUse.ceil)} / ${soundScore((inUse.floor + inUse.ceil) / 2)}`);

  // 2. A vector against itself.
  const anyId = SELFTEST ? plantedIds[0] : (db.samplePlayableInBand(100, 150, 50).map((t) => t.id).find((id) => db.soundVectors([id]).has(id)));
  const selfBlob = anyId !== undefined ? db.soundVectors([anyId]).get(anyId) : undefined;
  const selfVec = selfBlob ? decodeSound(selfBlob) : null;
  control("a stored vector against itself has cosine 1", !!selfVec && Math.abs(cosine(selfVec, selfVec) - 1) < 1e-4, selfVec ? f3(cosine(selfVec, selfVec)) : "no vector found to test with");

  // 3. The 8 seeds the range was set from (live), or the made-up library's analytic answer (selftest).
  if (!SELFTEST) {
    const found: Seed[] = [];
    for (const q of DEFAULT_SEEDS) { const s = db.findByQuery(q); if (s && s.previewUrl) found.push(s); }
    const cos8: number[] = [];
    for (const s of found) cos8.push(...headCosines(run(s, true, SOUND_HEAD)));
    // Same quantile rule soundcompare used when the range was set: spread[floor(q * n)].
    const p5 = quant(cos8, 0.05), p99 = quant(cos8, 0.99);
    const okCount = found.length >= 6;
    control(`the 8 seeds the range came from: at least 6 found`, okCount, `${found.length} of 8 found, ${cos8.length} candidate readings`);
    control(`those seeds reproduce the 5th percentile ${SOUND_FLOOR} within ${TOLERANCE}`, okCount && Math.abs(p5 - SOUND_FLOOR) <= TOLERANCE, `read ${f3(p5)}`);
    control(`those seeds reproduce the 99th percentile ${SOUND_CEIL} within ${TOLERANCE}`, okCount && Math.abs(p99 - SOUND_CEIL) <= TOLERANCE, `read ${f3(p99)}`);
  }

  // ---- the measurement ----------------------------------------------------------------------------------
  let seeds: Seed[];
  if (SELFTEST) seeds = [0, 3, 6, 9, 12, 15, 18, 21].map((i) => plantedIds[i]).map((id) => db.findByDbId(id)!);
  else {
    const third = Math.ceil(SAMPLES / 3);
    seeds = [...db.samplePlayableInBand(0, 115, third), ...db.samplePlayableInBand(115, 136, third), ...db.samplePlayableInBand(136, 400, third)];
  }

  type R = { seed: Seed; acted: boolean; reason: string; head: number; withVector: number; all: Match[] };
  const results: R[] = [];
  for (const seed of seeds) {
    const all = run(seed, true, RANKED_CEILING);
    const o = lastSoundOutcome();
    results.push({ seed, acted: o?.reason === "ordered", reason: o?.reason ?? "unknown", head: o?.head ?? 0, withVector: o?.withVector ?? 0, all });
  }
  const acted = results.filter((r) => r.acted);
  const reasons = new Map<string, number>();
  for (const r of results) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + 1);

  // Selftest-only known answers about the measurement itself.
  if (SELFTEST) {
    // The head is chosen by the OLD score, which cannot see scenes, so about a third of it is the seed's own
    // scene and the rest is not. By construction: same scene cosine 1/1.36 = 0.735, other scenes about 0.
    const same: number[] = [], other: number[] = [];
    for (const r of acted) for (const m of r.all.slice(0, SOUND_HEAD)) {
      if (m.soundSimilarity === undefined) continue;
      (sceneOf.get(m.track.id) === sceneOf.get(r.seed.id) ? same : other).push(m.soundSimilarity);
    }
    const avg = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / (xs.length || 1);
    control("made-up library: head tracks of the seed's own scene read cosine 0.735 (accept 0.70-0.77)", same.length > 0 && avg(same) >= 0.70 && avg(same) <= 0.77, `${f3(avg(same))} over ${same.length} readings`);
    control("made-up library: head tracks of other scenes read cosine about 0 (accept -0.05 to 0.05)", other.length > 0 && Math.abs(avg(other)) <= 0.05, `${f3(avg(other))} over ${other.length} readings`);
    control("made-up library: every seed was ordered by sound", acted.length === results.length, `${acted.length} of ${results.length}`);
    // Past the head the engine shows min(old score, the lowest score above). Recompute that from the
    // switch-off list, independently, and compare.
    let clampOk = true, checked = 0;
    for (const r of acted) {
      const off = new Map(run(r.seed, false, RANKED_CEILING).map((m) => [m.track.id, m.score]));
      let ceiling = r.all[SOUND_HEAD - 1].score;
      for (const m of r.all.slice(SOUND_HEAD)) { ceiling = Math.min(ceiling, off.get(m.track.id) ?? 0); checked++; if (m.score !== ceiling) clampOk = false; }
    }
    control("past rank 80 each card shows min(its old score, the number above it) - recomputed from the switch-off list", clampOk && checked > 0, `${checked} cards checked`);
  }
  out("");

  if (failedControls > 0) { out("*** A CONTROL FAILED. Everything below is NOT TO BE USED until the tool or the pool is understood. ***"); out(""); }

  out(`SEEDS  -  ${results.length} ${SELFTEST ? "planted" : "random playable tracks, a third from each tempo band (under 115, 115-136, over 136)"}`);
  out(`  ordered by sound: ${acted.length} (${pct(acted.length, results.length)})`);
  for (const [k, v] of [...reasons.entries()].sort((a, b) => b[1] - a[1])) if (k !== "ordered") out(`  fell back, ${k}: ${v}`);
  out("  (library tracks as seeds - NOT what DJs type, so not a rate for real searches)");
  const covs = results.filter((r) => r.head > 0).map((r) => r.withVector / r.head);
  if (covs.length) out(`  head coverage per seed (share of the 80 with a vector): lowest ${pct(Math.min(...covs) * 100, 100)}, median ${pct(quant(covs, 0.5) * 100, 100)}`);
  out("");

  if (acted.length < 5) { out("Fewer than 5 seeds were ordered by sound - too few to describe the numbers."); }
  else {
    const at = (r: R, rank: number) => r.all[Math.min(rank, r.all.length) - 1];
    const readRow = (label: string, rank: number) => {
      const xs = acted.filter((r) => r.all.length >= rank).map((r) => at(r, rank).score);
      out(`  rank ${String(rank).padEnd(3)} ${label.padEnd(11)} low ${f1(quant(xs, 0.05))}   median ${f1(quant(xs, 0.5))}   high ${f1(quant(xs, 0.95))}   (${xs.length} seeds)`);
    };
    out(`WHAT THE DJ READS  -  the shown 0-10 at each rank, over the ${acted.length} seeds ordered by sound (low/high = 5th/95th percentile)`);
    readRow("", 1); readRow("", 5); readRow("(page 1 ends)", PAGE_SIZE); readRow("(last sent)", MATCHES_SENT);
    const gaps = acted.filter((r) => r.all.length >= PAGE_SIZE).map((r) => at(r, 1).score - at(r, PAGE_SIZE).score);
    out(`  gap between rank 1 and rank 16: median ${f1(quant(gaps, 0.5))} points (5th-95th: ${f1(quant(gaps, 0.05))} to ${f1(quant(gaps, 0.95))})`);

    const sent = acted.map((r) => r.all.slice(0, MATCHES_SENT));
    const flat = sent.flat(), page1 = sent.flatMap((s) => s.slice(0, PAGE_SIZE));
    out("");
    out(`EXTREMES AND COLOURS  -  cards the DJ is sent (first ${MATCHES_SENT}), ${flat.length} cards; page 1 only: ${page1.length}`);
    out(`  reading exactly 10.0: ${pct(flat.filter((m) => m.score === 10).length, flat.length)} of sent, ${pct(page1.filter((m) => m.score === 10).length, page1.length)} of page 1`);
    out(`  reading exactly 0.0:  ${pct(flat.filter((m) => m.score === 0).length, flat.length)} of sent, ${pct(page1.filter((m) => m.score === 0).length, page1.length)} of page 1`);
    const band = (xs: Match[]) => `green(8+) ${pct(xs.filter((m) => m.score >= 8).length, xs.length)}  amber(5-7.9) ${pct(xs.filter((m) => m.score >= 5 && m.score < 8).length, xs.length)}  red(<5) ${pct(xs.filter((m) => m.score < 5).length, xs.length)}`;
    out(`  badge colours, sent:   ${band(flat)}`);
    out(`  badge colours, page 1: ${band(page1)}`);

    const tiesIn = (xs: Match[]) => { let t = 0; for (let i = 1; i < xs.length; i++) if (xs[i].score === xs[i - 1].score) t++; return t; };
    const pairs1 = sent.reduce((s, x) => s + Math.max(0, Math.min(x.length, PAGE_SIZE) - 1), 0);
    const pairs64 = sent.reduce((s, x) => s + Math.max(0, x.length - 1), 0);
    out("");
    out(`TIES  -  neighbours showing exactly the same number`);
    out(`  page 1: ${pct(sent.reduce((s, x) => s + tiesIn(x.slice(0, PAGE_SIZE)), 0), pairs1)} of neighbouring pairs;  sent 64: ${pct(sent.reduce((s, x) => s + tiesIn(x), 0), pairs64)}`);
    out(`  different numbers on page 1, median: ${quant(sent.map((x) => new Set(x.slice(0, PAGE_SIZE).map((m) => m.score)).size), 0.5)} of ${PAGE_SIZE}`);

    const deep = acted.filter((r) => r.all.length > SOUND_HEAD);
    out("");
    out(`PAST RANK 80  -  the cards after the sound-ordered head keep the old order and show min(old score, number above)`);
    if (deep.length === 0) out("  no seed had more than 80 candidates.");
    else {
      const share = deep.map((r) => { const t = r.all.slice(SOUND_HEAD); return t.filter((m) => m.score === r.all[SOUND_HEAD - 1].score).length / t.length; });
      out(`  ${deep.length} seeds with a list longer than 80: median list length ${quant(deep.map((r) => r.all.length), 0.5)};`);
      out(`  share of the cards past 80 that show exactly the number at rank 80: median ${pct(quant(share, 0.5) * 100, 100)} (5th-95th: ${pct(quant(share, 0.05) * 100, 100)} to ${pct(quant(share, 0.95) * 100, 100)})`);
      out(`  the number at rank 80, median: ${f1(quant(deep.map((r) => r.all[SOUND_HEAD - 1].score), 0.5))}`);
    }

    // What the live cosines suggest for the range, by the same rule that set the present one (p5 / p99 of
    // the pooled head cosines), and what the same lists would then read.
    const pooled = acted.flatMap((r) => headCosines(r.all));
    const f = quant(pooled, 0.05), c = quant(pooled, 0.99);
    out("");
    out(`SUGGESTED RANGE  -  pooled head cosines over ${acted.length} seeds (n = ${pooled.length}): p1 ${f3(quant(pooled, 0.01))}  p5 ${f3(f)}  median ${f3(quant(pooled, 0.5))}  p95 ${f3(quant(pooled, 0.95))}  p99 ${f3(c)}`);
    out(`  in use:    SOUND_FLOOR ${inUse.floor}  SOUND_CEIL ${inUse.ceil}`);
    out(`  suggested: SOUND_FLOOR ${f3(f)}  SOUND_CEIL ${f3(c)}   ${Math.max(Math.abs(f - inUse.floor), Math.abs(c - inUse.ceil)) > TOLERANCE ? "<- differs by more than 0.03: worth a decision" : "<- within 0.03 of what is in use"}`);
    const asRead = (cs: number) => Math.round(Math.min(1, Math.max(0, (cs - f) / (c - f))) * 100) / 10;
    const cosAt = (rank: number) => quant(acted.filter((r) => r.all.length >= rank && r.all[rank - 1].soundSimilarity !== undefined).map((r) => r.all[rank - 1].soundSimilarity as number), 0.5);
    out(`  with the suggested range a median seed would read: rank 1 ${f1(asRead(cosAt(1)))}, rank 5 ${f1(asRead(cosAt(5)))}, rank 16 ${f1(asRead(cosAt(PAGE_SIZE)))}, rank 64 ${f1(asRead(cosAt(MATCHES_SENT)))}`);
    out(`  Nothing is applied. engine/sound.ts keeps what it has.`);
  }
  out("");
  if (failedControls > 0) out("*** A CONTROL FAILED - see the top. Do not use these numbers. ***\n");

  console.log("\n" + lines.join("\n"));
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  if (failedControls > 0) process.exit(2);
}

main();
