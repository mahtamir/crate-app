// Does the "Match focus" setting actually change the first page? Read-only: prints numbers, applies and writes nothing.
//
//   npm run focuscompare                    40 random seeds from the library (needs the live library: refuses a small one)
//   npm run focuscompare -- 60              more seeds, steadier numbers
//   npm run focuscompare -- --selftest      a made-up library with answers known in advance
//
// On the live server, run it from the folder with the new code and point it at the live files:
//   cd ~/Crate-cal && DOTENV_CONFIG_PATH=/root/Crate/.env CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run focuscompare
//
// WHAT IT ANSWERS. For each seed it builds the first page (16 songs) five times, once per focus setting, with the sound-
// fingerprint ordering OFF and then ON (live runs it ON). It reports how much of page one is the same as under "Balanced".
// 100% means the focus setting changed nothing on page one. The seeds are random library songs that HAVE a fingerprint, not what
// DJs really type, so this is not a rate for real searches.
//
// KNOWN-ANSWER CONTROLS, run first. If one fails the numbers are labelled NOT TO BE USED and the exit code is 2:
//   1. the same search twice gives the same page (otherwise the numbers below are noise);
//   2. "Balanced" against itself is 100%;
//   3. (--selftest only) a planted pair: A has the tempo, B has the energy. With the sound order OFF, "BPM focus" must put A first
//      and "Energy focus" must put B first. With it ON, with B planted as the closer-sounding one, B must come first under BOTH.
import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const SELFTEST = process.argv.includes("--selftest");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const SAMPLES = Number(args[0] || 40);
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const RANKED_CEILING = 400, PAGE = 16, DEEP = 64;
const DIM = 1280;
const FOCI = [
  { key: "balanced", text: "Balanced" }, { key: "bpm", text: "BPM focus" }, { key: "energy", text: "Energy focus" },
  { key: "vibe", text: "Vibe focus" }, { key: "danceability", text: "Danceability focus" },
] as const;
type Focus = (typeof FOCI)[number]["key"];

let state = 20261112;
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
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const unit = (v: number[]) => { const n = Math.sqrt(dot(v, v)); return v.map((x) => x / n); };
function withCosine(sHat: number[], c: number): number[] { let n = Array.from({ length: DIM }, gauss); const p = dot(n, sHat); n = unit(n.map((x, i) => x - p * sHat[i])); const k = Math.sqrt(1 - c * c); return sHat.map((x, i) => c * x + k * n[i]); }

