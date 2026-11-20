// Matches the labels in Crate's library to what Discogs says their styles are, and (with --write) saves the answers in the label_style table.
//
//   npm run labelstyle -- ~/pv2/labels_agg.jsonl                dry run: changes NOTHING, prints what a real run would save
//   npm run labelstyle -- ~/pv2/labels_agg.jsonl --write        save (run on a COPY of the database first: CRATE_DB_PATH=/root/crate-copy.sqlite)
//   options:  --min-tracks N   only labels with at least N playable tracks (default 3)     --source TEXT   a note saved with each row
//             --show N         how many example labels to print in each list (default 15)
//             --countries FILE the country file (label_countries.jsonl.gz): each found label also gets its home country, when Discogs' release countries make it clear
//
// The aggregate file is made off the server from Discogs' monthly data dump (CC0), see engine/labelstyle.ts. No outside service is called.
// It only ever writes the label_style table. Nothing in the app reads that table yet, so a write changes nothing anyone sees.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { matchFile, loadCountries, pickCountry, type StyleDecision } from "../engine/labelstyle";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a) => !a.startsWith("--") && a !== opt("--min-tracks") && a !== opt("--source") && a !== opt("--show") && a !== opt("--countries"));

async function main() {
  if (!file || !fs.existsSync(file)) { console.error("Usage: npm run labelstyle -- <labels_agg.jsonl> [--write] [--min-tracks N] [--source TEXT]\nFile not found. Nothing was changed."); process.exit(1); }
  const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
  if (!fs.existsSync(DB_PATH)) { console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`); process.exit(1); }
  const MIN_LIBRARY = Number(process.env.CRATE_MIN_TRACKS || 10_000);
  const db = await import("../engine/db");
  const total = db.countTracks();
  if (total < MIN_LIBRARY) { console.error(`This database has only ${total} tracks (a real library has tens of thousands). It looks like a stale or test copy. Nothing was changed.`); process.exit(1); }

  const write = flag("--write");
  const minTracks = Number(opt("--min-tracks") ?? 3) || 3;
  const source = opt("--source") ?? `discogs-dump ${path.basename(file)}`;
  const ours = db.labelsForStyleMatch(minTracks);
  console.log(`\nLABEL STYLES  (${write ? "WRITING" : "dry run - nothing is changed"})   database: ${DB_PATH}`);
  console.log(`  labels in Crate with ${minTracks}+ playable tracks: ${ours.length}`);
  const t0 = Date.now();
  const { decisions, summary } = await matchFile(file, ours);
  console.log(`  Discogs labels read: ${summary.lines} (${summary.badLines} unreadable lines skipped), ${summary.kept} had a name matching one of ours   [${((Date.now() - t0) / 1000).toFixed(0)}s]`);

  // Optional: the country of each found label, from the country file (matched by the Discogs label id the decision already holds).
  const countryOf = new Map<string, string | null>();
  const countriesFile = opt("--countries");
  if (countriesFile) {
    if (!fs.existsSync(countriesFile)) { console.error(`Country file not found: ${countriesFile}. Nothing was changed.`); process.exit(1); }
    const wanted = new Set<number>();
    for (const d of decisions.values()) if (d.status === "found") wanted.add(d.discogsId);
    const counts = await loadCountries(countriesFile, wanted);
    for (const [label, d] of decisions) if (d.status === "found") countryOf.set(label, pickCountry(counts.get(d.discogsId)));
    const withC = [...countryOf.values()].filter((c) => c !== null).length;
    console.log(`  countries: ${counts.size} of ${wanted.size} found labels are in the country file; ${withC} get a clear country (${[...new Set([...countryOf.values()].filter((c): c is string => c !== null))].length} different)`);
    const tally = new Map<string, number>(); for (const c of countryOf.values()) if (c) tally.set(c, (tally.get(c) ?? 0) + 1);
    console.log(`  commonest countries: ${[...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([c, n]) => `${c} ${n}`).join(" | ")}`);
  }

  const by = new Map<string, number>();
  const firstStyle = new Map<string, number>();
  for (const d of decisions.values()) {
    by.set(d.status, (by.get(d.status) ?? 0) + 1);
    if (d.status === "found" && d.styles[0]) firstStyle.set(d.styles[0][0], (firstStyle.get(d.styles[0][0]) ?? 0) + 1);
  }
  const found = by.get("found") ?? 0;
  const conf = (c: string) => [...decisions.values()].filter((d) => d.status === "found" && d.confidence === c).length;
  console.log(`  found: ${found} (${((100 * found) / Math.max(1, ours.length)).toFixed(0)}%)   no match: ${by.get("none") ?? 0}   ambiguous: ${by.get("ambiguous") ?? 0}`);
  console.log(`  of the found: STRONG ${conf("strong")} (2+ shared artists, or one artist on 3+ releases)   WEAK ${conf("weak")} (one artist on only 1-2 releases - saved but flagged)`);
  console.log(`  of the found labels, how many have at least one style that passes the floor: ${[...decisions.values()].filter((d) => d.status === "found" && d.styles.length > 0).length}`);
  console.log(`  commonest first style across found labels: ${[...firstStyle.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([s, c]) => `${s} ${c}`).join(" | ")}`);

  const show = (d: StyleDecision) => d.status === "found"
    ? `${d.styles.map(([s, c]) => `${s} ${c}`).join(", ") || "(no style passes the floor)"}  [${d.releases} releases; ${d.confidence.toUpperCase()}, matched on ${d.overlap} shared artist(s): ${d.shared.map(([a, c]) => `${a} x${c}`).join(", ")}]`
    : `${d.status}: ${d.note}`;
  const N = Number(opt("--show") ?? 15) || 15;
  const band = (t: number) => (t < 10 ? "3-9 tracks" : t < 50 ? "10-49 tracks" : "50+ tracks");
  console.log("\n  By label size (how many labels, and what became of them):");
  for (const b of ["3-9 tracks", "10-49 tracks", "50+ tracks"]) {
    const inBand = ours.filter((o) => band(o.tracks) === b);
    const c = (st: string) => inBand.filter((o) => decisions.get(o.label)?.status === st).length;
    const cs = (k: string) => inBand.filter((o) => { const d = decisions.get(o.label); return d?.status === "found" && d.confidence === k; }).length;
    console.log(`    ${b.padEnd(13)} ${String(inBand.length).padStart(5)} labels:  found ${c("found")} (strong ${cs("strong")}, weak ${cs("weak")})   none ${c("none")}   ambiguous ${c("ambiguous")}`);
  }
  const biggest = ours.slice(0, 400);
  const pick = (list: typeof ours, st: string, n: number) => list.filter((o) => decisions.get(o.label)?.status === st).slice(0, n);
  // A fixed-seed shuffle, so the same sample comes back every run, and it is drawn from labels of EVERY size, not just the famous ones.
  let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const shuffled = [...ours].map((o) => ({ o, r: rnd() })).sort((a, b) => a.r - b.r).map((x) => x.o);
  console.log(`\n  RANDOM SAMPLE of labels answered 'found' (any size) - the main check: do these styles fit the label? (${N} shown)`);
  for (const o of pick(shuffled, "found", N)) console.log(`    ${o.label} (${o.tracks} tracks): ${show(decisions.get(o.label)!)}`);
  console.log(`\n  WEAK matches (one shared artist on only 1-2 releases, thinnest first) - a RANDOM ${N} of them, so you see the typical case, not just the thinnest. Is the shared artist really on this label?`);
  const weakest = ours.filter((o) => { const d = decisions.get(o.label); return d?.status === "found" && d.confidence === "weak"; })
    .sort((a, b) => ((decisions.get(a.label) as any).sharedReleases - (decisions.get(b.label) as any).sharedReleases) || b.tracks - a.tracks);
  console.log(`    (${weakest.length} labels are weak matches)`);
  const weakSample = [...weakest].map((o) => ({ o, r: rnd() })).sort((a, b) => a.r - b.r).slice(0, N).map((x) => x.o);
  for (const o of weakSample) console.log(`    ${o.label} (${o.tracks} tracks, ${o.artists.length} artists in Crate: ${o.artists.slice(0, 3).join(", ")}): ${show(decisions.get(o.label)!)}`);
  console.log(`\n  Biggest labels, found (${Math.min(N, 12)} shown):`);
  for (const o of pick(biggest, "found", Math.min(N, 12))) console.log(`    ${o.label} (${o.tracks} tracks): ${show(decisions.get(o.label)!)}`);
  console.log("  Biggest labels NOT matched (a 'none' here is only a missed label; the notes say why):");
  for (const o of [...pick(biggest, "none", Math.ceil(N / 2)), ...pick(biggest, "ambiguous", Math.ceil(N / 3))]) console.log(`    ${o.label} (${o.tracks} tracks): ${show(decisions.get(o.label)!)}`);

  console.log("\n  NOT matched although Crate holds a big roster there (6+ artists): why? Crate's artists vs the nearest Discogs labels' commonest artists");
  const bigNone = ours.filter((o) => { const d = decisions.get(o.label); return d?.status === "none" && d.closest && o.artists.length >= 6; }).slice(0, Math.ceil(N / 2));
  for (const o of bigNone) {
    const d = decisions.get(o.label) as { closest?: { id: number; name: string; releases: number; topArtists: string[] }[] };
    console.log(`    ${o.label} (${o.tracks} tracks, ${o.artists.length} artists; e.g. ${o.artists.slice(0, 4).join(", ")})`);
    for (const c of d.closest ?? []) console.log(`        Discogs id ${c.id} '${c.name}' ${c.releases} releases: ${c.topArtists.join(", ")}`);
  }

  if (!write) { console.log("\nTo save these:  add --write  (to a COPY of the database first)."); return; }
  let n = 0;
  for (const o of ours) {
    const d = decisions.get(o.label)!;
    db.labelStylePut(d.status === "found"
      ? { label: o.label, status: "found", discogsId: d.discogsId, discogsName: d.discogsName, releases: d.releases, overlap: d.overlap, styles: d.styles, genres: d.genres, yearFrom: d.years[0], yearTo: d.years[1], note: d.note, confidence: d.confidence, country: countryOf.get(o.label) ?? null }
      : { label: o.label, status: d.status, discogsId: null, discogsName: null, releases: null, overlap: null, styles: [], genres: [], yearFrom: null, yearTo: null, note: d.note, confidence: null, country: null }, source);
    n++;
  }
  console.log(`\nWritten: ${n} rows. Now in label_style: ${db.labelStyleStats().map((s) => `${s.status} ${s.n}`).join(", ")}.`);
}
main().catch((e) => { console.error(e); process.exit(1); });
