// Known-answer test for label styles from the Discogs dump (engine/labelstyle.ts). No network: the Discogs rows are fixtures shaped like
// the real dump's aggregate (and like the real answers seen in November 2026), each one a trap the matching must get right.
//   npx tsx scripts/labelstyletest.ts
import fs from "fs";
import os from "os";
import path from "path";
import type { DiscogsLabelAgg } from "../engine/labelstyle";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-labelstyle-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

const D = (o: Partial<DiscogsLabelAgg> & { id: number; name: string; n: number }): DiscogsLabelAgg => ({ years: [1996, 2024], styles: [], genres: [["Electronic", o.n]], artists: [], ...o });

async function main() {
  const ls = await import("../engine/labelstyle");
  const db = await import("../engine/db");

  // --- names ---
  check("Discogs' '(2)' number is not part of the name", ls.discogsLabelKey("Hospital Records (2)") === ls.discogsLabelKey("Hospital Records") && ls.artistKey("Calibre (3)") === ls.artistKey("Calibre"));
  check("trailing Records/Music ignored, punctuation kept (!K7 is not K7)", ls.discogsLabelKey("Kompakt Music") === ls.discogsLabelKey("Kompakt") && ls.discogsLabelKey("!K7 Records") !== ls.discogsLabelKey("K7 Records"));

  // --- the trap seen on the real API: a BIGGER namesake with nobody in common must lose ---
  const ours: Record<string, any> = {
    hospital: { label: "Hospital Records", tracks: 40, artists: ["High Contrast", "London Elektricity", "Danny Byrd", "Logistics"] },
  };
  const hospitalReal = D({ id: 1386, name: "Hospital Records", n: 1653, styles: [["Drum n Bass", 1500], ["Jungle", 120], ["Liquid Funk", 2]], artists: [["High Contrast", 80], ["London Elektricity", 70], ["Danny Byrd", 40]] });
  const hospitalRock = D({ id: 999, name: "Hospital Records (2)", n: 3000, styles: [["Doo Wop", 900], ["Hard Rock", 700]], genres: [["Rock", 3000]], artists: [["Some Rock Band", 50], ["Another Band", 40]] });
  let d = ls.decideStyle(ours.hospital, [hospitalRock, hospitalReal]);
  check("Hospital Records: the smaller drum and bass label wins over the BIGGER rock namesake", d.status === "found" && d.discogsId === 1386 && d.styles[0][0] === "Drum n Bass", JSON.stringify(d));
  d = ls.decideStyle(ours.hospital, [hospitalRock]);
  check("only the rock namesake exists -> none, never 'Rock' for a drum and bass label", d.status === "none" && /none of Crate's artists/.test(d.note), JSON.stringify(d));
  const f1 = ls.decideStyle(ours.hospital, [hospitalReal]);
  check("a style under the floor (10% of 1653 releases = 166) is dropped: Jungle 120 and Liquid Funk 2 go, Drum n Bass stays", f1.status === "found" && JSON.stringify(f1.styles.map(([s]) => s)) === JSON.stringify(["Drum n Bass"]), JSON.stringify(f1));
  const f2 = ls.decideStyle(ours.hospital, [D({ ...hospitalReal, styles: [["Drum n Bass", 900], ["Jungle", 200], ["Liquid Funk", 180], ["Breakbeat", 170], ["Dubstep", 100]] })]);
  check("styles at or over the floor are kept, commonest first, at most 3", f2.status === "found" && JSON.stringify(f2.styles.map(([s]) => s)) === JSON.stringify(["Drum n Bass", "Jungle", "Liquid Funk"]), JSON.stringify(f2));
  const f3 = ls.decideStyle({ label: "Tiny Mix", tracks: 3, artists: ["P"] }, [D({ id: 12, name: "Tiny Mix", n: 5, artists: [["P", 5]], styles: [["House", 2], ["Techno", 2]] })]);
  check("under 3 releases of a style never counts, however small the label (floor is at least 3)", f3.status === "found" && f3.styles.length === 0, JSON.stringify(f3));

  // --- the evidence is reported, so a human can see WHY a label matched (or did not) ---
  const hf = ls.decideStyle(ours.hospital, [hospitalReal]);
  check("found: reports the shared artists with their release counts on that label (strongest first) and their total",
    hf.status === "found" && JSON.stringify(hf.shared) === JSON.stringify([["High Contrast", 80], ["London Elektricity", 70], ["Danny Byrd", 40]]) && hf.sharedReleases === 190, JSON.stringify(hf.status === "found" ? [hf.shared, hf.sharedReleases] : hf));
  const nf = ls.decideStyle(ours.hospital, [hospitalRock]);
  check("none (nobody in common): lists the nearest Discogs labels, biggest first, with their commonest artists",
    nf.status === "none" && nf.closest?.length === 1 && nf.closest[0].id === 999 && nf.closest[0].releases === 3000 && nf.closest[0].topArtists[0] === "Some Rock Band", JSON.stringify(nf));
  check("none (no such label): no 'closest' list", (() => { const z = ls.decideStyle({ label: "Nowhere", tracks: 3, artists: ["P"] }, []); return z.status === "none" && z.closest === undefined; })());

  // --- confidence: strong = 2+ shared artists, or one artist on 3+ of the label's releases; weak = one artist on 1-2 releases ---
  const conf = (artistsHere: string[], disc: [string, number][]) => { const r = ls.decideStyle({ label: "Conf", tracks: 5, artists: artistsHere }, [D({ id: 30, name: "Conf", n: 40, artists: disc, styles: [["House", 30]] })]); return r.status === "found" ? r.confidence : r.status; };
  check("confidence: two shared artists = strong, even if each is on one release", conf(["A", "B"], [["A", 1], ["B", 1]]) === "strong");
  check("confidence: one shared artist on 3 releases = strong", conf(["A"], [["A", 3]]) === "strong");
  check("confidence: one shared artist on 1 or 2 releases = weak", conf(["A"], [["A", 1]]) === "weak" && conf(["A"], [["A", 2]]) === "weak");
  check("confidence is not given when nothing is found", ls.decideStyle(ours.hospital, [hospitalRock]).status === "none");

  // --- spelling: spaces around an ampersand are not part of a name (real: Crate "R&S Records" vs Discogs "R & S Records") ---
  const rs = ls.decideStyle({ label: "R&S Records", tracks: 30, artists: ["Joey Beltram", "Aphex Twin", "Dave Clarke"] }, [D({ id: 5000, name: "R & S Records", n: 2500, styles: [["Techno", 1200], ["Acid", 300]], artists: [["Joey Beltram", 40], ["Aphex Twin", 30], ["Dave Clarke", 12]] })]);
  check("'R&S Records' (Crate) matches 'R & S Records' (Discogs)", rs.status === "found" && rs.discogsId === 5000 && rs.confidence === "strong", JSON.stringify(rs));
  check("the other way round too, and an unrelated 'R and S'-less name still does not match", ls.decideStyle({ label: "R & S Records", tracks: 3, artists: ["Joey Beltram"] }, [D({ id: 5001, name: "R&S", n: 50, styles: [["Techno", 40]], artists: [["Joey Beltram", 9]] })]).status === "found" && ls.decideStyle({ label: "R&S Records", tracks: 3, artists: ["Joey Beltram"] }, [D({ id: 5002, name: "RS Records", n: 50, artists: [["Joey Beltram", 9]] })]).status === "none");

  // --- same label, two spellings on Discogs (real: "Kompakt" 3191 releases and "Kompakt Music" 11) ---
  const kOurs = { label: "Kompakt", tracks: 60, artists: ["Wolfgang Voigt", "Michael Mayer", "Gui Boratto", "Triola", "Justus Köhncke"] };
  const kBig = D({ id: 715, name: "Kompakt", n: 3191, styles: [["Tech House", 1200], ["Techno", 900], ["Minimal", 400]], artists: [["Wolfgang Voigt", 90], ["Michael Mayer", 80], ["Gui Boratto", 40]] });
  const kSmall = D({ id: 284381, name: "Kompakt Music", n: 11, styles: [["Techno", 6]], artists: [["Michael Mayer", 2]] });
  d = ls.decideStyle(kOurs, [kSmall, kBig]);
  check("Kompakt / Kompakt Music: the big one wins, the tiny duplicate is not 'ambiguous'", d.status === "found" && d.discogsId === 715 && d.overlap === 3, JSON.stringify(d));

  // --- Columbia: two big real entries sharing artists -> nothing shown ---
  const cOurs = { label: "Columbia", tracks: 30, artists: ["Artist A", "Artist B", "Artist C"] };
  d = ls.decideStyle(cOurs, [D({ id: 1866, name: "Columbia", n: 397865, artists: [["Artist A", 5], ["Artist B", 4]], styles: [["Pop Rock", 5000]] }), D({ id: 93330, name: "Columbia Records", n: 51938, artists: [["Artist A", 3], ["Artist C", 2]], styles: [["Drum n Bass", 900]] })]);
  check("two entries share artists equally but play DIFFERENT music -> ambiguous, nothing shown", d.status === "ambiguous", JSON.stringify(d));
  const weak = ls.decideStyle({ label: "Weak", tracks: 9, artists: ["a1", "a2", "a3", "a4"] }, [D({ id: 20, name: "Weak", n: 300, artists: [["a1", 9], ["a2", 9], ["a3", 9], ["a4", 9]], styles: [["Drum n Bass", 250]] }), D({ id: 21, name: "Weak (2)", n: 900, artists: [["a1", 2]], styles: [["Rock", 700]] })]);
  check("a different-music entry with a 3x weaker claim (1 shared vs 4) is dropped, not ambiguous", weak.status === "found" && weak.discogsId === 20 && weak.styles[0][0] === "Drum n Bass", JSON.stringify(weak));
  const notWeak = ls.decideStyle({ label: "Weak", tracks: 9, artists: ["a1", "a2", "a3", "a4"] }, [D({ id: 20, name: "Weak", n: 300, artists: [["a1", 9], ["a2", 9], ["a3", 9], ["a4", 9]], styles: [["Drum n Bass", 250]] }), D({ id: 21, name: "Weak (2)", n: 900, artists: [["a1", 2], ["a2", 2]], styles: [["Rock", 700]] })]);
  check("but 2 shared vs 4 is NOT weak enough -> ambiguous", notWeak.status === "ambiguous", JSON.stringify(notWeak));

  // --- the SAME label held twice by Discogs (real, from the dump): added together ---
  const warpOurs = { label: "Warp Records", tracks: 40, artists: ["Aphex Twin", "Autechre", "Squarepusher", "Plaid"] };
  d = ls.decideStyle(warpOurs, [
    D({ id: 23528, name: "Warp Records", n: 6535, years: [1989, 2026], styles: [["IDM", 2587], ["Experimental", 1920], ["Abstract", 1350], ["Ambient", 1297]], artists: [["Autechre", 90], ["Aphex Twin", 80], ["Squarepusher", 60]] }),
    D({ id: 102497, name: "Warp Records (2)", n: 87, years: [1995, 2026], styles: [["IDM", 56], ["Experimental", 35], ["Downtempo", 30]], artists: [["Aphex Twin", 5], ["Autechre", 5], ["Plaid", 4]] }),
    D({ id: 52462, name: "Warp", n: 9, styles: [["Fusion", 8], ["Contemporary Jazz", 3]], artists: [["Tim Heintz", 2]] }),   // a namesake jazz label: no artists in common, left out
  ]);
  check("Warp: the two real entries are ADDED TOGETHER (6535 + 87), the jazz namesake is left out", d.status === "found" && d.releases === 6622 && d.discogsId === 23528 && d.styles[0][0] === "IDM" && d.styles[0][1] === 2643 && /2 Discogs entries.*23528, 102497/.test(d.note ?? ""), JSON.stringify(d));
  const crit = { label: "Critical Music", tracks: 20, artists: ["Kasra", "Enei", "Hamilton"] };
  d = ls.decideStyle(crit, [
    D({ id: 9389, name: "Critical Recordings", n: 454, years: [2002, 2026], styles: [["Drum n Bass", 449], ["Halftime", 36]], artists: [["Enei", 30], ["Kasra", 30]] }),
    D({ id: 316138, name: "Critical Music", n: 232, years: [2007, 2026], styles: [["Drum n Bass", 223], ["Halftime", 28]], artists: [["Kasra", 20], ["Enei", 20], ["Hamilton", 6]] }),
    D({ id: 1438188, name: "Critical Records (5)", n: 12, styles: [["Gangsta", 10]], artists: [["G-Man (32)", 3]] }),
  ]);
  check("Critical Music + Critical Recordings = one label (686 releases, Drum n Bass); the gangsta rap 'Critical Records (5)' is left out", d.status === "found" && d.releases === 686 && d.styles[0][0] === "Drum n Bass" && d.years[0] === 2002, JSON.stringify(d));
  check("styleSimilarity: same mix = 1, nothing in common = 0, empty = 0", ls.styleSimilarity([["A", 5]], [["A", 9]]) > 0.999 && ls.styleSimilarity([["A", 5]], [["B", 9]]) === 0 && ls.styleSimilarity([], [["B", 9]]) === 0);

  // --- one weak overlap on a big roster is not enough ---
  const bigRoster = { label: "Big Roster", tracks: 80, artists: ["A1", "A2", "A3", "A4", "A5", "A6", "A7"] };
  d = ls.decideStyle(bigRoster, [D({ id: 5, name: "Big Roster", n: 400, artists: [["A1", 9], ["Zed", 9]], styles: [["House", 300]] })]);
  check("7 artists in Crate but only 1 on the Discogs label -> none", d.status === "none", JSON.stringify(d));
  d = ls.decideStyle({ label: "Small Roster", tracks: 4, artists: ["B1", "B2"] }, [D({ id: 6, name: "Small Roster", n: 20, artists: [["B1", 9]], styles: [["House", 15]] })]);
  check("a small roster with one shared artist is enough", d.status === "found", JSON.stringify(d));

  // --- no artist overlap / no such label / too few releases ---
  check("same name, nobody in common -> none", ls.decideStyle({ label: "X", tracks: 3, artists: ["P"] }, [D({ id: 7, name: "X", n: 50, artists: [["Q", 3]], styles: [["House", 40]] })]).status === "none");
  check("no Discogs label with that name -> none", ls.decideStyle({ label: "Nowhere", tracks: 3, artists: ["P"] }, [D({ id: 8, name: "Other", n: 50, artists: [["P", 3]] })]).status === "none");
  check("a Discogs label with only 2 releases is ignored", ls.decideStyle({ label: "Tiny", tracks: 3, artists: ["P"] }, [D({ id: 9, name: "Tiny", n: 2, artists: [["P", 2]], styles: [["House", 2]] })]).status === "none");
  check("!K7 must NOT match the unrelated K7 Records", ls.decideStyle({ label: "!K7 Records", tracks: 9, artists: ["Kruder & Dorfmeister"] }, [D({ id: 10, name: "K7 Records", n: 30, artists: [["Kruder & Dorfmeister", 4]], styles: [["Pop", 20]] })]).status === "none");
  check("artist names match with accents, case and Discogs' (n) ignored", ls.decideStyle({ label: "Accent", tracks: 3, artists: ["Rødhåd"] }, [D({ id: 11, name: "Accent", n: 10, artists: [["Rodhad (2)", 3]], styles: [["Techno", 8]] })]).status === "found");

  // --- the file reader ---
  const jl = path.join(dir, "agg.jsonl");
  fs.writeFileSync(jl, [JSON.stringify(hospitalRock), "this line is not json", JSON.stringify(hospitalReal), JSON.stringify(kBig), JSON.stringify(D({ id: 1, name: "Unrelated Label", n: 99 })), JSON.stringify({ id: "bad" }), ""].join("\n"));
  const m = await ls.matchFile(jl, [ours.hospital, kOurs, { label: "Missing Label", tracks: 3, artists: ["Z"] }]);
  const dec = (l: string) => m.decisions.get(l);
  check("file: reads lines, skips unreadable ones, keeps only name matches", m.summary.lines === 6 && m.summary.badLines === 2 && m.summary.kept === 3, JSON.stringify(m.summary));
  check("file: Hospital found (id 1386), Kompakt found, Missing Label none", dec("Hospital Records")?.status === "found" && (dec("Hospital Records") as any).discogsId === 1386 && dec("Kompakt")?.status === "found" && dec("Missing Label")?.status === "none");

  // the same file, gzipped: must give exactly the same answers (this is how it travels to the server)
  const gz = path.join(dir, "agg.jsonl.gz");
  fs.writeFileSync(gz, (await import("zlib")).gzipSync(fs.readFileSync(jl)));
  const mz = await ls.matchFile(gz, [ours.hospital, kOurs, { label: "Missing Label", tracks: 3, artists: ["Z"] }]);
  check("file: the .gz version gives identical decisions and counts", JSON.stringify([...mz.decisions]) === JSON.stringify([...m.decisions]) && JSON.stringify(mz.summary) === JSON.stringify(m.summary), JSON.stringify(mz.summary));

  // --- the database layer ---
  const raw = new (await import("node:sqlite")).DatabaseSync(process.env.CRATE_DB_PATH as string);
  const F = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  let n = 0;
  const add = (artist: string, label: string | null, preview: string | null = "https://cdn.dzcdn.net/p.mp3") => {
    const i = n++;
    const t = db.saveTrack({ artist, title: `T${i}`, isrc: `LS${String(i).padStart(10, "0")}`, deezerId: 8_000_000 + i, deezerArtistId: 1 + i, reccobeatsId: null, spotifyId: null, previewUrl: preview, coverUrl: null, artistFans: 10, durationSec: 30, releaseDate: "2020-01-01", albumTitle: null, albumId: null, label: null, genres: [] }, F, "reccobeats");
    if (label !== null) db.attachRelease(t.id, label, []);
  };
  add("High Contrast", "Hospital Records"); add("London Elektricity, Danny Byrd", "Hospital Records"); add("Logistics", "hospital records"); add("High Contrast", "Hospital Records");
  add("Q1", "Two Tracks"); add("Q2", "Two Tracks");
  add("W1", "Hidden Label", null); add("W2", "Hidden Label", null); add("W3", "Hidden Label", null);
  const list = db.labelsForStyleMatch(3);
  const h = list.find((l) => l.label === "Hospital Records");
  check("labelsForStyleMatch: playable only, min tracks, spellings folded, every credited artist listed once",
    list.length === 1 && !!h && h.tracks === 4 && JSON.stringify([...h.artists].sort()) === JSON.stringify(["Danny Byrd", "High Contrast", "Logistics", "London Elektricity"]), JSON.stringify(list));
  const found = ls.decideStyle(h!, [hospitalReal]);
  check("end to end: a label read from the database matches its Discogs label", found.status === "found" && found.discogsId === 1386, JSON.stringify(found));

  const before = (t: string) => (raw.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as { c: number }).c;
  const tracksBefore = before("tracks"), infoBefore = before("label_info");
  if (found.status === "found") db.labelStylePut({ label: "Hospital Records", status: "found", discogsId: found.discogsId, discogsName: found.discogsName, releases: found.releases, overlap: found.overlap, styles: found.styles, genres: found.genres, yearFrom: found.years[0], yearTo: found.years[1], note: null, confidence: found.confidence, country: "United Kingdom" }, "test");
  db.labelStylePut({ label: "Columbia", status: "ambiguous", discogsId: null, discogsName: null, releases: null, overlap: null, styles: [], genres: [], yearFrom: null, yearTo: null, note: "two entries", confidence: null, country: null }, "test");
  const got = db.labelStyleGet("hospital RECORDS");
  check("labelStyleGet: found row comes back (case-blind), styles keep their counts", !!got && got.styles[0][0] === "Drum n Bass" && got.styles[0][1] === 1500 && got.releases === 1653, JSON.stringify(got));
  check("labelStyleGet: an ambiguous row is NEVER returned for showing", db.labelStyleGet("Columbia") === null && db.labelStyleGet("Never Asked") === null);
  check("a style name containing ':' or '|' cannot break the stored format", (() => { db.labelStylePut({ label: "Odd", status: "found", discogsId: 1, discogsName: "Odd", releases: 5, overlap: 1, styles: [["Drum | Bass: Hard", 4]], genres: [], yearFrom: null, yearTo: null, note: null, confidence: "weak", country: null }, "test"); const g = db.labelStyleGet("Odd"); return !!g && g.styles.length === 1 && g.styles[0][1] === 4; })());
  check("only label_style was written: tracks and label_info untouched", before("tracks") === tracksBefore && before("label_info") === infoBefore && before("label_style") === 3);
  check("labelStyleGet returns the confidence that was stored", db.labelStyleGet("Hospital Records")?.confidence === "strong" && db.labelStyleGet("Odd")?.confidence === "weak");
  check("labelStyleStats counts by status and confidence", JSON.stringify(db.labelStyleStats().sort((a, b) => a.status.localeCompare(b.status))) === JSON.stringify([{ status: "ambiguous", n: 1 }, { status: "found (strong)", n: 1 }, { status: "found (weak)", n: 1 }]), JSON.stringify(db.labelStyleStats()));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} check(s) FAILED.`);
  process.exit(failed === 0 ? 0 : 1);
}
main();