let failedControls = 0;
const lines: string[] = [];
const out = (s = "") => lines.push(s);
const control = (name: string, ok: boolean, detail = "") => { out(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failedControls++; };
const pct = (x: number) => `${Math.round(100 * x)}%`;

async function main() {
  let dbPath = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  let tmpDir = "";
  if (SELFTEST) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-focuscompare-"));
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
  const { findMatches } = await import("../engine/match");
  type Seed = NonNullable<ReturnType<typeof db.findByDbId>>;

  const run = (seed: Seed, focus: Focus, sound: boolean): number[] => {
    if (sound) process.env.CRATE_SOUND_RERANK = "1"; else delete process.env.CRATE_SOUND_RERANK;
    try { return findMatches(seed, "match", focus, RANKED_CEILING, []).map((m) => m.track.id); } finally { delete process.env.CRATE_SOUND_RERANK; }
  };

  let seeds: Seed[] = [];
  let planted: { seed: Seed; a: number; b: number } | null = null;
  if (SELFTEST) {
    const rows: { trackId: number; dim: number; vec: Uint8Array }[] = [];
    let n = 0;
    const add = (artist: string, f: { bpm: number; energy: number }, vec: number[]) => {
      const i = n++;
      const t = db.saveTrack({ artist, title: `T${i}`, isrc: `FC${String(i).padStart(9, "0")}`, deezerId: 9_000_000 + i, deezerArtistId: 9_500_000 + i, reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.example/${i}.mp3`, coverUrl: null, artistFans: 1000, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] },
        { bpm: f.bpm, pitch: 0, mode: 1, energy: f.energy, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 }, "reccobeats");
      rows.push({ trackId: t.id, dim: DIM, vec: halfBytes(vec) });
      return t;
    };
    const sHat = unit(Array.from({ length: DIM }, gauss));
    const seed = add("The Seed", { bpm: 125, energy: 0.9 }, sHat);
    const a = add("Artist A", { bpm: 125, energy: 0.1 }, withCosine(sHat, 0.5));   // the tempo is perfect, the energy is far
    const b = add("Artist B", { bpm: 129, energy: 0.9 }, withCosine(sHat, 0.9));   // the energy is perfect, the tempo is 4 BPM off, and it SOUNDS closer
    for (let i = 0; i < 60; i++) add(`Filler ${i}`, { bpm: 118 + rnd() * 14, energy: rnd() }, Array.from({ length: DIM }, gauss));
    db.saveSoundVectors(rows);
    planted = { seed: db.findByDbId(seed.id)!, a: a.id, b: b.id };
    seeds = [planted.seed];
  } else {
    const per = Math.ceil(SAMPLES / 3);
    for (const [lo, hi] of [[0, 115], [115, 135], [135, 400]] as const) {
      for (let tries = 0; tries < 20 && seeds.filter((s) => s.bpm >= lo && s.bpm < hi).length < per; tries++) {
        for (const t of db.samplePlayableInBand(lo, hi, per * 3)) {
          if (seeds.some((s) => s.id === t.id) || seeds.filter((s) => s.bpm >= lo && s.bpm < hi).length >= per) continue;
          if (db.soundVectors([t.id]).has(t.id)) seeds.push(t);
        }
      }
    }
  }

  out(`FOCUS COMPARE  -  ${SELFTEST ? "MADE-UP LIBRARY (selftest)" : `${seeds.length} random library songs that have a sound fingerprint`}`);
  out(process.env.CRATE_GENRE_GUARD ? "Genre guard: ON (as on the live app)." : "Genre guard: OFF  <-- the live app runs it ON. Run again with DOTENV_CONFIG_PATH=/root/Crate/.env in front.");
  out("");
  out("CONTROLS (a failure means: do not use the numbers)");
  const probeSeed = seeds[0];
  control("the same search twice gives the same page", !!probeSeed && JSON.stringify(run(probeSeed, "bpm", true).slice(0, PAGE)) === JSON.stringify(run(probeSeed, "bpm", true).slice(0, PAGE)));
  control("Balanced against itself is 100%", !!probeSeed && JSON.stringify(run(probeSeed, "balanced", false).slice(0, PAGE)) === JSON.stringify(run(probeSeed, "balanced", false).slice(0, PAGE)));
  if (planted) {
    const pos = (ids: number[], id: number) => { const i = ids.indexOf(id); return i < 0 ? 999 : i; };
    const off = (f: Focus) => run(planted!.seed, f, false), on = (f: Focus) => run(planted!.seed, f, true);
    control("sound order OFF, BPM focus: the tempo-perfect track (A) comes before the energy-perfect one (B)", pos(off("bpm"), planted.a) < pos(off("bpm"), planted.b), `A at ${pos(off("bpm"), planted.a)}, B at ${pos(off("bpm"), planted.b)}`);
    control("sound order OFF, Energy focus: B comes before A", pos(off("energy"), planted.b) < pos(off("energy"), planted.a), `A at ${pos(off("energy"), planted.a)}, B at ${pos(off("energy"), planted.b)}`);
    control("sound order ON: B (the closer-sounding track) comes before A under BOTH focus settings", pos(on("bpm"), planted.b) < pos(on("bpm"), planted.a) && pos(on("energy"), planted.b) < pos(on("energy"), planted.a), `BPM: A ${pos(on("bpm"), planted.a)} B ${pos(on("bpm"), planted.b)} | Energy: A ${pos(on("energy"), planted.a)} B ${pos(on("energy"), planted.b)}`);
  }

  // The measurement
  type Cell = { page: number[]; deep: number[]; same: number };
  const table = new Map<string, Cell>();
  const keyOf = (f: Focus, s: boolean) => `${f}|${s ? "on" : "off"}`;
  const overlap = (a: number[], b: number[], n: number) => { const B = new Set(b.slice(0, n)); return a.slice(0, n).filter((x) => B.has(x)).length / n; };
  for (const sound of [false, true]) {
    const base = seeds.map((s) => run(s, "balanced", sound));
    for (const f of FOCI) {
      const lists = f.key === "balanced" ? base : seeds.map((s) => run(s, f.key, sound));
      let page = 0, deep = 0, same = 0;
      lists.forEach((l, i) => { page += overlap(l, base[i], PAGE); deep += overlap(l, base[i], DEEP); if (JSON.stringify(l.slice(0, PAGE)) === JSON.stringify(base[i].slice(0, PAGE))) same++; });
      table.set(keyOf(f.key, sound), { page: [page / lists.length], deep: [deep / lists.length], same });
    }
  }
  out("");
  out(`HOW MUCH OF PAGE ONE (${PAGE} songs) IS THE SAME AS UNDER "BALANCED"  -  average over ${seeds.length} seed${seeds.length === 1 ? "" : "s"}`);
  out("  100% = the setting changed nothing on page one.   Right column is how live runs.");
  out(`  ${"".padEnd(22)}sound order OFF    sound order ON`);
  for (const f of FOCI.slice(1)) {
    const o = table.get(keyOf(f.key, false))!, n = table.get(keyOf(f.key, true))!;
    out(`  ${f.text.padEnd(22)}${pct(o.page[0]).padEnd(18)}${pct(n.page[0])}`);
  }
  out("");
  out(`SAME AS ABOVE FOR THE FIRST ${DEEP} (what the app downloads at once)`);
  for (const f of FOCI.slice(1)) {
    const o = table.get(keyOf(f.key, false))!, n = table.get(keyOf(f.key, true))!;
    out(`  ${f.text.padEnd(22)}${pct(o.deep[0]).padEnd(18)}${pct(n.deep[0])}`);
  }
  out("");
  out(`SEEDS WHERE PAGE ONE IS EXACTLY THE SAME SONGS IN THE SAME ORDER AS "BALANCED" (out of ${seeds.length})`);
  for (const f of FOCI.slice(1)) {
    const o = table.get(keyOf(f.key, false))!, n = table.get(keyOf(f.key, true))!;
    out(`  ${f.text.padEnd(22)}${String(o.same).padEnd(18)}${n.same}`);
  }
  out("");
  out("HOW TO READ IT: if the right column is near 100%, the focus setting barely changes what a tester sees, because the sound order decides");
  out("the first page. The left column is what the setting would do with no sound order. These seeds are random library songs, not real searches.");

  const text = lines.join("\n");
  console.log(failedControls ? `${text}\n\n${failedControls} CONTROL(S) FAILED - THE NUMBERS ABOVE ARE NOT TO BE USED.` : text);
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(failedControls ? 2 : 0);
}
main();
