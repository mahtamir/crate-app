// Checks the sound re-rank on a small made-up library, in a throwaway database. Touches nothing real.
//
//   npm run soundtest
//
// Every check has an answer known in advance. The made-up library has three "scenes": each track's sound
// vector sits near one of three random directions, while its tempo, key and mood numbers are random and
// say nothing about the scene. So the old ranking cannot tell the scenes apart, and a re-rank that works
// MUST put the seed's own scene on top. If it does not, or if anything changes with the switch off, this
// stops with FAILED.
//
//   npm run soundtest -- --hash      print only a fingerprint of the switch-off pages (to compare two
//                                    versions of the code on the same made-up library)
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-soundtest-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");
delete process.env.CRATE_SOUND_RERANK;
delete process.env.CRATE_POOL_CUTOFF;
const HASH_ONLY = process.argv.includes("--hash");

// A fixed random stream, so two runs (and two versions of the code) build the identical library.
let state = 20261021;
const rnd = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

const DIM = 1280;
// float32 -> float16 bits, round to nearest even, so the stored bytes are what numpy would write.
function toHalf(x: number): number {
  const f = new Float32Array(1); const u = new Uint32Array(f.buffer); f[0] = x;
  const b = u[0], sign = (b >>> 16) & 0x8000; let exp = ((b >>> 23) & 0xff) - 127 + 15; let man = b & 0x7fffff;
  if (exp <= 0) { if (exp < -10) return sign; man = (man | 0x800000) >> (1 - exp); if (man & 0x1000) man += 0x2000; return sign | (man >> 13); }
  if (exp >= 31) return sign | 0x7c00;
  if (man & 0x1000 && ((man & 0x2fff) !== 0x1000 || man & 0x2000)) { man += 0x2000; if (man & 0x800000) { man = 0; exp++; } }
  return exp >= 31 ? sign | 0x7c00 : sign | (exp << 10) | (man >> 13);
}
function halfBytes(v: number[]): Uint8Array {
  const out = new Uint8Array(DIM * 2);
  v.forEach((x, i) => { const h = toHalf(x); out[2 * i] = h & 0xff; out[2 * i + 1] = h >> 8; });
  return out;
}

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (!HASH_ONLY) console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const db = await import("../engine/db");
  const { findMatches, lastSoundOutcome } = await import("../engine/match");

  // Three scenes, a hundred tracks each. Tempo 120-128, everything else random.
  const centres = [0, 1, 2].map(() => Array.from({ length: DIM }, gauss));
  const tracks: { id: number; scene: number; artist: string }[] = [];
  for (let n = 0; n < 300; n++) {
    const scene = n % 3;
    const artist = `Artist ${n}`;                      // one artist each, so the per-artist cap never bites
    const saved = db.saveTrack(
      {
        artist, title: `Title ${n}`, isrc: `TEST${String(n).padStart(8, "0")}`, deezerId: 1_000_000 + n, deezerArtistId: 5_000_000 + n,
        reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.example/${n}.mp3`, coverUrl: null, artistFans: 1000,
        durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [],
      },
      {
        bpm: 120 + rnd() * 8, pitch: Math.floor(rnd() * 12), mode: rnd() < 0.5 ? 1 : 0, energy: rnd(), danceability: rnd(),
        instrumentalness: rnd(), valence: rnd(), acousticness: rnd(), loudness: -14 + rnd() * 8,
      },
      "reccobeats",
    );
    tracks.push({ id: saved.id, scene, artist });
  }
  const seedRow = tracks[0];                           // scene 0
  const seed = db.findByDbId(seedRow.id)!;
  const ids = (ms: { track: { id: number } }[]) => ms.map((m) => m.track.id);
  const page = (on: boolean, n = 30, s = seed) => {
    if (on) process.env.CRATE_SOUND_RERANK = "1"; else delete process.env.CRATE_SOUND_RERANK;
    try { return findMatches(s, "match", "balanced", n); } finally { delete process.env.CRATE_SOUND_RERANK; }
  };

  const offBefore = page(false, 120);
  const fingerprint = crypto.createHash("sha1").update(JSON.stringify(offBefore.map((m) => [m.track.id, m.score, m.bpmDelta, m.compared]))).digest("hex");
  if (HASH_ONLY) { console.log(fingerprint); return; }
  console.log(`\nsoundtest  (throwaway database in ${dir})`);
  check("library built", db.countTracks() === 300, `${db.countTracks()} tracks`);

  // 1. Empty table: switch on changes nothing.
  const onEmpty = page(true, 120);
  check("switch ON, no vectors stored: same list as OFF", JSON.stringify(offBefore) === JSON.stringify(onEmpty));
  check("log reason, empty table: no seed vector", lastSoundOutcome()?.reason === "no seed vector", JSON.stringify(lastSoundOutcome()));
  page(false, 30);
  check("log reason, switch off: nothing attempted (null)", lastSoundOutcome() === null);

  // Store a vector for every track: centre of its scene plus noise.
  const vecOf = (scene: number) => centres[scene].map((x) => x + 0.6 * gauss());
  db.saveSoundVectors(tracks.map((t) => ({ trackId: t.id, dim: DIM, vec: halfBytes(vecOf(t.scene)) })));
  const cov = db.soundCoverage();
  check("coverage counts every playable track", cov.withSound === 300 && cov.playable === 300, `${cov.withSound} of ${cov.playable}`);

  // 2. Vectors stored, switch off: identical to before they existed.
  check("switch OFF with vectors stored: same list as before they existed", JSON.stringify(page(false, 120)) === JSON.stringify(offBefore));

  // 3. Known answer: switch on puts the seed's scene on top, though tempo/key/mood cannot see scenes.
  const sceneOf = new Map(tracks.map((t) => [t.id, t.scene]));
  const oldTop = ids(offBefore).slice(0, 30).filter((id) => sceneOf.get(id) === 0).length;
  const on = page(true, 120);
  const onTop = ids(on).slice(0, 30).filter((id) => sceneOf.get(id) === 0).length;
  const fullOutcome = lastSoundOutcome();
  check("log reason, every vector stored: ordered, whole head heard", fullOutcome?.reason === "ordered" && fullOutcome.head === 80 && fullOutcome.withVector === 80, JSON.stringify(fullOutcome));
  check("old ranking cannot see scenes (control)", oldTop < 22, `${oldTop} of the top 30 are the seed's scene (about 10 expected by chance)`);
  check("sound ranking puts the seed's scene on top", onTop >= 28, `${onTop} of the top 30`);
  check("same set of tracks in the first 80, only re-ordered", [...ids(on).slice(0, 80)].sort((a, b) => a - b).join() === [...ids(offBefore).slice(0, 80)].sort((a, b) => a - b).join());
  check("past the 80th, the old order is untouched", JSON.stringify(ids(on).slice(80)) === JSON.stringify(ids(offBefore).slice(80)));
  const scores = on.map((m) => m.score);
  check("scores never rise down the page", scores.every((s, i) => i === 0 || s <= scores[i - 1]), `${scores[0]} -> ${scores[scores.length - 1]}`);
  check("sound similarity is descending in the head", on.slice(0, 80).every((m, i, a) => i === 0 || (m.soundSimilarity as number) <= (a[i - 1].soundSimilarity as number) + 1e-9));
  check("a page of 16 is the first 16 of the deeper list", JSON.stringify(ids(page(true, 16))) === JSON.stringify(ids(on).slice(0, 16)));

  // 4. A seed with no vector: today's list, untouched.
  const fresh = db.saveTrack(
    { artist: "Fresh", title: "No Vector", isrc: "TESTFRESH001", deezerId: 2_000_000, deezerArtistId: 6_000_000, reccobeatsId: null, spotifyId: null, previewUrl: "https://cdn.example/fresh.mp3", coverUrl: null, artistFans: 1, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] },
    { bpm: 124, pitch: 5, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 },
    "reccobeats",
  );
  check("a seed with no vector gets today's list", JSON.stringify(page(true, 40, fresh)) === JSON.stringify(page(false, 40, fresh)));
  page(true, 40, fresh);
  check("log reason, seed has no vector: no seed vector", lastSoundOutcome()?.reason === "no seed vector", JSON.stringify(lastSoundOutcome()));

  // 5. Half the candidates have no vector: they follow the ones that do, in their old order.
  const dropped = new Set(tracks.filter((_, i) => i % 2 === 1).map((t) => t.id));
  const noVector = new Set([...dropped, fresh.id]);   // the fresh track above is in the pool now, with no vector
  const dbRaw = new (await import("node:sqlite")).DatabaseSync(process.env.CRATE_DB_PATH!);
  for (const id of dropped) dbRaw.prepare("DELETE FROM track_sound WHERE track_id = ?").run(id);
  dbRaw.close();
  // Default guard (90% of the head must have a vector): at half coverage the list must be left as today's.
  check("below the coverage guard, the list is today's (half the head has vectors)", JSON.stringify(page(true, 120)) === JSON.stringify(page(false, 120)));
  page(true, 120);
  const thin = lastSoundOutcome();
  check("log reason, half the head has vectors: head too thin, counts are the real ones", thin?.reason === "head too thin" && thin.head === 80 && thin.withVector > 0 && thin.withVector < 72, JSON.stringify(thin));
  process.env.CRATE_SOUND_MIN_COVERAGE = "0";                  // guard off, to test the fallback order itself
  const part = page(true, 120);
  const looseOutcome = lastSoundOutcome();
  delete process.env.CRATE_SOUND_MIN_COVERAGE;
  check("log reason, guard off with partial vectors: ordered, fewer than the whole head heard", looseOutcome?.reason === "ordered" && looseOutcome.withVector < looseOutcome.head, JSON.stringify(looseOutcome));
  const head = part.slice(0, 80);
  const firstUnheard = head.findIndex((m) => m.soundSimilarity === undefined);
  check("with partial vectors, vectored tracks come first", firstUnheard > 0 && head.slice(firstUnheard).every((m) => m.soundSimilarity === undefined) && head.slice(0, firstUnheard).every((m) => m.soundSimilarity !== undefined), `${firstUnheard} with sound, then ${head.length - firstUnheard} without`);
  const oldOrderOfUnheard = ids(page(false, 120)).slice(0, 80).filter((id) => noVector.has(id));   // today's order, with the fresh track in the pool
  check("those without a vector keep their old relative order", JSON.stringify(ids(head.slice(firstUnheard))) === JSON.stringify(oldOrderOfUnheard));
  const ps = part.map((m) => m.score);
  check("partial: scores still never rise", ps.every((s, i) => i === 0 || s <= ps[i - 1]));

  // 6. The score range can be re-set from the environment, and unset it is exactly what it was.
  const { soundScore, SOUND_FLOOR, SOUND_CEIL } = await import("../engine/sound");
  const mid = (SOUND_FLOOR + SOUND_CEIL) / 2;
  const clearRange = () => { delete process.env.CRATE_SOUND_FLOOR; delete process.env.CRATE_SOUND_CEIL; };
  clearRange();
  check("range unset: the floor reads 0, the ceiling 10, the midpoint 5 (the old numbers)", soundScore(SOUND_FLOOR) === 0 && soundScore(SOUND_CEIL) === 10 && soundScore(mid) === 5, `${soundScore(SOUND_FLOOR)} / ${soundScore(SOUND_CEIL)} / ${soundScore(mid)}`);
  process.env.CRATE_SOUND_FLOOR = "0.2"; process.env.CRATE_SOUND_CEIL = "0.8";
  check("range set to 0.2-0.8: 0.2 reads 0, 0.8 reads 10, 0.5 reads 5", soundScore(0.2) === 0 && soundScore(0.8) === 10 && soundScore(0.5) === 5, `${soundScore(0.2)} / ${soundScore(0.8)} / ${soundScore(0.5)}`);
  process.env.CRATE_SOUND_FLOOR = "0.9"; process.env.CRATE_SOUND_CEIL = "0.5";
  check("a nonsense range (floor above ceiling) falls back to the old numbers", soundScore(SOUND_FLOOR) === 0 && soundScore(SOUND_CEIL) === 10);
  process.env.CRATE_SOUND_FLOOR = "abc"; delete process.env.CRATE_SOUND_CEIL;
  check("a floor that is not a number is ignored", soundScore(SOUND_FLOOR) === 0 && soundScore(SOUND_CEIL) === 10);
  clearRange();

  // 7. Hiding labels: nothing changes unset; set, exactly those labels' tracks leave the lists and nothing else moves.
  const lblBase = page(false, 120);
  const lblIds = ids(lblBase), lblScores = lblBase.map((m) => m.score);
  const disney = lblIds.slice(0, 5), warp = lblIds.slice(5, 10);
  for (const id of disney) db.attachRelease(id, "Walt Disney Records", []);
  for (const id of warp) db.attachRelease(id, "Warp Records", []);
  delete process.env.CRATE_HIDE_LABELS;
  const unsetIds = ids(page(false, 120));
  check("labels stored but nothing hidden: the same tracks in the same order", JSON.stringify(unsetIds) === JSON.stringify(lblIds));
  process.env.CRATE_HIDE_LABELS = "WALT DISNEY records|Columbia";
  const hiddenPage = page(false, 120), hiddenIds = ids(hiddenPage);
  check("hiding 'WALT DISNEY records' (case ignored): those 5 are gone, all 115 others keep their order and the list refills from deeper",
    disney.every((id) => !hiddenIds.includes(id)) && JSON.stringify(hiddenIds.slice(0, lblIds.length - 5)) === JSON.stringify(lblIds.filter((id) => !disney.includes(id))),
    `${lblIds.length} -> ${hiddenIds.length}`);
  check("the other label (Warp) is untouched", warp.every((id) => hiddenIds.includes(id)));
  check("hiding a label no track has changes nothing", (process.env.CRATE_HIDE_LABELS = "No Such Label", JSON.stringify(ids(page(false, 120)))) === JSON.stringify(lblIds));
  delete process.env.CRATE_HIDE_LABELS;
  void lblScores;

  // 8. Wrong-sized or empty rows are ignored, not crashed on.
  db.saveSoundVectors([{ trackId: tracks[2].id, dim: 3, vec: new Uint8Array(6) }]);
  let crashed = false;
  try { page(true, 40); } catch { crashed = true; }
  check("a malformed stored row does not crash a search", !crashed);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed === 0 ? "\nAll checks passed.\n" : `\n${failed} CHECK(S) FAILED.\n`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
