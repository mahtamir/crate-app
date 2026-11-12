// Fills in label facts (where, since when, style) from MusicBrainz for the biggest labels in the library.
//
//   npm run labelinfo -- --probe              asks about 6 labels whose answers are known, writes NOTHING, tells you if the pipeline is sane
//   npm run labelinfo -- --limit 300          asks about the 300 biggest labels not asked yet (default 300), saves the answers
//   npm run labelinfo -- --limit 300 --min-tracks 3   only labels with at least 3 playable tracks (default 3)
//   npm run labelinfo -- --retry-none         ask again only about labels earlier answered 'none' (use after a matching rule was fixed)
//   npm run labelinfo -- --refresh            ask again about labels already answered (default: skip them; 'error' ones are always retried)
//
// It calls an OUTSIDE service (musicbrainz.org), at most one request a second, with a generic app name and no personal details.
// Stop it any time with Ctrl-C: everything answered so far is saved, and the next run carries on where this one stopped.
// It only ever writes the label_info table. Nothing else in the database changes.
import fs from "fs";
import path from "path";
import { normalize } from "../engine/normalize";
import { runLookups, decide, queryNames, searchUrl, userAgent, type Fetched, type MbLabel } from "../engine/labelinfo";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const num = (n: string, d: number) => { const i = args.indexOf(n); const v = i >= 0 ? Number(args[i + 1]) : NaN; return Number.isFinite(v) && v >= 0 ? v : d; };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function fetchJson(url: string, ua: string): Promise<Fetched> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20_000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": ua, Accept: "application/json" }, signal: ctl.signal });
    let json: any = null; try { json = await r.json(); } catch { /* not JSON */ }
    return { status: r.status, json };
  } finally { clearTimeout(t); }
}

/** Labels whose answer is known in advance. Each is a control: if one comes back different, the lookup is not to be trusted. */
const CONTROLS: { label: string; firstYear: number | null; expect: ("found" | "none" | "ambiguous")[]; place?: RegExp; since?: number; why: string }[] = [
  { label: "Warp Records", firstYear: 1990, expect: ["found"], place: /United Kingdom|Sheffield/, since: 1989, why: "real label, listed in MusicBrainz as just 'Warp' (tests the 'Records' trimming)" },
  { label: "!K7 Records", firstYear: 1998, expect: ["found"], place: /Germany|Berlin/, why: "a Berlin label: must NOT be taken for the unrelated Italian 'K7 Records' (answer must say Germany/Berlin)" },
  { label: "Columbia", firstYear: 1990, expect: ["ambiguous"], why: "several real labels share the name: must show nothing" },
  { label: "Zzqxv Nonexistent Label 91827", firstYear: null, expect: ["none"], why: "does not exist: must come back empty" },
  { label: "WSNWG", firstYear: 2019, expect: ["found"], place: /Berlin/, since: 2018, why: "small underground label, Berlin 2018" },
  { label: "Hospital Records", firstYear: 1999, expect: ["found", "ambiguous"], place: /London/, why: "big drum and bass label from London; a second 'Hospital Records' in New York exists, so 'ambiguous' (show nothing) is also correct - but never a New York answer" },
];

async function probe(): Promise<number> {
  const ua = userAgent();
  console.log(`PROBE: asking MusicBrainz about ${CONTROLS.length} labels with known answers. Nothing is saved. User-Agent: "${ua}"\n`);
  let bad = 0;
  for (const c of CONTROLS) {
    const results: MbLabel[] = [];
    let failed: string | null = null;
    for (const q of queryNames(c.label)) {
      let got: Fetched | null = null;
      for (const wait of [0, 5000, 15000]) {
        if (wait) await sleep(wait);
        await sleep(1100);
        try { got = await fetchJson(searchUrl(q), ua); } catch { got = null; }
        if (got && got.status === 200) break;
      }
      if (!got || got.status !== 200 || !Array.isArray(got.json?.labels)) { failed = `no usable answer (status ${got?.status ?? "none"})`; break; }
      results.push(...(got.json.labels as MbLabel[]));
    }
    if (failed) { console.log(`  ?? ${c.label}: ${failed}`); bad++; continue; }
    const d = decide(c.label, results, { firstYear: c.firstYear });
    let good = (c.expect as string[]).includes(d.status);
    if (good && d.status === "found") {
      if (c.place && !(d.place && c.place.test(d.place))) good = false;
      if (c.since !== undefined && d.since !== c.since) good = false;
    }
    const got = d.status === "found" ? `${d.place ?? "-"} · since ${d.since ?? "?"} · ${d.tags.join(", ") || "no style tags"}` : `${d.status} (${d.note})`;
    console.log(`  ${good ? "OK  " : "FAIL"} ${c.label}: expected ${c.expect.join(" or ")}${c.place ? ` (${c.place.source}${c.since ? `, ${c.since}` : ""})` : ""}; got ${got}\n         ${c.why}`);
    if (!good) bad++;
  }
  console.log(bad === 0
    ? "\nAll controls behaved. The lookup is safe to run for real (without --probe)."
    : `\n${bad} control(s) did not behave. Do NOT run the real lookup yet - paste this output back.`);
  return bad === 0 ? 0 : 1;
}

async function main() {
  if (flag("--probe")) process.exit(await probe());

  const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  if (!fs.existsSync(DB_PATH)) { console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`); process.exit(1); }
  const MIN_LIBRARY = Number(process.env.CRATE_MIN_TRACKS || 10_000);
  const db = await import("../engine/db");
  const total = db.countTracks();
  if (total < MIN_LIBRARY) {
    console.error(`This database has only ${total} tracks (a real library has tens of thousands). It looks like a stale or test copy; label facts would be saved in the wrong place.\nPoint CRATE_DB_PATH at the live file, or set CRATE_MIN_TRACKS lower to override.`);
    process.exit(1);
  }

  const limit = num("--limit", 300), minTracks = num("--min-tracks", 3);
  const known = db.labelInfoKnown();
  const refresh = flag("--refresh"), retryNone = flag("--retry-none");
  const all = db.labelsForLookup(minTracks);
  const todo = all.filter((l) => { const k = known.get(normalize(l.label)); return refresh || !k || k.status === "error" || (retryNone && k.status === "none"); }).slice(0, limit);
  const requestsEach = 1.8;
  console.log(`Library: ${total} tracks. Labels with >= ${minTracks} playable tracks: ${all.length}. Already answered: ${all.length - all.filter((l) => !known.has(normalize(l.label))).length}.`);
  console.log(`This run: ${todo.length} labels, about ${Math.ceil((todo.length * requestsEach * 1.1) / 60)} minutes at one request a second. Ctrl-C stops it safely.\n`);
  if (todo.length === 0) { console.log("Nothing to do."); return; }

  let stop = false;
  process.on("SIGINT", () => { if (stop) process.exit(130); stop = true; console.log("\nStopping after the current label (Ctrl-C again to quit at once)..."); });
  const S = await runLookups({ labels: todo, fetchJson, sleep, shouldStop: () => stop, log: (s) => console.log(s) });
  console.log(`\nDone. Asked ${S.asked}: found ${S.found}, nothing/unsure ${S.none + S.ambiguous + S.conflict} (none ${S.none}, ambiguous ${S.ambiguous}, conflict ${S.conflict}), failed ${S.error}. Requests: ${S.requests}.`);
  if (S.stoppedEarly) console.log(`Stopped early: ${S.stoppedEarly}`);
  console.log("Run it again to carry on; labels already answered are skipped.");
}
main().catch((e) => { console.error(e); process.exit(1); });
