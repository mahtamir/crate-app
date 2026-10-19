// Which stored fact about a track predicts which one Mahta's ear picks?
//
//   npm run fieldcheck
//
// This is the analysis the taste quiz was built for (handoff/NEXT-SESSION-TASTE-TEST.md, "What the
// data is for"). In each answered round (a seed and three tracks, one picked) it asks of every
// stored field: did the picked track have a higher - or a lower - value than the average of the
// two it beat? Counted over rounds. A field that does this far more often than a coin would is a
// lead; a field that does not is not a signal, however plausible it sounded.
//
// THE BAR, FIXED BEFORE ANYONE LOOKED (2026-10-19):
//   a field counts as a signal only if, in at least 10 rounds where it differs, the picked track
//   falls on the same side (always higher, or always lower) often enough that the 99% Wilson lower
//   bound of that share is above 50%. 99%, not 95%, because about twenty fields are tested at once
//   and at 95% one of them would clear the bar by luck most of the time. Direction is not
//   guessed in advance: both sides are checked, so the bar is two-sided by construction.
//
// CONTROLS that must come out flat, and are printed with the rest:
//   - "control: arbitrary hash of the id" is noise by construction. If it passes, the method is broken.
//   - Before touching any real answer the script runs its own self-test on made-up rounds whose
//     answer is known (a planted always-quieter pick must read 100%, a planted random one must not
//     pass), and stops if either is wrong.
//
// Per person, never merged. Rounds where "none of them" was chosen are skipped (there is nothing to
// say about which track won). Listening time is NOT used to throw rounds out: the quiz page
// undercounted the last clip played until it was fixed, so "too thin" flags on older rows cannot
// be trusted. The count of rows the old rule would have dropped is printed for reference.
//
// Read-only: no network, no writes. Refuses to start on a missing or small database, because
// importing engine/db.ts would otherwise create an empty one.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_TRACKS = 10_000;
const MIN_ROUNDS_PER_PERSON = 8;
const MIN_INFORMATIVE = 10;     // rounds in which a field differs, before it may count as a signal
const Z99 = 2.576;
const MIN_LISTEN_MS = 5000;     // only to report how many rows the OLD rule would have dropped

// ---------- pure statistics (self-tested below) ----------

export interface Obs { picked: number | null; others: (number | null)[] }

/** Picked higher / lower than the mean of the others, over rounds where all values are known. */
export function tally(obs: Obs[]): { up: number; down: number; n: number } {
  let up = 0, down = 0;
  for (const o of obs) {
    if (o.picked === null || o.others.some((x) => x === null)) continue;
    const mean = (o.others as number[]).reduce((a, b) => a + b, 0) / o.others.length;
    if (o.picked > mean + 1e-9) up++;
    else if (o.picked < mean - 1e-9) down++;
  }
  return { up, down, n: up + down };
}

/** Lower end of the Wilson score interval for k successes in n at the given z. */
export function wilsonLow(k: number, n: number, z: number): number {
  if (n === 0) return 0;
  const p = k / n, z2 = z * z;
  const centre = p + z2 / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return (centre - half) / (1 + z2 / n);
}

export function verdict(t: { up: number; down: number; n: number }): { side: "higher" | "lower" | "-"; share: number; low: number; signal: boolean } {
  if (t.n === 0) return { side: "-", share: 0, low: 0, signal: false };
  const high = t.up >= t.down;
  const k = high ? t.up : t.down;
  const low = wilsonLow(k, t.n, Z99);
  return { side: high ? "higher" : "lower", share: k / t.n, low, signal: t.n >= MIN_INFORMATIVE && low > 0.5 };
}

// ---------- self-test: known answers, run before any real data is read ----------

