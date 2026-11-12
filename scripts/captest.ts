// Checks CRATE_SOUND_CAP_BY_SOUND on a made-up library, in a throwaway database. Touches nothing real.
//
//   npx tsx scripts/captest.ts
//
// The switch changes WHICH of an artist's tracks fill that artist's places in the sound-ordered list: the ones
// closest in sound to the seed, not the ones the old score liked best. Every check has an answer known in
// advance. Part 1 plants artists whose closest-sounding track is the one the old score likes LEAST, so the
// right answer under each rule is known exactly. Part 2 runs many seeds on a bigger random library and checks
// properties that must hold for every one. Part 3 checks that nothing moves when the switch is off, when the
// re-rank falls back, or when the seed has no vector.
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-captest-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");
for (const k of ["CRATE_SOUND_RERANK", "CRATE_SOUND_CAP_BY_SOUND", "CRATE_POOL_CUTOFF", "CRATE_GENRE_GUARD", "CRATE_HIDE_LABELS", "CRATE_SOUND_MIN_COVERAGE"]) delete process.env[k];

let state = 20261110;
const rnd = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const DIM = 1280;
function toHalf(x: number): number {
  const f = new Float32Array(1); const u = new Uint32Array(f.buffer); f[0] = x;
  const b = u[0], sign = (b >>> 16) & 0x8000; let exp = ((b >>> 23) & 0xff) - 127 + 15; let man = b & 0x7fffff;
  if (exp <= 0) { if (exp < -10) return sign; man = (man | 0x800000) >> (1 - exp); if (man & 0x1000) man += 0x2000; return sign | (man >> 13); }
  if (exp >= 31) return sign | 0x7c00;
  if (man & 0x1000 && ((man & 0x2fff) !== 0x1000 || man & 0x2000)) { man += 0x2000; if (man & 0x800000) { man = 0; exp++; } }
  return exp >= 31 ? sign | 0x7c00 : sign | (exp << 10) | (man >> 13);
}
const halfBytes = (v: number[]) => { const o = new Uint8Array(DIM * 2); v.forEach((x, i) => { const h = toHalf(x); o[2 * i] = h & 0xff; o[2 * i + 1] = h >> 8; }); return o; };
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const unit = (v: number[]) => { const n = Math.sqrt(dot(v, v)); return v.map((x) => x / n); };
/** A vector whose cosine with sHat is exactly c (up to float16 rounding). */
function withCosine(sHat: number[], c: number): number[] {
  let n = Array.from({ length: DIM }, gauss); const p = dot(n, sHat);
  n = unit(n.map((x, i) => x - p * sHat[i]));
  const k = Math.sqrt(1 - c * c);
  return sHat.map((x, i) => c * x + k * n[i]);
}

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const db = await import("../engine/db");
  const { findMatches, lastSoundOutcome } = await import("../engine/match");
  const { SOUND_HEAD, decodeSound, cosine } = await import("../engine/sound");
  type Features = { bpm: number; pitch: number; mode: number; energy: number; danceability: number; instrumentalness: number; valence: number; acousticness: number; loudness: number };

  const rows: { trackId: number; dim: number; vec: Uint8Array }[] = [];
  let counter = 0;
  const add = (artist: string, title: string, f: Features, vec: number[] | null) => {
    const n = counter++;
    const saved = db.saveTrack(
      { artist, title, isrc: `CAP${String(n).padStart(9, "0")}`, deezerId: 2_000_000 + n, deezerArtistId: 6_000_000 + n, reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.example/${n}.mp3`, coverUrl: null, artistFans: 1000, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] },
      f, "reccobeats",
    );
    if (vec) rows.push({ trackId: saved.id, dim: DIM, vec: halfBytes(vec) });
    return saved;
  };

  // Features by how well the OLD score likes them against the seed (125 BPM, C major, mid mood):
  // perfect > L1 > L2 > L3. All stay inside the tempo window, so every one is an eligible candidate.
  const PERFECT: Features = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  const L1: Features = { ...PERFECT, bpm: 126, mode: 0, energy: 0.6, valence: 0.6 };
  const L2: Features = { ...PERFECT, bpm: 128, pitch: 6, mode: 0, energy: 0.8, valence: 0.2 };
  const L3: Features = { ...PERFECT, bpm: 130, pitch: 6, mode: 0, energy: 0.9, valence: 0.1, danceability: 0.1, instrumentalness: 0.9 };

  const sHat = unit(Array.from({ length: DIM }, gauss));
  const seedTrack = add("The Seed", "Seed Song", PERFECT, sHat);

  // ---- Part 1: planted artists --------------------------------------------------------------------------------
  // Fillers: 120 distinct artists, random mood, vectors unrelated to the seed (cosine near 0).
  for (let i = 0; i < 120; i++) add(`Filler ${i}`, `Filler Song ${i}`, { bpm: 118 + rnd() * 14, pitch: Math.floor(rnd() * 12), mode: rnd() < 0.5 ? 1 : 0, energy: rnd(), danceability: rnd(), instrumentalness: rnd(), valence: rnd(), acousticness: rnd(), loudness: -14 + rnd() * 8 }, Array.from({ length: DIM }, gauss));
  // X: five tracks. The two the old score loves sound unlike the seed (0.60, 0.30); the three it likes least
  // sound closest (0.98, 0.95, 0.90). Old cap keeps X1, X2, X5. Closest-sound should keep X3, X4, X5.
  add("Artist X", "X1", PERFECT, withCosine(sHat, 0.60));
  add("Artist X", "X2", PERFECT, withCosine(sHat, 0.30));
  add("Artist X", "X3", L3, withCosine(sHat, 0.98));
  add("Artist X", "X4", L2, withCosine(sHat, 0.95));
  add("Artist X", "X5", L1, withCosine(sHat, 0.90));
  // Y: three versions of ONE recording (0.97 / 0.96 / 0.95) and two different songs (0.70 / 0.65). Old cap keeps the two
  // different songs and the best-liked version (Y2). Closest-sound must NOT fill itself with three copies of one tune:
  // it should keep the closest version (Y1) and the two different songs.
  add("Artist Y", "Other One", PERFECT, withCosine(sHat, 0.70));
  add("Artist Y", "Third One", PERFECT, withCosine(sHat, 0.65));
  add("Artist Y", "Song Q - Radio Edit", L1, withCosine(sHat, 0.96));
  add("Artist Y", "Song Q (Remastered 2011)", L2, withCosine(sHat, 0.95));
  add("Artist Y", "Song Q", L3, withCosine(sHat, 0.97));
  // Z: Z1 has NO vector and the old score loves it. It must stay. The other places go to the two closest with a vector.
  add("Artist Z", "Z1", PERFECT, null);
  add("Artist Z", "Z4", L1, withCosine(sHat, 0.70));
  add("Artist Z", "Z3", L2, withCosine(sHat, 0.80));
  add("Artist Z", "Z2", L3, withCosine(sHat, 0.88));      // 0.88, not 0.90: a tie with X5 would make the order arbitrary
  add("Artist Z", "Z5", L3, withCosine(sHat, 0.60));
  // W: two tracks, under the cap. Nothing to choose between, nothing may change.
  add("Artist W", "W1", PERFECT, withCosine(sHat, 0.50));
  add("Artist W", "W2", PERFECT, withCosine(sHat, 0.40));
  db.saveSoundVectors(rows); rows.length = 0;

  const seed = db.findByDbId(seedTrack.id)!;
  const run = (s: typeof seed, cap: boolean, rerank = true) => {
    if (rerank) process.env.CRATE_SOUND_RERANK = "1"; else delete process.env.CRATE_SOUND_RERANK;
    if (cap) process.env.CRATE_SOUND_CAP_BY_SOUND = "1"; else delete process.env.CRATE_SOUND_CAP_BY_SOUND;
    try { const list = findMatches(s, "match", "balanced", 400, []); return { list, outcome: lastSoundOutcome() }; }
    finally { delete process.env.CRATE_SOUND_RERANK; delete process.env.CRATE_SOUND_CAP_BY_SOUND; }
  };
  const titlesOf = (list: ReturnType<typeof findMatches>, artist: string) => list.filter((m) => m.track.artist === artist).map((m) => m.track.title).sort();
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

  console.log("PART 1 - planted artists (answers known in advance)");
  const off = run(seed, false), on = run(seed, true);
  check("OFF: artist X keeps the three the old score likes: X1, X2, X5", same(titlesOf(off.list, "Artist X"), ["X1", "X2", "X5"]), titlesOf(off.list, "Artist X").join(","));
  check("ON:  artist X keeps the three that sound closest: X3, X4, X5", same(titlesOf(on.list, "Artist X"), ["X3", "X4", "X5"]), titlesOf(on.list, "Artist X").join(","));
  check("OFF: artist Y keeps the two songs and the best-liked version: Other One, Third One, Song Q - Radio Edit", same(titlesOf(off.list, "Artist Y"), ["Other One", "Song Q - Radio Edit", "Third One"]), titlesOf(off.list, "Artist Y").join(" | "));
  check("ON:  artist Y keeps ONE version (the closest) and the two different songs - never three copies of one tune", same(titlesOf(on.list, "Artist Y"), ["Other One", "Song Q", "Third One"]), titlesOf(on.list, "Artist Y").join(" | "));
  check("OFF: artist Z keeps Z1 (no vector) and the two the old score likes: Z1, Z3, Z4", same(titlesOf(off.list, "Artist Z"), ["Z1", "Z3", "Z4"]), titlesOf(off.list, "Artist Z").join(","));
  check("ON:  artist Z keeps Z1 (no vector, left where it was) and the two closest with a vector: Z1, Z2, Z3", same(titlesOf(on.list, "Artist Z"), ["Z1", "Z2", "Z3"]), titlesOf(on.list, "Artist Z").join(","));
  check("artist W (two tracks, under the cap) is the same on and off", same(titlesOf(off.list, "Artist W"), titlesOf(on.list, "Artist W")) && titlesOf(on.list, "Artist W").length === 2, titlesOf(on.list, "Artist W").join(","));
  check("every artist keeps the same NUMBER of tracks on and off", [...new Set(off.list.map((m) => m.track.artist))].every((a) => titlesOf(off.list, a).length === titlesOf(on.list, a).length) && off.list.length === on.list.length, `${off.list.length} / ${on.list.length} tracks`);
  const top = on.list.slice(0, 4).map((m) => m.track.title);
  check("ON: the list opens with the closest-sounding tracks in order: X3 (0.98), Song Q (0.97), X4 (0.95), X5 (0.90)", same(top, ["X3", "Song Q", "X4", "X5"]), top.join(", "));
  check("ON: the tool reports exactly 6 places changed (X 2, Y 3, Z 1), and some of them inside the first 80", on.outcome?.cap?.swapped === 6 && (on.outcome?.cap?.examined ?? 0) > 0 && (on.outcome?.cap?.headSwapped ?? -1) >= 2 && (on.outcome?.cap?.headSwapped ?? 99) <= 6, JSON.stringify(on.outcome?.cap));
  check("OFF: no cap measurements are reported", off.outcome?.cap === undefined);
  const tailOk = on.list.every((m, i) => i === 0 || m.score <= on.list[i - 1].score);
  check("ON: scores never rise down the list (the existing ceiling rule still holds)", tailOk);
  const heardDesc = on.list.slice(0, SOUND_HEAD).filter((m) => m.soundSimilarity !== undefined).every((m, i, a) => i === 0 || (a[i - 1].soundSimilarity as number) >= (m.soundSimilarity as number));
  check("ON: the head is still ordered purely by sound, closest first", heardDesc);

  // ---- Part 3 (the small ones, on the same library): nothing moves when it should not -----------------------------
  console.log("\nPART 3 - nothing moves when it should not");
  const plainOff = run(seed, false, false), plainOn = run(seed, true, false);
  const sig = (l: ReturnType<typeof findMatches>) => JSON.stringify(l.map((m) => [m.track.id, m.score, m.bpmDelta, m.compared]));
  check("sound re-rank OFF, cap switch ON: the list is exactly the plain list", sig(plainOff.list) === sig(plainOn.list));
  const noVec = db.findByDbId(db.findByQuery("Artist Z - Z1")!.id)!;     // Z1 has no vector
  const a = run(noVec, false), b = run(noVec, true);
  check("a seed with NO vector: the cap switch changes nothing (falls back to today's order)", sig(a.list) === sig(b.list) && a.outcome?.reason === "no seed vector" && b.outcome?.reason === "no seed vector", `${a.outcome?.reason} / ${b.outcome?.reason}`);
  process.env.CRATE_SOUND_MIN_COVERAGE = "1";   // every head track must have a vector; Z1 has none
  const c = run(seed, false), d = run(seed, true);
  check("head too thin (a head track has no vector, coverage demanded 100%): the cap switch changes nothing", sig(c.list) === sig(d.list) && c.outcome?.reason === "head too thin", `${c.outcome?.reason} / ${d.outcome?.reason}`);
  delete process.env.CRATE_SOUND_MIN_COVERAGE;

  // ---- Part 2: properties over many seeds on a bigger random library ---------------------------------------------
  console.log("\nPART 2 - properties that must hold for every seed (bigger random library)");
  const centres = [0, 1, 2, 3].map(() => unit(Array.from({ length: DIM }, gauss)));
  const artists = 70;
  const lib: number[] = [];
  for (let n = 0; n < 560; n++) {
    const artist = `Rand ${n % artists}`;                         // about 8 tracks each, so the cap of 3 bites
    const scene = (n % artists) % 4;                              // an artist sounds like one scene, with variation
    const vec = unit(centres[scene].map((x) => 0.8 * x + 0.6 * gauss() / Math.sqrt(DIM) * Math.sqrt(DIM) * 0.05));
    const noVector = n % 23 === 0;                                // some tracks have no vector at all
    const s = add(artist, `Rand Song ${n}`, { bpm: 120 + rnd() * 8, pitch: Math.floor(rnd() * 12), mode: rnd() < 0.5 ? 1 : 0, energy: rnd(), danceability: rnd(), instrumentalness: rnd(), valence: rnd(), acousticness: rnd(), loudness: -14 + rnd() * 8 }, noVector ? null : vec.map((x) => x + 0.35 * gauss() / Math.sqrt(DIM) * 3));
    lib.push(s.id);
  }
  db.saveSoundVectors(rows); rows.length = 0;

  let seedsRun = 0, ordered = 0, anyChange = 0, bad: string[] = [];
  const flag = (cond: boolean, msg: string) => { if (!cond && bad.length < 6) bad.push(msg); };
  for (let k = 0; k < 40; k++) {
    const sd = db.findByDbId(lib[Math.floor(rnd() * lib.length)])!;
    const A = run(sd, false), B = run(sd, true);
    seedsRun++;
    if (A.outcome?.reason !== "ordered") { flag(sig(A.list) === sig(B.list), `seed ${sd.id}: fell back (${A.outcome?.reason}) but the cap switch still changed the list`); continue; }
    ordered++;
    const ids = (l: typeof A.list) => l.map((m) => m.track.id);
    const byArtist = (l: typeof A.list) => { const mp = new Map<string, number[]>(); for (const m of l) { const x = mp.get(m.track.artist) ?? []; x.push(m.track.id); mp.set(m.track.artist, x); } return mp; };
    const offBy = byArtist(A.list), onBy = byArtist(B.list);
    flag(A.list.length === B.list.length, `seed ${sd.id}: list length changed ${A.list.length} -> ${B.list.length}`);
    flag(new Set(ids(B.list)).size === B.list.length, `seed ${sd.id}: duplicate track in the ON list`);
    flag([...onBy.values()].every((v) => v.length <= 3), `seed ${sd.id}: an artist has more than 3 tracks`);
    flag(offBy.size === onBy.size && [...offBy.keys()].every((a2) => (onBy.get(a2)?.length ?? -1) === (offBy.get(a2) as number[]).length), `seed ${sd.id}: an artist's number of places changed`);
    const headArtists = new Set(A.list.slice(0, SOUND_HEAD).map((m) => m.track.artist));
    flag([...offBy.keys()].filter((a2) => !headArtists.has(a2)).every((a2) => JSON.stringify((offBy.get(a2) as number[]).slice().sort()) === JSON.stringify((onBy.get(a2) as number[]).slice().sort())), `seed ${sd.id}: an artist with nothing in the head was changed`);
    flag(B.list.every((m) => offBy.has(m.track.artist)), `seed ${sd.id}: a track from an artist that was not in the OFF list appeared`);
    // Never worse: for each artist in the head, the summed closeness of what they keep is at least what it was.
    const seedVec = decodeSound(db.soundVectors([sd.id]).get(sd.id)!)!;
    const cos = (id: number) => { const bl = db.soundVectors([id]).get(id); const v = bl ? decodeSound(bl) : null; return v ? cosine(seedVec, v) : 0; };
    for (const a2 of headArtists) {
      // "Artist Y" is the one planted artist whose tracks are versions of ONE recording. The old rule may keep two
      // copies of that tune and the new rule keeps one copy plus a different song, which is slightly less similar
      // BY DESIGN (it is what the same-recording guard is for, and Part 1 checks it). Every other artist here has
      // all-different titles, where "never worse" must hold.
      if (a2 === "Artist Y") continue;
      const so = (offBy.get(a2) as number[]).reduce((s, id) => s + cos(id), 0), sn = (onBy.get(a2) as number[]).reduce((s, id) => s + cos(id), 0);
      flag(sn >= so - 1e-6, `seed ${sd.id}: ${a2} keeps LESS-similar tracks on (${sn.toFixed(3)} vs ${so.toFixed(3)})`);
    }
    flag(B.list.every((m, i) => i === 0 || m.score <= B.list[i - 1].score), `seed ${sd.id}: a score rises down the ON list`);
    flag(B.list.slice(0, SOUND_HEAD).filter((m) => m.soundSimilarity !== undefined).every((m, i, arr) => i === 0 || (arr[i - 1].soundSimilarity as number) >= (m.soundSimilarity as number)), `seed ${sd.id}: the ON head is not ordered by sound`);
    if (sig(A.list) !== sig(B.list)) anyChange++;
  }
  check(`${seedsRun} random seeds, ${ordered} ordered by sound: no property was broken`, bad.length === 0 && ordered >= 25, bad.length ? bad.join(" || ") : `${anyChange} of ${ordered} lists differ with the switch on`);
  check("the switch actually does something on this library (at least 5 lists differ), so the properties above were tested on real changes", anyChange >= 5, `${anyChange} of ${ordered}`);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}
main();
