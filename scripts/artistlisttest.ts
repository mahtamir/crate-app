// Known-answer test for the shared artist list (engine/artistList.ts, engine/db.ts artistPage). No network, throwaway database; every answer is planted.
//   npx tsx scripts/artistlisttest.ts
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-artistlist-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const al = await import("../engine/artistList");
  const db = await import("../engine/db");

  // ---------- the keep-for-a-while store ----------
  let now = 1_000;
  const c = new al.TtlCache<number>(100, 2, () => now);
  c.set("a", 1); check("kept value comes back", c.get("a") === 1);
  now += 99; check("still there just before it runs out", c.get("a") === 1);
  now += 1; check("gone once its time is up", c.get("a") === undefined);
  c.set("x", 1); c.set("y", 2); c.set("z", 3);
  check("over the limit the OLDEST goes first", c.get("x") === undefined && c.get("y") === 2 && c.get("z") === 3, `size ${c.size}`);

  // ---------- sorting Deezer's list against what Crate holds ----------
  const row = (id: number, title: string) => ({ deezerId: id, title, artists: ["Cali Test"], queryArtist: "Cali Test", album: "Album", year: "2026", released: "2026-01-01", cover: null, preview: "https://cdn/x.mp3" });
  const rows = Array.from({ length: 31 }, (_, i) => row(i + 1, `T${i + 1}`));
  const F = { bpm: 130, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  let n = 0;
  const mk = (artist: string, title: string, deezerId: number, deezerArtistId: number, preview: string | null = "https://cdn.dzcdn.net/p.mp3") =>
    db.saveTrack({ artist, title, isrc: `AL${String(n++).padStart(10, "0")}`, deezerId, deezerArtistId, reccobeatsId: null, spotifyId: null, previewUrl: preview, coverUrl: null, artistFans: 11, durationSec: 30, releaseDate: "2026-01-01", albumTitle: "Album", albumId: null, label: null, genres: [] }, F, "reccobeats");
  const L1 = mk("Cali Test", "T1", 1, 555);              // same Deezer id as row 1
  const L2 = mk("Cali Test", "T2", 9002, 555);           // same TITLE as row 2, different id (single vs album)
  const L4 = mk("Cali Test", "Zeta (Library Only)", 9004, 555);  // Deezer's list does not show it
  const L3 = mk("Someone Else, Cali Test", "T3", 3, 777);  // same id as row 3, but filed under another credit
  const lookup = (id: number) => (id === 3 ? db.findByDeezerId(3) : null);
  const library = [L1, L2, L4];
  const m = al.matchLibrary(rows, library, lookup);
  check("31 rows: 3 are in Crate (by id, by title, by lookup) so 28 are 'not analysed yet'", m.notYet.length === 28 && !m.notYet.some((r) => [1, 2, 3].includes(r.deezerId)), `${m.notYet.length} not analysed`);
  check("a song found by lookup under another credit joins the artist's tracks", m.added.length === 1 && m.added[0].id === L3.id);
  check("a library song Deezer does not list stays on the list", m.extras.length === 1 && m.extras[0].id === L4.id);
  const searchCount = rows.length + m.extras.length;
  const profileCount = library.length + m.added.length + m.notYet.length;
  check("THE POINT: the search list and the profile have the SAME number of songs", searchCount === profileCount && searchCount === 32, `search ${searchCount}, profile ${profileCount}`);
  const noClip = mk("Cali Test", "T5 hidden", 5, 555, null);   // known to Crate but with no play clip
  const m2 = al.matchLibrary(rows, library, (id) => (id === 5 ? db.findByDeezerId(5) : null));
  check("a song Crate holds WITHOUT a play clip is still offered as 'not analysed yet'", m2.notYet.some((r) => r.deezerId === 5) && m2.added.length === 0, `${m2.notYet.length} not analysed`);
  check("with nothing in the library every row is 'not analysed yet'", al.matchLibrary(rows, [], () => null).notYet.length === 31);

  // ---------- older pages must not repeat songs an earlier page showed ----------
  const early = [row(1, "Harder, Better, Faster"), row(2, "Aventurine")];
  const later = [row(1, "Whatever Title"), row(77, "Harder, Better, Faster"), row(78, "Brand New"), row(79, "aventurine")];
  const kept = al.withoutSeen(later, early);
  check("older page: same id dropped, same title under another id dropped, new song kept", kept.length === 1 && kept[0].deezerId === 78, `kept ${JSON.stringify(kept.map((r) => r.title))}`);
  check("older page: nothing earlier -> nothing dropped", al.withoutSeen(later, []).length === 4);

  // ---------- which Deezer profile is the artist's own ----------
  const page = db.artistPage({ name: "Cali Test" });
  check("the artist's own Deezer profile is found (555, not the co-credit's 777)", page?.deezerArtistId === 555, `got ${page?.deezerArtistId}`);
  mk("Only Cobbled, Lone Guest", "Solo", 9100, 888);
  check("CONTROL: an artist with no profile of their own gets none (nothing is guessed)", db.artistPage({ name: "Lone Guest" })?.deezerArtistId === null, `got ${db.artistPage({ name: "Lone Guest" })?.deezerArtistId}`);

  // ---------- asking Deezer, keeping the answer ----------
  const store = () => new al.TtlCache<{ rows: any[]; hasMore: boolean }>(1000, 10);
  const mkItem = (i: number) => ({ track: { id: i, title: `T${i}`, duration: 30, preview: "p", artist: { id: 1, name: "Cali Test" }, album: { title: "A" } }, artists: ["Cali Test"], album: "A", year: "2026", released: "2026-01-01", cover: null });
  let asked = 0;
  const okFetch = async () => { asked++; await new Promise((r) => setTimeout(r, 20)); return { tracks: [mkItem(1), mkItem(2)] as any, hasMore: true, complete: true }; };
  let st = store();
  const a1 = await al.catalogueFor(1, "Cali Test", 0, okFetch as any, st, () => false);
  const a2 = await al.catalogueFor(1, "Cali Test", 0, okFetch as any, st, () => false);
  check("first open asks Deezer once; the second is answered from the kept list", asked === 1 && !a1.fromCache && a2.fromCache && a2.rows.length === 2 && a2.hasMore, `asked ${asked}`);
  asked = 0; st = store();
  await Promise.all([al.catalogueFor(2, "Cali Test", 0, okFetch as any, st, () => false), al.catalogueFor(2, "Cali Test", 0, okFetch as any, st, () => false), al.catalogueFor(2, "Cali Test", 0, okFetch as any, st, () => false)]);
  check("three people opening the same artist at once cost ONE ask", asked === 1, `asked ${asked}`);
  asked = 0; st = store();
  await al.catalogueFor(3, "Cali Test", 0, okFetch as any, st, () => false);
  await al.catalogueFor(3, "Cali Test", 10, okFetch as any, st, () => false);
  check("older releases (page 2) are a separate ask", asked === 2, `asked ${asked}`);
  asked = 0; st = store();
  const partial = async () => { asked++; return { tracks: [mkItem(1)] as any, hasMore: false, complete: false }; };
  await al.catalogueFor(4, "Cali Test", 0, partial as any, st, () => false); await al.catalogueFor(4, "Cali Test", 0, partial as any, st, () => false);
  check("an INCOMPLETE answer is not kept (asked again next time)", asked === 2 && st.size === 0, `asked ${asked}, kept ${st.size}`);
  asked = 0; st = store();
  const empty = async () => { asked++; return { tracks: [] as any, hasMore: false, complete: true }; };
  await al.catalogueFor(5, "Cali Test", 0, empty as any, st, () => false); await al.catalogueFor(5, "Cali Test", 0, empty as any, st, () => false);
  check("an EMPTY answer is not kept either", asked === 2 && st.size === 0);
  st = store(); asked = 0;
  let threw = false; try { await al.catalogueFor(6, "Cali Test", 0, okFetch as any, st, () => true); } catch (e) { threw = e instanceof al.CatalogueBusy; }
  check("while Deezer is refusing calls: no ask is made and the caller is told 'busy'", threw && asked === 0);
  let flip = false; threw = false;
  const refusedMidway = async () => { asked++; flip = true; return { tracks: [mkItem(1)] as any, hasMore: false, complete: true }; };
  try { await al.catalogueFor(7, "Cali Test", 0, refusedMidway as any, st, () => flip); } catch (e) { threw = e instanceof al.CatalogueBusy; }
  check("a refusal that lands halfway is reported busy and NOT kept", threw && st.size === 0, `kept ${st.size}`);

  console.log(failed ? `\n${failed} FAILED` : "\nAll shared-list checks passed.");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
