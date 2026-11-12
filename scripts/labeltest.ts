// Known-answer test for the label page's data (engine/db.ts labelArtists), on a made-up library in a throwaway database.
//   npx tsx scripts/labeltest.ts
// Every answer below is planted, so it is known before the code runs.
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-labelpage-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const db = await import("../engine/db");
  const F = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  let n = 0;
  const add = (o: { artist: string; title: string; aid: number | null; fans: number | null; date: string | null; label: string | null; preview?: string | null; bpm?: number; genres?: string[] }) => {
    const i = n++;
    const t = db.saveTrack({
      artist: o.artist, title: o.title, isrc: `LP${String(i).padStart(10, "0")}`, deezerId: 5_000_000 + i, deezerArtistId: o.aid, reccobeatsId: null, spotifyId: null,
      previewUrl: o.preview === undefined ? `https://cdn.dzcdn.net/preview/${i}.mp3` : o.preview, coverUrl: null, artistFans: o.fans, durationSec: 30, releaseDate: o.date,
      albumTitle: null, albumId: null, label: null, genres: [],
    }, { ...F, bpm: o.bpm ?? F.bpm }, "reccobeats");
    if (o.label !== null) db.attachRelease(t.id, o.label, o.genres ?? []);
    return t;
  };

  // The label "Minus"
  add({ artist: "Alpha", title: "A1", aid: 1, fans: 5000, date: "2020-01-05", label: "Minus" });
  add({ artist: "Alpha", title: "A2", aid: 1, fans: 5200, date: "2023-06-10", label: "Minus" });          // newest of Alpha, highest fans of Alpha
  add({ artist: "Bravo", title: "B1", aid: 2, fans: null, date: null, label: "Minus" });                   // nothing known: still listed
  add({ artist: "Charlie, Delta", title: "C1", aid: 3, fans: 120, date: "2022-03-01", label: "Minus" });   // joint credit -> "Charlie"
  add({ artist: "Echo", title: "E1", aid: 4, fans: 900, date: "2024-02-02", label: "Minus", preview: null }); // NOT playable: must not appear
  add({ artist: "Foxtrot", title: "F1", aid: 5, fans: 40, date: "2021-09-09", label: "  Minus  " });        // padded label: still Minus
  add({ artist: "Golf", title: "G1", aid: 6, fans: 7, date: "2025-01-01", label: "Kompakt" });              // other label: must not appear
  add({ artist: "Hotel", title: "H1", aid: 7, fans: 3, date: "0000-00-00", label: "Minus" });               // junk date: latest stays unknown
  add({ artist: "India", title: "I1", aid: 8, fans: 11, date: "2023-06-10", label: "Minus" });              // same newest date as Alpha: tie -> by name
  add({ artist: "Juliet", title: "J1", aid: 9, fans: 5, date: "2019-05-05", label: "minus" });              // lower-case label: a different label, must not appear
  add({ artist: "Kilo", title: "K1", aid: 10, fans: 1, date: "2018-01-01", label: null });                  // no label at all

  console.log("THE LABEL \"Minus\"");
  const r = db.labelArtists("Minus");
  const names = r.artists.map((a) => a.name);
  check("exactly the people credited on a playable track on Minus, newest release first, ties by name, unknown date last (a joint credit lists both: Charlie and Delta)", JSON.stringify(names) === JSON.stringify(["Alpha", "India", "Charlie", "Delta", "Foxtrot", "Bravo", "Hotel"]), names.join(", "));
  const by = (nm: string) => r.artists.find((a) => a.name === nm)!;
  check("Alpha: 2 tracks, newest date 2023-06-10, the highest fan count seen (5200)", by("Alpha").tracks === 2 && by("Alpha").latest === "2023-06-10" && by("Alpha").fans === 5200, JSON.stringify(by("Alpha")));
  check("a joint credit lists both people (Charlie and Delta), each with the date and the fans of that track", by("Charlie").latest === "2022-03-01" && by("Charlie").fans === 120 && by("Delta").latest === "2022-03-01");
  check("an artist with nothing known is listed with fans null and date null (not 0, not blank text)", by("Bravo").fans === null && by("Bravo").latest === null);
  check("a junk date (0000-00-00) is ignored, not shown", by("Hotel").latest === null && by("Hotel").fans === 3);
  check("an unplayable track's artist (Echo) is left out", !names.includes("Echo"));
  check("a padded label ('  Minus  ') counts as Minus (Foxtrot is in)", names.includes("Foxtrot"));
  check("another label (Kompakt) and a lower-case 'minus' are NOT Minus (Golf and Juliet are out)", !names.includes("Golf") && !names.includes("Juliet"));
  check("totals: 7 people credited, on 7 playable tracks (Alpha has two, the joint credit counts for two people)", r.totalArtists === 7 && r.totalTracks === 7, `${r.totalArtists} artists, ${r.totalTracks} tracks`);
  check("a label that is asked for with spaces round it gives the same answer", JSON.stringify(db.labelArtists("  Minus ").artists) === JSON.stringify(r.artists));
  check("a label nobody has, and an empty name, give an empty page (not an error)", db.labelArtists("Nobody Records").totalArtists === 0 && db.labelArtists("   ").artists.length === 0);
  check("the library was not changed by reading", db.labelArtists("Minus").totalTracks === 7);

  console.log("\nLABEL FACTS (computed from the library, for every label)");
  // "Facts Label": 10 tracks, tempos 120..129, genres tagged 6x [Electro, Dance], 3x [Dance], 1x [Pop], release years 2019..2024
  const fl = [[120, "2019-03-01", ["Electro", "Dance"]], [121, "2020-03-01", ["Electro", "Dance"]], [122, "2021-03-01", ["Electro", "Dance"]], [123, "2022-03-01", ["Electro", "Dance"]], [124, "2023-03-01", ["Electro", "Dance"]], [125, "2024-03-01", ["Electro", "Dance"]], [126, "2024-04-01", ["Dance"]], [127, "2024-05-01", ["Dance"]], [128, "2024-06-01", ["Dance"]], [129, "0000-00-00", ["Pop"]]] as const;
  fl.forEach(([bpm, date, genres], i) => add({ artist: `Facts Artist ${i}`, title: `F${i}`, aid: 300 + i, fans: 10, date, label: "Facts Label", bpm, genres: [...genres] }));
  const f = db.labelArtists("Facts Label").facts;
  check("tempo is the middle half of its tracks: 122 to 127 (the 25th and 75th of 120..129)", f.bpmLow === 122 && f.bpmHigh === 127, `${f.bpmLow}-${f.bpmHigh}`);
  check("genres: those on at least a fifth of the tagged tracks, the commonest first (Dance 9, Electro 6; Pop 1 is left out)", JSON.stringify(f.genres) === JSON.stringify(["Dance", "Electro"]), JSON.stringify(f.genres));
  check("years: first 2019, last 2024 (the junk date 0000-00-00 is ignored)", f.fromYear === 2019 && f.toYear === 2024, `${f.fromYear}-${f.toYear}`);
  [[100, "2001-01-01"], [110, "2002-01-01"], [120, "2003-01-01"]].forEach(([bpm, date], i) => add({ artist: `Tiny Artist ${i}`, title: `S${i}`, aid: 400 + i, fans: 1, date: date as string, label: "Tiny Label", bpm: bpm as number }));
  const tf = db.labelArtists("Tiny Label").facts;
  check("a label with fewer than 8 tracks gets its lowest and highest tempo (100 to 120), no genres when none are tagged", tf.bpmLow === 100 && tf.bpmHigh === 120 && tf.genres.length === 0 && tf.fromYear === 2001 && tf.toYear === 2003, JSON.stringify(tf));
  const nf = db.labelArtists("Nobody Records").facts;
  check("a label nobody has: empty facts (nothing made up)", nf.bpmLow === null && nf.bpmHigh === null && nf.genres.length === 0 && nf.fromYear === null && nf.toYear === null);

  console.log("\nARTIST SIZE TITLES (the same bands as the follower filter)");
  const { artistSize, inTier } = await import("../engine/filter");
  const cases: [number | null, string | null][] = [[0, "hidden_gem"], [4999, "hidden_gem"], [5000, "rising"], [20000, "rising"], [20001, "established"], [50001, "established"], [15_700_000, "established"], [null, null]];
  check("under 5,000 = hidden gem; 5,000 to 20,000 = rising; over 20,000 = established; unknown = no title", cases.every(([f, want]) => artistSize(f) === want), cases.map(([f]) => `${f}->${artistSize(f)}`).join(" "));
  check("the title and the filter never disagree at the edges: 4,999 is underground and 5,000 is not; 20,000 is emerging and 20,001 is not", inTier(4999, "underground") && !inTier(5000, "underground") && inTier(5000, "emerging") && inTier(20000, "emerging") && !inTier(20001, "emerging"));
  const { parseTier } = await import("../engine/filter");
  check("the Established filter: over 20,000 only (20,001 yes, 20,000 no, unknown no), and it is read from the request", inTier(20001, "established") && !inTier(20000, "established") && !inTier(null, "established") && parseTier("Established") === "established" && parseTier("nonsense") === "any" && parseTier(undefined) === "any");
  check("every fan count is in exactly ONE of the three filters (and the size title agrees), from 0 to 200,000", (() => { for (const f of [0, 1, 4999, 5000, 5001, 19999, 20000, 20001, 50000, 200000]) { const hits = (["underground", "emerging", "established"] as const).filter((t) => inTier(f, t)); const title = artistSize(f); const want = f < 5000 ? ["underground"] : f <= 20000 ? ["emerging"] : ["established"]; const titleOk = (title === "hidden_gem") === (hits[0] === "underground") && (title === "rising") === (hits[0] === "emerging") && (title === "established") === (hits[0] === "established"); if (JSON.stringify(hits) !== JSON.stringify(want) || !titleOk) return false; } return true; })());
  const client = await import("../src/lib/artistSize");
  const server = await import("../engine/filter");
  check("the browser's size cutoffs are the server's (src/lib/artistSize.ts and engine/filter.ts agree on the two numbers and on the title for every fan count tried)", client.HIDDEN_GEM_BELOW === server.HIDDEN_GEM_BELOW && client.RISING_UP_TO === server.RISING_UP_TO && [null, 0, 4999, 5000, 5001, 19999, 20000, 20001, 50000, 1e7].every((f) => client.artistSize(f) === server.artistSize(f)), `${client.HIDDEN_GEM_BELOW}/${client.RISING_UP_TO} vs ${server.HIDDEN_GEM_BELOW}/${server.RISING_UP_TO}`);

  console.log("\nLABEL BIOS");
  const { labelBio, LABEL_BIOS } = await import("../engine/labelBios");
  const { normalize } = await import("../engine/normalize");
  const w = labelBio("Warp Records");
  check("a bio is found for a label as stored, however it is spaced or cased ('  WARP records ')", w !== null && JSON.stringify(labelBio("  WARP records ")) === JSON.stringify(w) && w.since === 1989);
  check("punctuation in a name does not matter ('!K7 Records' finds the bio, and so does 'K7 Records')", labelBio("!K7 Records")?.since === 1985 && labelBio("K7 Records")?.since === 1985);
  check("a label with no bio, and an empty name, give null (nothing is made up)", labelBio("Nobody Records") === null && labelBio("") === null && labelBio("   ") === null);
  check("every one of the 15 labels asked for has a bio under the name the library stores", ["Hospital Records", "Warp Records", "Ninja Tune", "Critical Music", "Defected Records", "Mute", "Armada Music", "Shogun Audio", "Kompakt", "Columbia", "RAM Records", "Out of Line Music", "!K7 Records", "Shall Not Fade", "XL Recordings"].every((n) => labelBio(n) !== null));
  const seen = new Map<string, string>(); let clash = "";
  for (const b of LABEL_BIOS) for (const n of b.names) { const k = normalize(n); if (seen.has(k) && seen.get(k) !== b.names[0]) clash = n; seen.set(k, b.names[0]); }
  check("no two bios claim the same name", clash === "", clash);
  check("every bio is short (4 to 230 characters), has a sane year, and a YYYY-MM checked date", LABEL_BIOS.every((b) => b.about.length >= 4 && b.about.length <= 230 && b.since >= 1850 && b.since <= 2026 && /^\d{4}-(0[1-9]|1[0-2])$/.test(b.checked)), LABEL_BIOS.filter((b) => b.about.length > 230).map((b) => `${b.names[0]}:${b.about.length}`).join(" "));

  console.log("\nTHE CAP AND THE SPEED (a made-up label of 700 artists, inside a 91,000-track library)");
  const raw = new (await import("node:sqlite")).DatabaseSync(process.env.CRATE_DB_PATH as string);
  raw.exec("BEGIN");
  const ins = raw.prepare("INSERT INTO tracks (artist, title, artist_norm, title_norm, bpm, source, analyzed_at, label, preview_url, deezer_artist_id, artist_fans, release_date) VALUES (?, ?, ?, ?, 125, 'x', '2026-01-01', ?, 'https://cdn.dzcdn.net/p.mp3', ?, ?, ?)");
  for (let i = 0; i < 700; i++) ins.run(`Big ${i}`, `T${i}`, `big ${i}`, `t${i}`, "Giant Records", 100_000 + i, i, "2020-01-01");
  for (let i = 0; i < 90_000; i++) ins.run(`Other ${i % 3000}`, `O${i}`, `other ${i % 3000}`, `o${i}`, `Label ${i % 200}`, 200_000 + (i % 3000), 5, "2019-01-01");
  raw.exec("COMMIT"); raw.close();
  const t0 = Date.now();
  const big = db.labelArtists("Giant Records");
  const ms = Date.now() - t0;
  check("700 artists on the label: 600 are sent, and the totals still say 700 artists / 700 tracks", big.artists.length === 600 && big.totalArtists === 700 && big.totalTracks === 700, `${big.artists.length} sent of ${big.totalArtists}`);
  const t1 = Date.now();
  const mid = db.labelArtists("Label 7");
  const ms2 = Date.now() - t1;
  check("a label of ~450 tracks (a 91,000-track library) answers in under 400 ms", ms2 < 400 && mid.totalTracks === 450, `${ms} ms for the 700-artist label, ${ms2} ms for the 450-track one, on this machine`);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}
main();