function selfTest(): void {
  const fails: string[] = [];
  // Planted: the picked track is always the lowest of three -> must read 100% "lower", and be a signal.
  const quiet: Obs[] = Array.from({ length: 30 }, (_, i) => ({ picked: -14, others: [-6 - (i % 3), -9] }));
  const v1 = verdict(tally(quiet));
  if (!(v1.side === "lower" && v1.share === 1 && v1.signal)) fails.push(`always-lower should be a 100% signal, got ${JSON.stringify(v1)}`);
  // Planted: strictly alternating picks, 15 higher and 15 lower -> must not be a signal.
  const alt: Obs[] = Array.from({ length: 30 }, (_, i) => ({ picked: i % 2 ? 1 : -1, others: [0, 0] }));
  const t2 = tally(alt), v2 = verdict(t2);
  if (v2.signal || t2.n !== 30) fails.push(`alternating picks must not be a signal, got ${JSON.stringify({ ...t2, ...v2 })}`);
  // Ties are left out, not counted for either side.
  const t = tally([{ picked: 5, others: [5, 5] }, { picked: 6, others: [5, 5] }, { picked: null, others: [1, 1] }, { picked: 1, others: [null, 1] }]);
  if (t.n !== 1 || t.up !== 1) fails.push(`ties/unknowns must be skipped, got ${JSON.stringify(t)}`);
  // Wilson bound: 17 of 24 is the smallest 24-round result that clears 50% at 95% - but not at 99%.
  if (wilsonLow(17, 24, 1.96) <= 0.5) fails.push("17/24 should clear 50% at 95%");
  if (wilsonLow(17, 24, Z99) > 0.5) fails.push("17/24 should NOT clear 50% at 99%");
  if (wilsonLow(22, 24, Z99) <= 0.5) fails.push("22/24 should clear 50% at 99%");
  if (fails.length) {
    console.error("SELF-TEST FAILED - the method is wrong, nothing printed below could be trusted:\n  " + fails.join("\n  "));
    process.exit(1);
  }
}

// ---------- the fields ----------

type Cand = import("../engine/types").AnalyzedTrack;
interface Ctx { seed: Cand; rank: number; score: number; related: Set<number>; norm: (s: string) => string; camelot: (p: number | null, m: number | null) => string | null }
interface Field { name: string; reads: string; f: (c: Cand, x: Ctx) => number | null }

const num = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const absDiff = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.abs(a - b));
const signedDiff = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);

/** Same table as engine/match.ts camelotCompatibility; copied so this script imports nothing that writes. */
function keyCompat(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const na = parseInt(a, 10), nb = parseInt(b, 10), la = a.slice(-1), lb = b.slice(-1);
  const step = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12);
  if (step === 0 && la === lb) return 1.0;
  if (step === 0) return 0.8;
  if (step === 1 && la === lb) return 0.8;
  if (step === 2 && la === lb) return 0.5;
  if (step === 1) return 0.5;
  return 0.1;
}

/** Tempo distance after allowing half and double time, as the engine does. */
function tempoGap(a: number, b: number): number {
  return Math.min(Math.abs(a - b), Math.abs(a - 2 * b), Math.abs(2 * a - b));
}

