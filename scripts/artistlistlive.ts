// Asks REAL Deezer for one artist's list, the way the search screen and the artist profile will (CRATE_ARTIST_CATALOGUE=1), and reports:
// how many Deezer calls it cost and how long it took, that the second open costs none (kept list), and - against THIS machine's library - that the
// search list and the profile come out with the same number of songs. Read-only. Run it ON THE SERVER to see real numbers:
//   npx tsx scripts/artistlistlive.ts "Artist Name"
import fs from "fs";
import os from "os";
import path from "path";

const name = process.argv.slice(2).join(" ").trim();
if (!name) { console.log('Usage: npx tsx scripts/artistlistlive.ts "Artist Name"'); process.exit(1); }
if (!process.env.CRATE_DB_PATH && !fs.existsSync(path.resolve(process.cwd(), "data", "crate.sqlite"))) process.env.CRATE_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "crate-live-")), "t.sqlite");

async function main() {
  let calls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((...a: Parameters<typeof fetch>) => { if (String(a[0]).includes("api.deezer.com")) calls++; return realFetch(...a); }) as typeof fetch;
  const deezer = await import("../engine/deezer");
  const al = await import("../engine/artistList");
  const db = await import("../engine/db");

  const options = await deezer.findArtistOptions(name);
  calls = 0;
  if (options.length === 0) { console.log(`Deezer knows no artist called "${name}".`); process.exit(0); }
  const artist = options[0];
  console.log(`Artist: ${artist.name} (Deezer id ${artist.id})${options.length > 1 ? `, ${options.length - 1} other artist(s) share the name` : ""}`);

  const t0 = Date.now();
  const first = await al.catalogueFor(artist.id, artist.name, 0);
  const firstMs = Date.now() - t0, firstCalls = calls;
  calls = 0; const t1 = Date.now();
  const again = await al.catalogueFor(artist.id, artist.name, 0);
  console.log(`First open : ${first.rows.length} songs from Deezer, ${firstCalls} Deezer calls, ${firstMs} ms, older releases exist: ${first.hasMore}`);
  console.log(`Second open: ${again.rows.length} songs, ${calls} Deezer calls, ${Date.now() - t1} ms (${again.fromCache ? "answered from the kept list" : "NOT kept"})`);
  if (first.hasMore) {
    calls = 0; const t2 = Date.now();
    const older = await al.catalogueFor(artist.id, artist.name, 10);
    console.log(`Older releases (next 10 albums): ${older.rows.length} more songs, ${calls} Deezer calls, ${Date.now() - t2} ms`);
  }

  const library = db.artistPage({ name: artist.name })?.tracks ?? [];
  const m = al.matchLibrary(first.rows, library, db.findByDeezerId);
  const searchCount = first.rows.length + m.extras.length;
  const profileCount = library.length + m.added.length + m.notYet.length;
  console.log(`This library holds ${library.length} playable song(s) by them.`);
  console.log(`Search list : ${searchCount} songs (${first.rows.length} from Deezer + ${m.extras.length} only in Crate)`);
  console.log(`Profile     : ${profileCount} songs (${library.length + m.added.length} analysed + ${m.notYet.length} not analysed yet)`);
  console.log(searchCount === profileCount ? "SAME NUMBER on both screens." : "DIFFERENT - this should never happen; send this output.");
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
