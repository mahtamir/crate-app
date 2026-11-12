// Known-answer test for the artist page's data (engine/db.ts artistPage), on a made-up library in a throwaway database.
//   npx tsx scripts/artisttest.ts
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-artistpage-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const db = await import("../engine/db");
  const F = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  let n = 0;
  const add = (o: { artist: string; title: string; aid: number | null; fans: number | null; date: string | null; label: string | null; preview?: string | null }) => {
    const i = n++;
    const t = db.saveTrack({
      artist: o.artist, title: o.title, isrc: `AP${String(i).padStart(10, "0")}`, deezerId: 6_000_000 + i, deezerArtistId: o.aid, reccobeatsId: null, spotifyId: null,
      previewUrl: o.preview === undefined ? `https://cdn.dzcdn.net/preview/${i}.mp3` : o.preview, coverUrl: null, artistFans: o.fans, durationSec: 30, releaseDate: o.date,
      albumTitle: null, albumId: null, label: null, genres: [],
    }, F, "reccobeats");
    if (o.label !== null) db.attachRelease(t.id, o.label, []);
    return t;
  };

  // Artist "Alpha" (id 1)
  const a1 = add({ artist: "Alpha", title: "Old One", aid: 1, fans: 5000, date: "2020-01-05", label: "Minus" });
  add({ artist: "Alpha", title: "New One", aid: 1, fans: 5200, date: "2023-06-10", label: "Minus" });
  add({ artist: "Alpha", title: "Mid One", aid: 1, fans: 5100, date: "2021-04-04", label: "  Kompakt  " });
  add({ artist: "Alpha", title: "No Date", aid: 1, fans: null, date: null, label: null });
  add({ artist: "Alpha", title: "Junk Date", aid: 1, fans: null, date: "0000-00-00", label: "Minus" });
  add({ artist: "Alpha", title: "No Preview", aid: 1, fans: 5200, date: "2024-01-01", label: "Minus", preview: null });   // not playable: left out
  add({ artist: "Alpha, Zed", title: "Joint", aid: 1, fans: 5200, date: "2022-02-02", label: "Kompakt" });                  // joint credit under Alpha's id: counts for Alpha
  add({ artist: "Zed", title: "Zed Solo", aid: 2, fans: 70, date: "2019-09-09", label: "Minus" });                           // someone else
  add({ artist: "Zed, Alpha", title: "Zed First", aid: 2, fans: 70, date: "2018-08-08", label: null });                     // under Zed's id: NOT Alpha's page
  // An artist with no Deezer id at all, found by name
  const nm = add({ artist: "Nameless", title: "N1", aid: null, fans: null, date: "2021-01-01", label: null });
  add({ artist: "Nameless", title: "N2", aid: null, fans: null, date: "2022-01-01", label: null });
  // ONE artist, THREE Deezer entries: two profiles and a row with none, spelled slightly differently. They must read as one artist.
  add({ artist: "Beta", title: "B1", aid: 11, fans: 900, date: "2022-05-05", label: "Minus" });
  add({ artist: "Beta", title: "B2", aid: 12, fans: 20000, date: "2023-03-03", label: "Minus" });
  add({ artist: "BETA", title: "B3", aid: null, fans: null, date: "2021-02-02", label: "Minus" });

  console.log("ARTIST BY ID");
  const p = db.artistPage({ artistId: 1 })!;
  const titles = p.tracks.map((t) => t.title);
  check("exactly the playable tracks that CREDIT Alpha, newest first, unknown and junk dates last: his own, the joint credit, and 'Zed, Alpha' (credited second)", JSON.stringify(titles) === JSON.stringify(["New One", "Joint", "Mid One", "Old One", "Zed First", "Junk Date", "No Date"]), titles.join(", "));
  check("the unplayable track and the track by someone else (Zed Solo) are left out", !titles.includes("No Preview") && !titles.includes("Zed Solo"));
  check("name 'Alpha', fans = the highest on a profile he OWNS (5200: id 1; the fans on id 2 are Zed's, not his), 7 playable tracks", p.name === "Alpha" && p.fans === 5200 && p.totalTracks === 7, `${p.name} / ${p.fans} / ${p.totalTracks}`);
  check("labels: Minus has 3 tracks (Old One, New One, Junk Date), Kompakt has 2 (a padded name counts as Kompakt), the unlabelled ones add nothing", JSON.stringify(p.labels) === JSON.stringify([{ name: "Minus", tracks: 3 }, { name: "Kompakt", tracks: 2 }]), JSON.stringify(p.labels));

  console.log("\nARTIST FROM ONE OF THEIR TRACKS");
  const q = db.artistPage({ trackId: a1.id })!;
  check("from a track id: the same page as by artist id", JSON.stringify(q.tracks.map((t) => t.id)) === JSON.stringify(p.tracks.map((t) => t.id)));
  check("by name it is the same page again ('alpha' in any case)", JSON.stringify(db.artistPage({ name: "ALPHA" })!.tracks.map((t) => t.id)) === JSON.stringify(p.tracks.map((t) => t.id)));
  const z = db.artistPage({ artistId: 2 })!;
  check("Zed's page: his own two tracks and the joint credit 'Alpha, Zed' (3), with Zed's own fans (70), not Alpha's 5200 from that joint track's profile", JSON.stringify(z.tracks.map((t) => t.title).sort()) === JSON.stringify(["Joint", "Zed First", "Zed Solo"]) && z.name === "Zed" && z.totalTracks === 3 && z.fans === 70, `${z.tracks.map((t) => t.title).join(", ")} / fans ${z.fans}`);

  console.log("\nNO DEEZER ID, UNKNOWN AND EMPTY");
  const nl = db.artistPage({ trackId: nm.id })!;
  check("an artist with no Deezer id is found by name through one of their tracks (both of theirs)", nl.totalTracks === 2 && nl.name === "Nameless", JSON.stringify({ n: nl.totalTracks }));

  console.log("\nTHE SAME ARTIST UNDER SEVERAL DEEZER ENTRIES (the bug seen on a live label page: one name listed twice)");
  const beta = db.artistPage({ name: "Beta" })!;
  check("name 'Beta' finds all three tracks: two profiles and the one with none, however it is cased", beta.totalTracks === 3 && JSON.stringify(beta.tracks.map((t) => t.title)) === JSON.stringify(["B2", "B1", "B3"]), beta.tracks.map((t) => t.title).join(","));
  check("fans on the merged page are the highest of the three (20,000)", beta.fans === 20000, String(beta.fans));
  check("from ONE profile's id or from ONE track, the page still holds all three", db.artistPage({ artistId: 11 })!.totalTracks === 3 && db.artistPage({ artistId: 12 })!.totalTracks === 3 && db.artistPage({ trackId: db.findByQuery("Beta - B1")!.id })!.totalTracks === 3);
  const minus = db.labelArtists("Minus");
  const betas = minus.artists.filter((a) => a.name.toLowerCase() === "beta");
  check("on the label page 'Beta' is listed ONCE, with 3 tracks and the highest fans", betas.length === 1 && betas[0].tracks === 3 && betas[0].fans === 20000, JSON.stringify(betas));
  check("no artist name appears twice on the label page", new Set(minus.artists.map((a) => a.name.toLowerCase())).size === minus.artists.length);
  check("a track or an artist id that is not in the library gives null, not an error", db.artistPage({ trackId: 999999 }) === null && db.artistPage({ artistId: 424242 }) === null && db.artistPage({}) === null);

  console.log("\nTHE REAL ROWS FROM THE LIVE LABEL WSNWG (pasted 2026-11-12): every track credits the label owner and carries HIS Deezer profile");
  const WS = "WSNWG";
  // library-wide, the profile 4704247 belongs to Rodhad: every track carrying it credits him (the label's own tracks, and other labels')
  for (let i = 0; i < 6; i++) add({ artist: "Rødhåd", title: `Own ${i}`, aid: 4704247, fans: 16471, date: "2020-01-01", label: "Other Label" });
  // and 13566307 is Fadi Mohem's own profile: his tracks elsewhere credit only him
  for (let i = 0; i < 2; i++) add({ artist: "Fadi Mohem", title: `Fadi Own ${i}`, aid: 13566307, fans: 683, date: "2021-01-01", label: "Other Label" });
  add({ artist: "Alex.Do, Rødhåd", title: "WS1", aid: 4704247, fans: 16471, date: "2024-01-01", label: WS });
  add({ artist: "Fadi Mohem, Rødhåd", title: "WS2", aid: 4704247, fans: 16492, date: "2024-02-01", label: WS });
  add({ artist: "Fadi Mohem, Rødhåd", title: "WS3", aid: 4704247, fans: 16492, date: "2024-03-01", label: WS });
  add({ artist: "Fadi Mohem, Rødhåd", title: "WS4", aid: 13566307, fans: 683, date: "2023-01-01", label: WS });
  add({ artist: "Lucy, Rødhåd", title: "WS5", aid: 4704247, fans: 16471, date: "2022-01-01", label: WS });
  add({ artist: "Ignez", title: "WS6", aid: 86525062, fans: 704, date: "2022-06-01", label: WS });
  const ws = db.labelArtists(WS);
  const wsBy = (n: string) => ws.artists.find((a) => a.name === n);
  check("the page lists each credited person ONCE: Alex.Do, Fadi Mohem, Ignez, Lucy and Rødhåd (5), from 6 tracks", ws.totalArtists === 5 && ws.totalTracks === 6 && new Set(ws.artists.map((a) => a.name)).size === 5, ws.artists.map((a) => `${a.name}:${a.tracks}`).join(" "));
  check("Rødhåd, who is credited on five of the six tracks, has those five and the 16,492 that really is his", wsBy("Rødhåd")?.tracks === 5 && wsBy("Rødhåd")?.fans === 16492, JSON.stringify(wsBy("Rødhåd")));
  check("Fadi Mohem has his own 3 tracks and HIS 683 fans, not Rødhåd's 16,492 (the old page called him Rising)", wsBy("Fadi Mohem")?.tracks === 3 && wsBy("Fadi Mohem")?.fans === 683, JSON.stringify(wsBy("Fadi Mohem")));
  check("Alex.Do and Lucy appear only with Rødhåd's profile, so their fans are NOT KNOWN (null), not 16,471", wsBy("Alex.Do")?.fans === null && wsBy("Lucy")?.fans === null, JSON.stringify([wsBy("Alex.Do"), wsBy("Lucy")]));
  check("Ignez has her own 704", wsBy("Ignez")?.fans === 704 && wsBy("Ignez")?.tracks === 1);
  const rodhad = db.artistPage({ name: "rodhad" })!;
  check("the artist page for 'rodhad' (accents and case ignored) holds every track that credits him, from every label", rodhad.totalTracks === 5 + 6 && rodhad.fans === 16492 && rodhad.name === "Rødhåd" && JSON.stringify(rodhad.labels.map((l) => l.name).sort()) === JSON.stringify(["Other Label", "WSNWG"]), `${rodhad.totalTracks} tracks, fans ${rodhad.fans}, ${rodhad.labels.map((l) => l.name + ":" + l.tracks).join(" ")}`);
  const fadi = db.artistPage({ name: "Fadi Mohem" })!;
  check("the artist page for Fadi Mohem: his 3 label tracks + 2 own tracks elsewhere, fans 683", fadi.totalTracks === 5 && fadi.fans === 683, `${fadi.totalTracks} tracks, fans ${fadi.fans}`);
  const alex = db.artistPage({ name: "Alex.Do" })!;
  check("Alex.Do's page exists but gives no size (his fans are not known), and shows his one track", alex.totalTracks === 1 && alex.fans === null);

  console.log("\nTHE CAP");
  const raw = new (await import("node:sqlite")).DatabaseSync(process.env.CRATE_DB_PATH as string);
  raw.exec("BEGIN");
  const ins = raw.prepare("INSERT INTO tracks (artist, title, artist_norm, title_norm, bpm, source, analyzed_at, preview_url, deezer_artist_id, artist_fans, release_date) VALUES ('Prolific', ?, 'prolific', ?, 125, 'x', '2026-01-01', 'https://cdn.dzcdn.net/p.mp3', 777, 10, '2020-01-01')");
  for (let i = 0; i < 350; i++) ins.run(`T${i}`, `t${i}`);
  raw.exec("COMMIT"); raw.close();
  const big = db.artistPage({ artistId: 777 })!;
  check("350 tracks: 300 are sent and the total still says 350", big.tracks.length === 300 && big.totalTracks === 350, `${big.tracks.length} of ${big.totalTracks}`);
  check("the library was not changed by reading", db.artistPage({ artistId: 1 })!.totalTracks === 7);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}
main();
