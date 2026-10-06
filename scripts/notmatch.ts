// Every "not a match" a tester flagged, with what was actually different about it. Read-only.
//
//   npm run notmatch          the last 30 days
//   npm run notmatch -- 7     the last 7 days
//
// A flag says "this missed" and, since the reasons panel, why in the tester's words (Tempo, Vibe,
// Genre / scene, Other). This puts that next to what the engine measured for the same pair: how far
// apart the two tracks are on each dimension, against what the seed's own best matches look like.
// The question it answers is not "how many flags" but "is a flagged match different from a good
// one in a way I can name" - and whether the reason the tester gave is the thing that really differed.
//
// Scores are recomputed from the library as it is now, so rank and score can differ a little from
// what the tester saw on the day. No network, no writes.
import "dotenv/config";
import path from "path";
import { DatabaseSync } from "node:sqlite";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";
import { normalize } from "../engine/normalize";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const DAYS = Number(process.argv[2] || 30);
const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
const TOP = 16;

const raw = new DatabaseSync(DB_PATH);

interface Flag {
  device: string;
  name: string;
  q: string;
  artist: string;
  title: string;
  at: string;
  reason: string | null;
}

// Replays the log in order: a flag is live until an undo cancels it, and a reason belongs to the flag
// it follows. Keyed by person + search + track, so one person flagging the same pair twice is one flag.
const rows = raw
  .prepare(
    `SELECT u.device_id, COALESCE(d.name, '?') AS name, u.event_type, u.detail, u.created_at
     FROM usage_events u LEFT JOIN devices d ON d.device_id = u.device_id
     WHERE u.event_type IN ('dislike', 'undislike', 'dislike_reason') AND u.detail IS NOT NULL AND u.created_at >= ?
     ORDER BY u.id`
  )
  .all(since) as { device_id: string; name: string; event_type: string; detail: string; created_at: string }[];

const live = new Map<string, Flag>();
for (const r of rows) {
  let d: any;
  try { d = JSON.parse(r.detail); } catch { continue; }
  const key = `${r.device_id}|${normalize(String(d.q ?? ""))}|${normalize(String(d.artist ?? ""))}|${normalize(String(d.title ?? ""))}`;
  if (r.event_type === "dislike") {
    live.set(key, { device: r.device_id, name: r.name, q: String(d.q ?? ""), artist: String(d.artist ?? ""), title: String(d.title ?? ""), at: r.created_at, reason: null });
  } else if (r.event_type === "undislike") {
    live.delete(key);
  } else if (live.has(key)) {
    live.get(key)!.reason = String(d.reason ?? "") || null;
  }
}
const flags = [...live.values()].sort((a, b) => b.at.localeCompare(a.at));