const FIELDS: Field[] = [
  { name: "rank in Crate's list", reads: "higher = deeper down the list", f: (_c, x) => x.rank },
  { name: "Crate's score", reads: "higher = Crate scored it higher", f: (_c, x) => x.score },
  { name: "tempo gap to seed (BPM)", reads: "higher = further from the seed's tempo", f: (c, x) => tempoGap(x.seed.bpm, c.bpm) },
  { name: "key fit to seed", reads: "higher = better key match", f: (c, x) => keyCompat(x.camelot(x.seed.pitch, x.seed.mode), x.camelot(c.pitch, c.mode)) },
  { name: "loudness vs seed (dB, signed)", reads: "higher = LOUDER than the seed", f: (c, x) => signedDiff(num(c.loudness), num(x.seed.loudness)) },
  { name: "loudness gap to seed (dB)", reads: "higher = further from the seed's loudness", f: (c, x) => absDiff(num(c.loudness), num(x.seed.loudness)) },
  { name: "energy vs seed (signed)", reads: "higher = more energetic than the seed", f: (c, x) => signedDiff(num(c.energy), num(x.seed.energy)) },
  { name: "energy gap to seed", reads: "higher = further from the seed's energy", f: (c, x) => absDiff(num(c.energy), num(x.seed.energy)) },
  { name: "valence gap to seed", reads: "higher = further from the seed's mood", f: (c, x) => absDiff(num(c.valence), num(x.seed.valence)) },
  { name: "danceability gap to seed", reads: "higher = further", f: (c, x) => absDiff(num(c.danceability), num(x.seed.danceability)) },
  { name: "instrumentalness gap to seed", reads: "higher = further", f: (c, x) => absDiff(num(c.instrumentalness), num(x.seed.instrumentalness)) },
  { name: "acousticness gap to seed", reads: "higher = further", f: (c, x) => absDiff(num(c.acousticness), num(x.seed.acousticness)) },
  { name: "same label as seed", reads: "higher = shares the seed's label", f: (c, x) => (c.label && x.seed.label ? (x.norm(c.label) === x.norm(x.seed.label) ? 1 : 0) : null) },
  { name: "shares a genre tag with seed", reads: "higher = shares one", f: (c, x) => {
      const s = new Set(x.seed.genres.map(x.norm).filter(Boolean));
      return s.size === 0 || c.genres.length === 0 ? null : c.genres.some((g) => s.has(x.norm(g))) ? 1 : 0;
    } },
  { name: "artist is related to seed's (Deezer)", reads: "higher = related", f: (c, x) => (x.related.size === 0 || c.deezerArtistId === null ? null : x.related.has(c.deezerArtistId) ? 1 : 0) },
  { name: "artist's fan count (log)", reads: "higher = bigger artist", f: (c) => (num(c.artistFans) === null ? null : Math.log10(1 + (c.artistFans as number))) },
  { name: "track length (seconds)", reads: "higher = longer track", f: (c) => num(c.durationSec) },
  { name: "release year", reads: "higher = newer release", f: (c) => (c.releaseDate ? num(Number(c.releaseDate.slice(0, 4))) : null) },
  { name: "arrived in library (time)", reads: "higher = added to Crate more recently", f: (c) => (c.analyzedAt ? Date.parse(c.analyzedAt) : null) },
  { name: "database id", reads: "higher = later row (tracks the arrival order)", f: (c) => c.id },
  { name: "control: arbitrary hash of the id", reads: "NOISE BY CONSTRUCTION - must not be a signal", f: (c) => (Math.imul(c.id, 2654435761) >>> 0) % 1000 },
];

