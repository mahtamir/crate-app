// Known-answer test: a saved track keeps its record label, and older saved tracks get it from the library, so a track opened from Saved shows
// the same label badge as every other page. Throwaway database; every answer below is planted.
//   npx tsx scripts/savedlabeltest.ts
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-savedlabel-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const db = await import("../engine/db");
  const saved = await import("../engine/saved");
  const coll = await import("../src/lib/collections");

  const F = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  let n = 0;
  const add = (artist: string, label: string | null) => {
    const i = n++;
    const t = db.saveTrack({ artist, title: `T${i}`, isrc: `SL${String(i).padStart(10, "0")}`, deezerId: 6_000_000 + i, deezerArtistId: 1 + i, reccobeatsId: null, spotifyId: null, previewUrl: "https://cdn.dzcdn.net/p.mp3", coverUrl: null, artistFans: 10, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] }, F, "reccobeats");
    if (label !== null) db.attachRelease(t.id, label, []);
    return t.id;
  };
  const a = add("A", "Minus");
  const b = add("B", "  Warp Records  ");   // padded: comes back trimmed
  const c = add("C", null);                  // no label at all
  const d = add("D", "   ");                 // blank label: no label

  // --- the library lookup ---
  const m = db.labelsByTrackIds([a, b, c, d, 999999, 0, -5, a]);
  check("labelsByTrackIds: known labels, trimmed", m.get(a) === "Minus" && m.get(b) === "Warp Records", JSON.stringify([...m]));
  check("labelsByTrackIds: no label, blank label, unknown id and non-positive ids are left out", !m.has(c) && !m.has(d) && !m.has(999999) && m.size === 2);
  check("labelsByTrackIds: empty in, empty out", db.labelsByTrackIds([]).size === 0);

  // --- the server's saved snapshot keeps the label ---
  const item = saved.cleanItem({ id: `db-${a}`, artist: "A", title: "T0", bpm: 125, label: "Minus", extra: "dropped" });
  check("cleanItem keeps label and drops unknown fields", !!item && item.label === "Minus" && !("extra" in item));
  check("cleanItem caps a huge label at 600 characters", (saved.cleanItem({ id: "x", artist: "A", title: "T", bpm: 1, label: "L".repeat(5000) })?.label as string).length === 600);
  check("cleanItem: no label stays absent", !("label" in (saved.cleanItem({ id: "x", artist: "A", title: "T", bpm: 1 }) as object)));

  // --- older snapshots get the label on the way out ---
  const list = [
    { id: `db-${a}`, artist: "A", title: "T0" },                      // no label saved: filled from the library
    { id: `db-${b}`, artist: "B", title: "T1", label: "My Own" },     // has one: never replaced
    { id: `db-${c}`, artist: "C", title: "T2" },                      // library has none: stays without
    { id: "seed-track-reference", artist: "S", title: "Seed" },       // not a library id: untouched
    { id: "someone-else-7", artist: "X", title: "Y" },
  ];
  const filled = saved.fillLabels(list, db.labelsByTrackIds);
  check("fillLabels fills the missing label", (filled[0] as any).label === "Minus");
  check("fillLabels never replaces a label the snapshot already has", (filled[1] as any).label === "My Own");
  check("fillLabels leaves alone what the library has no label for, and ids that are not library ids", !("label" in filled[2]) && !("label" in filled[3]) && !("label" in filled[4]));
  check("fillLabels does not change the input list", !("label" in list[0]));
  const nothing = [{ id: `db-${a}`, artist: "A", title: "T", label: "Minus" }];
  check("fillLabels with nothing to fill returns the same list and asks the library nothing", saved.fillLabels(nothing, () => { throw new Error("must not be asked"); }) === nothing);

  // --- the app's side: a saved track opens with its label ---
  const track = { id: "db-1", artist: "A", title: "T", bpm: 125, label: "  Minus ", coverArt: null, previewUrl: null } as any;
  const snap = coll.trackToSavedItem(track);
  check("a saved snapshot keeps the (trimmed) label", snap?.label === "Minus", JSON.stringify(snap?.label));
  check("opening a saved track gives the label back", coll.savedItemToTrack(snap!).label === "Minus");
  check("a track with no label saves without one and opens with an empty label", coll.trackToSavedItem({ ...track, label: "" })?.label === undefined && coll.savedItemToTrack(coll.trackToSavedItem({ ...track, label: undefined })!).label === "");

  console.log(failed ? `\n${failed} FAILED` : "\nAll saved-label checks passed.");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