const ago = (iso: string) => {
  const h = (Date.now() - new Date(iso.includes("Z") ? iso : iso.replace(" ", "T") + "Z").getTime()) / 3600_000;
  return h < 1 ? "just now" : h < 24 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`;
};
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const nice = (n: string) => n.replace(/_/g, " ");

console.log(`\nNot-a-match flags, last ${DAYS} days  ·  ${flags.length} live (undone ones left out)  ·  ${new Set(flags.map((f) => f.device)).size} people\n`);
if (flags.length === 0) {
  console.log("  Nothing flagged yet.\n");
  process.exit(0);
}

const byReason = new Map<string, number>();
for (const f of flags) byReason.set(f.reason ?? "no reason given", (byReason.get(f.reason ?? "no reason given") ?? 0) + 1);
console.log("WHAT THEY SAID WAS OFF");
for (const [reason, n] of [...byReason].sort((a, b) => b[1] - a[1])) console.log(`  ${reason.padEnd(18)} ${String(n).padStart(3)}`);

// What the engine measured, per flag
interface Measured { scene?: string; seedScene?: string; flag: Flag; rank: number | null; score: number | null; shortfall: { name: string; flagged: number; typical: number }[]; seedLabel: string; bpmGap: number | null }
const measured: Measured[] = [];
const topCache = new Map<string, { list: ReturnType<typeof findMatches>; seedLabel: string; scene: string } | null>();
const sceneOf = (t: { label?: string | null; genres?: string[] }) => `${t.label || "no label"}${t.genres && t.genres.length ? " · " + t.genres.slice(0, 3).join(", ") : " · no genre"}`;

for (const f of flags) {
  if (!topCache.has(f.q)) {
    const seed = db.findByQuery(f.q);
    if (!seed) topCache.set(f.q, null);
    else {
      const bpm = seed.bpm ? `${Math.round(seed.bpm)} BPM` : "BPM unknown";
      topCache.set(f.q, { list: findMatches(seed, "score", "balanced", 400), seedLabel: `${seed.artist} - ${seed.title} (${bpm})`, scene: sceneOf(seed) });
    }
  }
  const entry = topCache.get(f.q);
  if (!entry) { measured.push({ flag: f, rank: null, score: null, shortfall: [], seedLabel: "seed not in the library any more", bpmGap: null }); continue; }
  const idx = entry.list.findIndex((m) => normalize(m.track.title) === normalize(f.title) && normalize(m.track.artist).includes(normalize(f.artist.split(",")[0])));
  if (idx < 0) { measured.push({ flag: f, rank: null, score: null, shortfall: [], seedLabel: entry.seedLabel, bpmGap: null }); continue; }
  const m = entry.list[idx];
  const typical = (name: string) => avg(entry.list.slice(0, TOP).map((x) => x.parts?.find((p) => p.name === name)?.similarity).filter((v): v is number => typeof v === "number"));
  const shortfall = (m.parts ?? []).map((p) => ({ name: p.name, flagged: p.similarity, typical: typical(p.name) })).sort((a, b) => (b.typical - b.flagged) - (a.typical - a.flagged));
  measured.push({ scene: sceneOf(m.track), seedScene: entry.scene, flag: f, rank: idx + 1, score: m.score, shortfall, seedLabel: entry.seedLabel, bpmGap: m.bpmDelta });
}

console.log(`\nONE BY ONE  (newest first, up to 25)\n`);
for (const x of measured.slice(0, 25)) {
  const f = x.flag;
  console.log(`  ${f.name} · ${ago(f.at)} · ${f.reason ?? "no reason given"}`);
  console.log(`    searched   ${x.seedLabel}`);
  console.log(`    flagged    ${f.artist} - ${f.title}${x.rank ? `   (now #${x.rank}, score ${x.score!.toFixed(1)}${x.bpmGap !== null ? `, ${Math.abs(x.bpmGap).toFixed(0)} BPM apart` : ""})` : "   (not in this search's list any more)"}`);
  if (x.scene) console.log(`    scene      seed: ${x.seedScene}   |   flagged: ${x.scene}`);
  if (x.shortfall.length) {
    const worst = x.shortfall.slice(0, 2).filter((s) => s.typical - s.flagged > 0.1);
    console.log(`    measured   ${worst.length
      ? "furthest from the seed's best matches on " + worst.map((s) => `${nice(s.name)} (${s.flagged.toFixed(2)} vs ${s.typical.toFixed(2)})`).join(" and ")
      : "close to the seed's best matches on every measure - the numbers do not explain this flag"}`);
  }
  console.log("");
}

// Across all flags: which measure keeps being the weak one, and does it match what people said?
const ok = measured.filter((x) => x.shortfall.length);
if (ok.length >= 3) {
  console.log("ACROSS ALL OF THEM  (how much worse a flagged match is than the seed's best matches, per measure)");
  const names = [...new Set(ok.flatMap((x) => x.shortfall.map((s) => s.name)))];
  const rowsOut = names
    .map((n) => ({ n, gap: avg(ok.map((x) => { const s = x.shortfall.find((y) => y.name === n); return s ? s.typical - s.flagged : 0; })) }))
    .sort((a, b) => b.gap - a.gap);
  for (const r of rowsOut) console.log(`  ${nice(r.n).padEnd(18)} ${r.gap >= 0 ? "worse by " : "better by "}${Math.abs(r.gap).toFixed(2)}`);
  console.log(`\n  ${ok.length} flags measured. Under about 20, treat this as a hint to listen to, not a result to act on.\n`);
} else {
  console.log(`Only ${ok.length} flag(s) could be measured so far - too few to compare. Read them one by one above and listen to them.\n`);
}
