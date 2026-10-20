// Which artists actually fill page one - and do they belong in Crate?
//
//   npm run artistreview                          the list to answer (about 60 artists, shuffled)
//   npm run artistreview -- --round 2             the 20 check artists again, reshuffled (do this later)
//   npm run artistreview -- --score "1y 2n 3u ..." "1y 2n ..."     compare the two rounds, print the lists
//
// HOW IT WORKS. It takes the searches testers really ran (everyone in turn, so one heavy searcher
// cannot fill the list), runs the real matching for each, and counts which artists land on page one
// most often. Those are the artists a tester meets first, so they are the ones worth judging. Each
// is shown with a playable Deezer link, fan count, label and any genre words we hold. Nothing is
// ranked by how often it appears on the screen you answer from - the order is shuffled - and the
// counts go to a separate facts file.
//
// THE QUESTION is one: "would I want this artist in my crate?"  y = yes, n = no, u = unsure.
// Taste, not genre knowledge. Scene words are added later by DJs who know them.
//
// THE CHECK, FIXED BEFORE ANYONE ANSWERS (2026-10-20): 20 of the artists are asked twice, in a
// different order, in a second sitting. Answers are trusted only if at least 80% of the repeated
// ones are identical (16 of 20) and at least 18 of the 20 were answered both times. Picks made
// from this list are otherwise noise, like the pick-one-of-three quiz was (42% repeat).
//
// Safety: read-only. It opens the database read-only to check it first and refuses a missing or
// small one, because importing engine/db.ts would otherwise create an empty file. Run it against
// a COPY of the database. The only things written are the facts file and nothing else.
// The same database gives the same lists every time (a fixed shuffle), so round 2 and the scoring
// recompute them instead of storing anything.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);

interface Args { round: number; score: [string, string] | null; seeds: number; top: number; check: number; facts: string }

function parseArgs(argv: string[]): Args {
  const a: Args = { round: 1, score: null, seeds: 60, top: 60, check: 20, facts: "/tmp/artistreview-facts.txt" };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--round") a.round = Number(argv[++i]) === 2 ? 2 : 1;
    else if (argv[i] === "--score") { a.score = [argv[++i] ?? "", argv[++i] ?? ""]; }
    else if (argv[i] === "--seeds") a.seeds = Number(argv[++i]) || a.seeds;
    else if (argv[i] === "--top") a.top = Number(argv[++i]) || a.top;
    else if (argv[i] === "--check") a.check = Number(argv[++i]) || a.check;
    else if (argv[i] === "--facts") a.facts = argv[++i] ?? a.facts;
  }
  a.check = Math.min(a.check, a.top);
  return a;
}

