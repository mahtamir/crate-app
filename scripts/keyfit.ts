// How often is the key dot green? Read-only: prints numbers, applies and writes nothing.
//
//   npm run keyfit                       40 random library seeds (needs the live library: refuses a small one)
//   npm run keyfit -- 60                 more seeds
//   npm run keyfit -- --selftest         a made-up library with the answer known in advance
//
// On the live server:
//   cd ~/Crate-cal && DOTENV_CONFIG_PATH=/root/Crate/.env CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run keyfit
//
// For each seed (a random library song that has a key) it builds the match list the way the app does and tallies the dot colour of each
// match against the seed's key: green = same key, relative key or one step on the wheel; amber = two steps or diagonal; red = clash. It
// reports the share on page one (16), on the first 64 (what the app downloads), and on the first 400 (a stand-in for every candidate that
// passed the tempo gate). If page one is far greener than the 400, the ranking itself favours compatible keys, which is why the dots
// on the first page are mostly green.
//
// KNOWN-ANSWER CONTROLS, run first. A failure means the numbers are labelled NOT TO BE USED and the exit code is 2:
//   1. the colour rule on keys whose answer is fixed (8B vs 8B green, 8B vs 9B green, 8B vs 10B amber, 8B vs 2B red);
//   2. (--selftest) a planted library where every candidate is identical except its key: 14 of the best 16 are green and 2 are amber.
import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const SELFTEST = process.argv.includes("--selftest");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const SAMPLES = Number(args[0] || 40);
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const PAGE = 16, SENT = 64, DEEP = 400;

