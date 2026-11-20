// Known-answer test for the Label Hunting list (engine/labelBrowse.ts, the country rule in engine/labelstyle.ts, db.labelBrowseInputs, src/lib/labelBrowse.ts).
// No network. The country numbers are the real ones measured on the Discogs file for labels whose home country is known.
//   npx tsx scripts/labelbrowsetest.ts
import fs from "fs";
import os from "os";
import path from "path";
import zlib from "zlib";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-labelbrowse-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const lb = await import("../engine/labelBrowse");
  const ls = await import("../engine/labelstyle");
  const db = await import("../engine/db");
  const cl = await import("../src/lib/labelBrowse");

  // ---------- the country rule (real numbers from the Discogs file) ----------
  const C = (withCountry: number, countries: [string, number][]) => ({ id: 1, n: withCountry, withCountry, countries });
  check("country: UK 94% of 1428 (Hospital) -> United Kingdom", ls.pickCountry(C(1428, [["UK", 1342], ["Japan", 14]])) === "United Kingdom");
  check("country: Germany 92% (Kompakt) -> Germany", ls.pickCountry(C(1970, [["Germany", 1812], ["Japan", 39]])) === "Germany");
  check("country: Mute, UK only 27% but twice the runner-up (US 13%) -> United Kingdom", ls.pickCountry(C(23168, [["UK", 6255], ["US", 3012], ["Europe", 3012]])) === "United Kingdom");
  check("country: US -> United States", ls.pickCountry(C(174, [["US", 155], ["UK", 5]])) === "United States");
  check("country: a plain plurality that is not 2x the runner-up is NOT shown (UK 40% vs US 35%)", ls.pickCountry(C(100, [["UK", 40], ["US", 35]])) === null);
  check("country: 'Europe' / 'Worldwide' / 'UK & Europe' are regions, not shown", ls.pickCountry(C(100, [["Europe", 90]])) === null && ls.pickCountry(C(100, [["Worldwide", 80]])) === null && ls.pickCountry(C(100, [["UK & Europe", 70]])) === null);
  check("country: fewer than 3 releases naming a country -> not shown", ls.pickCountry(C(2, [["UK", 2]])) === null && ls.pickCountry(null) === null && ls.pickCountry(C(10, [])) === null);
  const cfile = path.join(dir, "c.jsonl.gz");
  fs.writeFileSync(cfile, zlib.gzipSync([JSON.stringify({ id: 10, n: 5, withCountry: 5, countries: [["UK", 5]] }), "not json", JSON.stringify({ id: 11, n: 5, withCountry: 5, countries: [["US", 5]] }), JSON.stringify({ id: "bad" }), ""].join("\n")));
  const got = await ls.loadCountries(cfile, new Set([10]));
  check("country file (.gz): keeps only the asked-for ids, skips unreadable lines", got.size === 1 && got.get(10)?.countries[0][0] === "UK");

  // ---------- the list builder ----------
  const S = (styles: string[], confidence: "strong" | "weak" | null, country: string | null = null) => ({ styles: styles.map((s) => [s, 10] as [string, number]), confidence, country });
  const inputs = [
    { label: "Strong Label", tracks: 20, artists: 9, style: S(["Techno", "Ambient", "Dub Techno", "Experimental"], "strong", "Germany") },   // 4 styles: only 3 shown
    { label: "Weak Label", tracks: 12, artists: 5, style: S(["House"], "weak", "France") },
    { label: "Old Row", tracks: 6, artists: 3, style: S(["Trance"], null, "Italy") },                                                           // confidence unknown: treated like weak
    { label: "No Style", tracks: 30, artists: 12, style: null },
    { label: "Another Strong", tracks: 8, artists: 9, style: S(["Techno"], "strong", null) },
  ];
  const b = lb.buildBrowse(inputs, { includeWeak: false });
  const by = (n: string) => b.labels.find((l) => l.label === n)!;
  check("browse: a strong match shows at most 3 styles and its country", JSON.stringify(by("Strong Label").styles) === JSON.stringify(["Techno", "Ambient", "Dub Techno"]) && by("Strong Label").country === "Germany");
  check("browse: a WEAK match shows no styles and no country (a doubtful match gives a doubtful country too)", by("Weak Label").styles.length === 0 && by("Weak Label").country === null);
  check("browse: confidence unknown is treated as weak (hidden)", by("Old Row").styles.length === 0 && by("Old Row").country === null);
  check("browse: a label with nothing known is still listed, without tags", by("No Style").styles.length === 0 && b.total === 5);
  check("browse: sorted by artists, then tracks, then name", JSON.stringify(b.labels.map((l) => l.label)) === JSON.stringify(["No Style", "Strong Label", "Another Strong", "Weak Label", "Old Row"]), JSON.stringify(b.labels.map((l) => l.label)));
  check("browse: 'styled' counts labels with a style shown", b.styled === 2);
  const bw = lb.buildBrowse(inputs, { includeWeak: true });
  check("browse: CRATE_LABEL_STYLE_WEAK shows weak styles too (not the unknown-confidence one)", bw.labels.find((l) => l.label === "Weak Label")!.styles[0] === "House" && bw.labels.find((l) => l.label === "Old Row")!.styles.length === 0 && bw.styled === 3);
  const many = Array.from({ length: 12 }, (_, i) => ({ label: `L${i}`, tracks: 3, artists: 3, style: S(i < 7 ? ["Techno"] : i < 11 ? ["Rare"] : ["Rare", "Techno"], "strong") }));
  const mc = lb.buildBrowse(many, { includeWeak: false });
  check("chips: counted once per label; a style on fewer than 5 labels gets no chip; commonest first", JSON.stringify(mc.styleChips) === JSON.stringify([{ style: "Techno", n: 8 }, { style: "Rare", n: 5 }]), JSON.stringify(mc.styleChips));
  const lots = Array.from({ length: 60 }, (_, i) => ({ label: `X${i}`, tracks: 3, artists: 3, style: S([`Style${String(i % 40).padStart(2, "0")}`, `Style${String((i + 1) % 40).padStart(2, "0")}`], "strong") }));
  check("chips: at most 30", lb.buildBrowse(lots, { includeWeak: false }).styleChips.length <= lb.MAX_CHIPS);

  // the one rule the list and the label page share
  const sd = (st: Parameters<typeof lb.styleForDisplay>[0], w = false) => lb.styleForDisplay(st, w);
  check("styleForDisplay: strong -> styles (max 3, no repeats) and country", JSON.stringify(sd(S(["A", "B", "A", "C", "D"], "strong", "Italy"))) === JSON.stringify({ styles: ["A", "B", "C"], country: "Italy" }));
  check("styleForDisplay: weak / unknown confidence / no row -> nothing; weak shown only with the switch", sd(S(["A"], "weak", "Italy")).styles.length === 0 && sd(S(["A"], null, "Italy")).styles.length === 0 && sd(null).country === null && sd(S(["A"], "weak", "Italy"), true).country === "Italy" && sd(S(["A"], null, "Italy"), true).styles.length === 0);
  check("styleForDisplay agrees with the list for every row (one rule, two screens)", inputs.every((i) => { const a = sd(i.style); const l = b.labels.find((x) => x.label === i.label)!; return JSON.stringify(a.styles) === JSON.stringify(l.styles) && a.country === l.country; }));

  // cache
  lb.clearBrowseCache(); let reads = 0; let t = 1_000;
  const read = () => { reads++; return inputs; };
  const p1 = lb.getBrowsePayload(read, { includeWeak: false }, () => t);
  const p2 = lb.getBrowsePayload(read, { includeWeak: false }, () => t + 60_000);
  check("cache: asked twice within the time limit -> read once, same answer", reads === 1 && p1 === p2);
  lb.getBrowsePayload(read, { includeWeak: false }, () => t + lb.BROWSE_TTL_MS + 1);
  check("cache: after the time limit it is read again", reads === 2);
  lb.getBrowsePayload(read, { includeWeak: true }, () => t + lb.BROWSE_TTL_MS + 2);
  check("cache: a different weak-switch is never answered from the other one's copy", reads === 3);

  // ---------- the database glue ----------
  const F = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  let n = 0;
  const add = (artist: string, label: string | null, preview: string | null = "https://cdn.dzcdn.net/p.mp3") => {
    const i = n++;
    const tr = db.saveTrack({ artist, title: `T${i}`, isrc: `LB${String(i).padStart(10, "0")}`, deezerId: 9_500_000 + i, deezerArtistId: 1 + i, reccobeatsId: null, spotifyId: null, previewUrl: preview, coverUrl: null, artistFans: 10, durationSec: 30, releaseDate: "2020-01-01", albumTitle: null, albumId: null, label: null, genres: [] }, F, "reccobeats");
    if (label !== null) db.attachRelease(tr.id, label, []);
  };
  add("High Contrast", "Hospital Records"); add("London Elektricity, Danny Byrd", "Hospital Records"); add("Logistics", "hospital records"); add("High Contrast", "Hospital Records");
  add("Q1", "Two Tracks"); add("Q2", "Two Tracks");
  add("W1", "Hidden Label", null); add("W2", "Hidden Label", null); add("W3", "Hidden Label", null);
  add("Solo", "Solo Label"); add("Solo", "Solo Label"); add("Solo", "Solo Label");
  db.labelStylePut({ label: "Hospital Records", status: "found", discogsId: 1386, discogsName: "Hospital Records", releases: 1448, overlap: 4, styles: [["Drum n Bass", 1385]], genres: [], yearFrom: 1996, yearTo: 2026, note: null, confidence: "strong", country: "United Kingdom" }, "test");
  db.labelStylePut({ label: "Solo Label", status: "found", discogsId: 7, discogsName: "Solo Label", releases: 5, overlap: 1, styles: [["Punk", 4]], genres: [], yearFrom: null, yearTo: null, note: null, confidence: "weak", country: null }, "test");
  db.labelStylePut({ label: "Two Tracks", status: "ambiguous", discogsId: null, discogsName: null, releases: null, overlap: null, styles: [], genres: [], yearFrom: null, yearTo: null, note: "x", confidence: null, country: null }, "test");
  const inp = db.labelBrowseInputs(3);
  const h = inp.find((l) => l.label === "Hospital Records");
  check("db: labels with 3+ PLAYABLE tracks only; spellings folded; every credited artist counted once", inp.length === 2 && !!h && h.tracks === 4 && h.artists === 4, JSON.stringify(inp.map((l) => [l.label, l.tracks, l.artists])));
  check("db: a found label carries its styles, confidence and country; an ambiguous one carries nothing", h?.style?.styles[0][0] === "Drum n Bass" && h?.style?.confidence === "strong" && h?.style?.country === "United Kingdom" && db.labelStyleGet("Two Tracks") === null);
  check("db: labelStyleGet returns the country", db.labelStyleGet("Hospital Records")?.country === "United Kingdom");
  const e2e = lb.buildBrowse(inp, { includeWeak: false });
  check("end to end: Hospital shows Drum n Bass + United Kingdom, the weak 'Solo Label' shows no style", e2e.labels.find((l) => l.label === "Hospital Records")?.styles[0] === "Drum n Bass" && e2e.labels.find((l) => l.label === "Solo Label")?.styles.length === 0);

  // ---------- search, filter, sort in the app ----------
  const L = (label: string, artists: number, styles: string[], country: string | null = null) => ({ label, tracks: artists * 2, artists, styles, country });
  const list = [L("Kompakt", 25, ["Tech House", "Techno", "Ambient"], "Germany"), L("Phaaar", 3, ["Techno", "Dub Techno"]), L("Hospital Records", 29, ["Drum n Bass"], "United Kingdom"), L("Rødhåd Müsic", 4, []), L("Zebra", 2, ["Techno"])];
  const F0 = { query: "", style: null as string | null, styledOnly: false, sort: "artists" as const };
  check("app norm: accents, ø/æ/ß, case, punctuation and & are all ignored", cl.norm("  Rødhåd-Müsic! ") === "rodhad music" && cl.norm("R&S Records") === "r and s records" && cl.norm("Straße") === "strasse", cl.norm("Rødhåd-Müsic!"));
  check("app search: by name, accent-blind", cl.filterLabels(list, { ...F0, query: "rodhad" }).map((l) => l.label).join() === "Rødhåd Müsic");
  check("app search: by STYLE ('dub techno' finds Phaaar)", cl.filterLabels(list, { ...F0, query: "dub techno" }).map((l) => l.label).join() === "Phaaar");
  check("app search covers labels without a style even with 'only styled' on", cl.filterLabels(list, { ...F0, query: "rodhad", styledOnly: true }).length === 1);
  check("app: 'only labels with a style' hides the unstyled while browsing", cl.filterLabels(list, { ...F0, styledOnly: true }).map((l) => l.label).join() === "Kompakt,Phaaar,Hospital Records,Zebra");
  check("app: a style chip keeps labels that show that style (any of their styles, not only the first)", cl.filterLabels(list, { ...F0, style: "Techno" }).map((l) => l.label).join() === "Kompakt,Phaaar,Zebra");
  check("app: search and style chip combine", cl.filterLabels(list, { ...F0, style: "Techno", query: "ph" }).map((l) => l.label).join() === "Phaaar");
  check("app: A-Z sort, accent-blind, case-blind", cl.filterLabels(list, { ...F0, sort: "az" }).map((l) => l.label).join() === "Hospital Records,Kompakt,Phaaar,Rødhåd Müsic,Zebra");
  check("app: the input list is never reordered in place", list[0].label === "Kompakt" && list[4].label === "Zebra");
  check("app: nothing matching -> empty list, not an error", cl.filterLabels(list, { ...F0, query: "zzzz" }).length === 0);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} check(s) FAILED.`);
  process.exit(failed === 0 ? 0 : 1);
}
main();