/** A fixed pseudo-random stream, so the same database always gives the same shuffle. */
function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(xs: T[], salt: string): T[] {
  const r = rng(salt), out = [...xs];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** "1y 2n 3u" or "1 y, 2 N" -> number -> letter. Anything else in the text is ignored. */
function parseAnswers(text: string): Map<number, "y" | "n" | "u"> {
  const out = new Map<number, "y" | "n" | "u">();
  for (const m of text.matchAll(/(\d+)\s*([ynuYNU])\b/g)) out.set(Number(m[1]), m[2].toLowerCase() as "y" | "n" | "u");
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the copy to read.`);
    process.exit(1);
  }
  const raw = new DatabaseSync(DB_PATH, { readOnly: true });
  const playable = (raw.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''").get() as { n: number }).n;
  if (playable < MIN_TRACKS) {
    console.error(`${DB_PATH} holds only ${playable} playable tracks (needs ${MIN_TRACKS}). Refusing: this is not the live library.`);
    process.exit(1);
  }
  let searchRows: { device: string; q: string; last: string }[];
  try {
    searchRows = raw.prepare(`
      SELECT device_id AS device, trim(detail) AS q, MAX(created_at) AS last
      FROM usage_events WHERE event_type = 'search' AND detail IS NOT NULL AND length(trim(detail)) > 0
      GROUP BY device_id, lower(trim(detail)) ORDER BY last DESC
    `).all() as { device: string; q: string; last: string }[];
  } catch {
    console.error("This database has no search log (usage_events), so there is nothing to build the list from. Stopping.");
    process.exit(1);
  }
  raw.close();

  const db = await import("../engine/db");
  const { findMatches } = await import("../engine/match");
  const { normalize } = await import("../engine/normalize");
  type Track = NonNullable<ReturnType<typeof db.findByDbId>>;

  // ---- 1. seeds: what testers really searched, everyone in turn ----
  const byDevice = new Map<string, string[]>();
  for (const r of searchRows) byDevice.set(r.device, [...(byDevice.get(r.device) ?? []), r.q]);
  const devices = [...byDevice.keys()].sort();
  const cursor = new Map<string, number>(devices.map((d) => [d, 0]));
  const seedIds = new Set<number>();
  const seeds: Track[] = [];
  let progressed = true;
  while (seeds.length < args.seeds && progressed) {
    progressed = false;
    for (const d of devices) {
      if (seeds.length >= args.seeds) break;
      const list = byDevice.get(d)!;
      while (cursor.get(d)! < list.length) {
        const q = list[cursor.get(d)!];
        cursor.set(d, cursor.get(d)! + 1);
        const s = db.findByQuery(q);
        if (!s || !s.previewUrl || seedIds.has(s.id)) continue;
        seedIds.add(s.id); seeds.push(s); progressed = true;
        break;
      }
    }
  }
  if (seeds.length < 5) {
    console.error(`Only ${seeds.length} past searches still resolve to a stored track - too few to build a list. Stopping.`);
    process.exit(1);
  }

  // ---- 2. who fills page one ----
  interface Who { credit: string; slots: number; seeds: Set<number>; tracks: Map<number, { t: Track; n: number }> }
  const who = new Map<string, Who>();
  let totalSlots = 0, labelCounts = 0, pagesWithLabels = 0;
  for (const seed of seeds) {
    const page = findMatches(seed, "match", "balanced", 16);
    const labels = new Set<string>();
    for (const m of page) {
      totalSlots++;
      const key = normalize(m.track.artist);
      let w = who.get(key);
      if (!w) who.set(key, (w = { credit: m.track.artist, slots: 0, seeds: new Set(), tracks: new Map() }));
      w.slots++; w.seeds.add(seed.id);
      const e = w.tracks.get(m.track.id) ?? { t: m.track, n: 0 };
      e.n++; w.tracks.set(m.track.id, e);
      if (m.track.label) labels.add(normalize(m.track.label));
    }
    if (page.length) { labelCounts += labels.size; pagesWithLabels++; }
  }
  const ranked = [...who.values()].sort((a, b) => b.slots - a.slots || a.credit.localeCompare(b.credit)).slice(0, args.top);
  const checkNames = new Set(shuffled(ranked.map((w) => normalize(w.credit)), "check").slice(0, args.check));

  const round1 = shuffled(ranked, "round1");
  const round2 = shuffled(ranked.filter((w) => checkNames.has(normalize(w.credit))), "round2");

  const tagMap = db.artistTagMap();
  const describe = (w: Who, n: number) => {
    const rep = [...w.tracks.values()].sort((a, b) => b.n - a.n || a.t.id - b.t.id)[0].t;
    const tagLine = db.creditedNames(w.credit).map((c) => tagMap.get(normalize(c))).find(Boolean);
    const tags = tagLine ? tagLine.split("|").slice(0, 3).join(", ") : "none held";
    const fans = rep.artistFans == null ? "fans ?" : `${rep.artistFans.toLocaleString("en-US")} fans`;
    const link = rep.deezerId ? `https://www.deezer.com/track/${rep.deezerId}` : "no link";
    const genre = rep.genres.length ? rep.genres.slice(0, 2).join("/") : "no genre";
    return `${String(n).padStart(2)}. ${w.credit.slice(0, 34)} | ${fans} | ${(rep.label ?? "no label").slice(0, 22)} | ${genre} | tags: ${tags} | ${Math.round(rep.bpm)} BPM | ${link}`;
  };

  // ---- scoring mode ----
  if (args.score) {
    const a1 = parseAnswers(args.score[0]), a2 = parseAnswers(args.score[1]);
    let compared = 0, same = 0;
    const disagree: string[] = [];
    round2.forEach((w, i) => {
      const n2 = i + 1;
      const n1 = round1.findIndex((x) => normalize(x.credit) === normalize(w.credit)) + 1;
      const x = a1.get(n1), y = a2.get(n2);
      if (!x || !y) return;
      compared++;
      if (x === y) same++; else disagree.push(`${w.credit}: first ${x}, second ${y}`);
    });
    const need = Math.ceil(0.8 * args.check), needCompared = Math.ceil(0.9 * args.check);
    const trusted = compared >= needCompared && same >= need;
    console.log(`\nSTEADINESS: of ${args.check} artists asked twice, ${compared} were answered both times and ${same} of those got the same letter (${compared ? Math.round((100 * same) / compared) : 0}%).`);
    console.log(`Bar, fixed before answering: at least ${need} identical AND at least ${needCompared} answered both times.`);
    console.log(trusted ? "STEADY - these answers can be used." : "NOT STEADY (or not enough answered) - do not use these answers for anything.");
    for (const d of disagree) console.log(`   changed: ${d}`);
    const group = (letter: string) => round1.filter((w, i) => a1.get(i + 1) === letter).map((w) => w.credit);
    const unanswered = round1.filter((w, i) => !a1.get(i + 1)).map((w) => w.credit);
    console.log(`\nFROM THE FIRST ROUND (${round1.length} artists):`);
    console.log(`  YES (${group("y").length}): ${group("y").join("; ") || "-"}`);
    console.log(`  NO (${group("n").length}): ${group("n").join("; ") || "-"}`);
    console.log(`  UNSURE (${group("u").length}): ${group("u").join("; ") || "-"}`);
    if (unanswered.length) console.log(`  NOT ANSWERED (${unanswered.length}): ${unanswered.join("; ")}`);
    console.log("");
    return;
  }

  // ---- showing a round ----
  const list = args.round === 1 ? round1 : round2;
  console.log(`\nARTIST REVIEW - round ${args.round}  (${list.length} artists, from ${seeds.length} real tester searches)`);
  console.log(process.env.CRATE_GENRE_GUARD
    ? "Genre guard: ON (as on the live app)."
    : "Genre guard: OFF  <-- the live app runs it ON. The list is not what testers see. Run again with DOTENV_CONFIG_PATH=/root/Crate/.env in front.");
  console.log(`\nFor each artist: click the link, listen about 20 seconds, then ask yourself "would I want this artist in my crate?"`);
  console.log(`Answer y (yes), n (no) or u (unsure). Taste, not genre. Write them as:  1y 2n 3u 4y ...\n`);
  list.forEach((w, i) => console.log(describe(w, i + 1)));
  console.log(args.round === 1
    ? `\nWhen you are done, keep your answers. In a few hours (or tomorrow) run:  npm run artistreview -- --round 2   and answer those ${round2.length} again.\n`
    : `\nWhen you are done, you will score both rounds together. Send the two answer strings to Claude, or run --score yourself.\n`);

  // ---- facts, kept off the answering screen ----
  const top10 = ranked.slice(0, 10).reduce((s, w) => s + w.slots, 0);
  const facts = [
    `ARTIST REVIEW FACTS  (not for the answering screen - counts could sway an answer)`,
    `seeds used: ${seeds.length} real tester searches, everyone in turn. page slots: ${totalSlots}. distinct artists on those pages: ${who.size}.`,
    `the 10 most frequent artists fill ${top10} of ${totalSlots} slots (${Math.round((100 * top10) / Math.max(1, totalSlots))}%).`,
    `average distinct labels per 16-track page: ${pagesWithLabels ? (labelCounts / pagesWithLabels).toFixed(1) : "-"}.`,
    `\nthe ${ranked.length} reviewed artists, most frequent first (slots = times on a page one, seeds = how many different searches):`,
    ...ranked.map((w, i) => `  ${String(i + 1).padStart(2)}. ${w.credit.slice(0, 40).padEnd(40)} slots ${String(w.slots).padStart(3)}  seeds ${String(w.seeds.size).padStart(3)}${checkNames.has(normalize(w.credit)) ? "  [asked twice]" : ""}`),
    `\nseeds:`,
    ...seeds.map((s) => `  ${s.artist} - ${s.title}`),
  ];
  fs.writeFileSync(args.facts, facts.join("\n") + "\n");
}

main();