let failedControls = 0;
const lines: string[] = [];
const out = (s = "") => lines.push(s);
const control = (name: string, ok: boolean, detail = "") => { out(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failedControls++; };
const pct = (x: number) => `${Math.round(100 * x)}%`;

async function main() {
  let dbPath = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  let tmpDir = "";
  if (SELFTEST) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-keyfit-"));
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
  const { findMatches, toCamelot } = await import("../engine/match");
  const { keyRelation } = await import("../src/lib/mix");
  type Seed = NonNullable<ReturnType<typeof db.findByDbId>>;

  const tone = (seed: Seed, cand: Seed) => keyRelation(toCamelot(seed.pitch, seed.mode), toCamelot(cand.pitch, cand.mode))?.tone ?? null;
  const tally = (seed: Seed, ids: Seed[]) => { const c = { good: 0, ok: 0, bad: 0, none: 0 }; for (const t of ids) { const k = tone(seed, t); if (k === null) c.none++; else c[k]++; } return c; };

  let seeds: Seed[] = [];
  if (SELFTEST) {
    const F = { bpm: 125, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
    // pitch + mode -> Camelot. mode 1 = major. Camelot 8B = C major (pitch 0). Relative minor 8A = A minor (pitch 9, mode 0).
    const key = (pitch: number, mode: number) => ({ pitch, mode });
    let n = 0;
    const add = (artist: string, k: { pitch: number; mode: number }) => { const i = n++; return db.saveTrack({ artist, title: `T${i}`, isrc: `KF${String(i).padStart(9, "0")}`, deezerId: 8_000_000 + i, deezerArtistId: 8_500_000 + i, reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.example/${i}.mp3`, coverUrl: null, artistFans: 1000, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] }, { ...F, ...k }, "reccobeats"); };
    const seed = add("The Seed", key(0, 1));                                    // 8B
    for (let i = 0; i < 3; i++) add(`Same ${i}`, key(0, 1));                    // 8B  -> green (3)
    for (let i = 0; i < 5; i++) add(`Relative ${i}`, key(9, 0));                // 8A  -> green (5)
    for (let i = 0; i < 3; i++) add(`StepUp ${i}`, key(7, 1));                  // 9B  -> green (3)
    for (let i = 0; i < 3; i++) add(`StepDown ${i}`, key(5, 1));                // 7B  -> green (3)   14 green in all
    for (let i = 0; i < 5; i++) add(`TwoSteps ${i}`, key(2, 1));                // 10B -> amber (5)
    for (let i = 0; i < 8; i++) add(`Clash ${i}`, key(6, 1));                   // 2B  -> red (8)
    seeds = [db.findByDbId(seed.id)!];
  } else {
    const per = Math.ceil(SAMPLES / 3);
    for (const [lo, hi] of [[0, 115], [115, 135], [135, 400]] as const) {
      for (let tries = 0; tries < 20 && seeds.filter((s) => s.bpm >= lo && s.bpm < hi).length < per; tries++) {
        for (const t of db.samplePlayableInBand(lo, hi, per * 3)) {
          if (seeds.some((s) => s.id === t.id) || seeds.filter((s) => s.bpm >= lo && s.bpm < hi).length >= per) continue;
          if (t.pitch !== null && t.mode !== null) seeds.push(t);
        }
      }
    }
  }

  out(`KEY FIT  -  ${SELFTEST ? "MADE-UP LIBRARY (selftest)" : `${seeds.length} random library songs that have a key`}`);
  out(process.env.CRATE_GENRE_GUARD ? "Genre guard: ON (as on the live app)." : "Genre guard: OFF  <-- the live app runs it ON. Run again with DOTENV_CONFIG_PATH=/root/Crate/.env in front.");
  out("");
  out("CONTROLS (a failure means: do not use the numbers)");
  const r = (a: string, b: string) => keyRelation(a, b)?.tone;
  control("the colour rule on fixed answers: 8B/8B green, 8B/9B green, 8B/10B amber, 8B/2B red", r("8B", "8B") === "good" && r("8B", "9B") === "good" && r("8B", "10B") === "ok" && r("8B", "2B") === "bad");
  if (SELFTEST) {
    const list = findMatches(seeds[0], "match", "balanced", DEEP, []).map((m) => m.track as Seed);
    const t = tally(seeds[0], list.slice(0, PAGE));
    control("planted library, best 16: 14 green, 2 amber, 0 red", t.good === 14 && t.ok === 2 && t.bad === 0, JSON.stringify(t));
  }

  const rows = { page: { good: 0, ok: 0, bad: 0, none: 0 }, sent: { good: 0, ok: 0, bad: 0, none: 0 }, deep: { good: 0, ok: 0, bad: 0, none: 0 } };
  const add = (acc: { good: number; ok: number; bad: number; none: number }, c: { good: number; ok: number; bad: number; none: number }) => { acc.good += c.good; acc.ok += c.ok; acc.bad += c.bad; acc.none += c.none; };
  for (const seed of seeds) {
    delete process.env.CRATE_SOUND_RERANK;
    if (!SELFTEST) process.env.CRATE_SOUND_RERANK = "1";
    let list: Seed[];
    try { list = findMatches(seed, "match", "balanced", DEEP, []).map((m) => m.track as Seed); } finally { delete process.env.CRATE_SOUND_RERANK; }
    add(rows.page, tally(seed, list.slice(0, PAGE))); add(rows.sent, tally(seed, list.slice(0, SENT))); add(rows.deep, tally(seed, list.slice(0, DEEP)));
  }
  const share = (c: { good: number; ok: number; bad: number; none: number }) => { const n = c.good + c.ok + c.bad; return n ? { g: c.good / n, o: c.ok / n, b: c.bad / n, none: c.none, n } : { g: NaN, o: NaN, b: NaN, none: c.none, n: 0 }; };
  out("");
  out(`SHARE OF EACH DOT COLOUR AMONG THE MATCHES  -  all ${seeds.length} seed${seeds.length === 1 ? "" : "s"} together`);
  out(`  ${"".padEnd(38)}green   amber   red     (matches counted)`);
  for (const [label, acc] of [["page one (the first 16)", rows.page], ["the first 64 (what the app downloads)", rows.sent], ["the first 400 (about every candidate)", rows.deep]] as const) {
    const s = share(acc);
    out(`  ${label.padEnd(38)}${pct(s.g).padEnd(8)}${pct(s.o).padEnd(8)}${pct(s.b).padEnd(8)}${s.n}${s.none ? `  (+${s.none} with no key, no dot)` : ""}`);
  }
  out("");
  out("HOW TO READ IT: if page one is mostly green and the first 400 are not, the ranking already prefers compatible keys, so a green dot on");
  out("page one tells you little; the dot matters more further down the list or under a focus that cares less about key. These seeds are");
  out("random library songs, not real searches.");

  const text = lines.join("\n");
  console.log(failedControls ? `${text}\n\n${failedControls} CONTROL(S) FAILED - THE NUMBERS ABOVE ARE NOT TO BE USED.` : text);
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(failedControls ? 2 : 0);
}
main();