async function main() {
  selfTest();   // before any real data is read

  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`);
    process.exit(1);
  }
  const raw = new DatabaseSync(DB_PATH, { readOnly: true });
  const tracks = (raw.prepare("SELECT COUNT(*) AS n FROM tracks").get() as { n: number }).n;
  if (tracks < MIN_TRACKS) {
    console.error(`Only ${tracks} tracks at ${DB_PATH} - that is not the live library. Stopping.`);
    process.exit(1);
  }
  const hasTable = raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='taste_verdicts'").get();
  if (!hasTable) {
    console.log("\nNo taste test answers stored at all yet (no taste_verdicts table).\n");
    return;
  }

  const db = await import("../engine/db");
  const taste = await import("../engine/taste");
  const { normalize } = await import("../engine/normalize");
  const { toCamelot } = await import("../engine/match");

  // --careful reads the second sitting (listened to properly) instead of the first. Same bar, same fields.
  const careful = process.argv.includes("--careful");
  const rounds = taste.allVerdicts().filter((v) => v.mode === (careful ? "retest" : "depth"));
  console.log(`\ndatabase: ${DB_PATH}   ${tracks} tracks   ${rounds.length} ${careful ? "second-sitting (careful)" : "first-sitting"} answers stored`);
  console.log(`BAR (fixed before looking): a field is a signal only if, in at least ${MIN_INFORMATIVE} rounds where it differs, the picked track is on the same`);
  console.log(`side (always higher or always lower) with a 99% Wilson lower bound above 50%. Both directions are checked.\n`);
  console.log("Self-test passed (planted always-lower pick = 100% signal; alternating picks = no signal; ties skipped; interval arithmetic).");

  const people = new Map<string, typeof rounds>();
  for (const v of rounds) people.set(`${v.who}\u0000${v.deviceId}`, [...(people.get(`${v.who}\u0000${v.deviceId}`) ?? []), v]);

  for (const [key, all] of people) {
    const [who] = key.split("\u0000");
    const picked = all.filter((v) => !v.pickedNone && v.pickedTrackId !== null);
    const thin = all.filter((v) => v.candidates.reduce((s, c) => s + c.playedMs, 0) < MIN_LISTEN_MS).length;
    console.log(`\n${"=".repeat(104)}\n${who}: ${all.length} answers, ${picked.length} with a pick, ${all.length - picked.length} "none of them"` +
      `   (old "too thin" rule would have dropped ${thin} - NOT applied here, see header)`);
    if (picked.length < MIN_ROUNDS_PER_PERSON) {
      console.log(`  Only ${picked.length} picks - too few to read anything from. Skipped.`);
      continue;
    }

    // Build each round's candidates once.
    const built = picked.map((v) => {
      const seed = db.findByDbId(v.seedTrackId);
      const related = seed && seed.deezerArtistId !== null ? db.relatedArtistIds(seed.deezerArtistId) : new Set<number>();
      const cands = v.candidates.map((c) => ({ c, t: db.findByDbId(c.trackId) }));
      return { v, seed, related, cands };
    }).filter((r) => r.seed && r.cands.every((x) => x.t));

    const rows: { name: string; reads: string; n: number; up: number; down: number; r: ReturnType<typeof verdict> }[] = [];
    for (const fld of FIELDS) {
      const obs: Obs[] = built.map(({ v, seed, related, cands }) => {
        const ctx = (c: (typeof cands)[number]): Ctx => ({ seed: seed!, rank: c.c.rank, score: c.c.score, related, norm: normalize, camelot: toCamelot });
        const value = (c: (typeof cands)[number]) => fld.f(c.t!, ctx(c));
        const pick = cands.find((x) => x.c.trackId === v.pickedTrackId);
        return { picked: pick ? value(pick) : null, others: cands.filter((x) => x !== pick).map(value) };
      });
      const t = tally(obs);
      rows.push({ name: fld.name, reads: fld.reads, n: t.n, up: t.up, down: t.down, r: verdict(t) });
    }
    rows.sort((a, b) => b.r.share - a.r.share || b.n - a.n);

    console.log(`\n  ${"field".padEnd(38)} ${"rounds".padStart(6)} ${"higher".padStart(6)} ${"lower".padStart(5)}  ${"leans".padEnd(6)} ${"share".padStart(5)} ${"99% low".padStart(7)}  verdict`);
    for (const x of rows) {
      const isControl = x.name.startsWith("control");
      const tag = x.r.signal ? (isControl ? "SIGNAL  <-- CONTROL PASSED: METHOD BROKEN" : "SIGNAL") : x.n < MIN_INFORMATIVE ? `too few (${x.n})` : "-";
      console.log(`  ${x.name.padEnd(38)} ${String(x.n).padStart(6)} ${String(x.up).padStart(6)} ${String(x.down).padStart(5)}  ${x.r.side.padEnd(6)} ${(Math.round(x.r.share * 100) + "%").padStart(5)} ${x.r.low.toFixed(2).padStart(7)}  ${tag}`);
    }
    const hits = rows.filter((x) => x.r.signal && !x.name.startsWith("control"));
    console.log(hits.length === 0
      ? `\n  ${who}: NO stored field clears the bar on ${built.length} rounds. Nothing Crate already knows predicts this ear at this sample size.`
      : `\n  ${who}: ${hits.length} field(s) clear the bar: ${hits.map((x) => `${x.name} (${x.r.side}, ${Math.round(x.r.share * 100)}%, n=${x.n})`).join("; ")}.`);
    console.log(`  Sample: ${built.length} rounds. Small; a field that misses the bar here is not proven useless, and one that clears it is a LEAD to test on new rounds, not a finding.`);
    const stats = FIELDS.length;
    console.log(`  ${stats} fields were tested at once; that is why the bar uses 99%, not 95%.`);
    console.log("  Reading the columns: 'higher' = rounds where the picked track had a higher value than the average of the two it beat.");
  }
  console.log("\nEach person is reported alone on purpose; averaging different people's taste builds a matching engine for nobody.\n");
}

main();
