// Asks MusicBrainz what each artist in the library plays, and writes it down.
//
//   npm run tags            every artist not asked yet
//   npm run tags -- 200     stop after 200, to try it out first
//
// Why: Deezer leaves the genre blank on about a third of the library, and the genre guard cannot
// refuse a track it knows nothing about. That is how Drowning Pool - nu-metal, no genre on Deezer -
// reached #3 on a dark wave search. MusicBrainz knows them, and knows I Hate Models is techno.
//
// This is a ONE-OFF, not a nightly job. Artists do not change genre. Run it again only after the
// library has grown enough to be worth another pass; it skips everyone already asked, so a second
// run is cheap and safe.
//
// MusicBrainz asks for one request a second and nothing else. It is a different service from
// Deezer, so this does not touch the quota a tester's search needs - it can run at any hour.
import "dotenv/config";
import * as db from "../engine/db";
import { artistTags } from "../engine/musicbrainz";

const LIMIT = Number(process.argv.find((a) => /^\d+$/.test(a)) || 100000);
const PAUSE_MS = Number(process.env.CRATE_MB_PAUSE_MS || 1100); // their rule is 1/sec; 1.1s is polite
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const log = (line: string) => console.log(`${stamp()}  ${line}`);

async function main(): Promise<void> {
  const before = db.artistTagCoverage();
  const todo = db.artistsNeedingTags(LIMIT);
  log(`${before.artistsPlayable} artists with playable tracks, ${before.asked} already asked`);
  if (todo.length === 0) {
    log("Nothing left to ask - every artist has been looked up.");
    return;
  }
  const mins = Math.ceil((todo.length * PAUSE_MS) / 60000);
  log(`Asking MusicBrainz about ${todo.length} of them - roughly ${mins} minute${mins === 1 ? "" : "s"}`);

  let found = 0;
  let blank = 0;
  let failed = 0;
  for (let i = 0; i < todo.length; i++) {
    const name = todo[i];
    try {
      const hit = await artistTags(name);
      // A null hit is still recorded, with no tags: "asked, nothing there". Without that the next
      // run would ask about the same unknown artists forever and never reach the rest.
      db.saveArtistTags(name, hit?.tags ?? []);
      if (hit && hit.tags.length > 0) found++;
      else blank++;
    } catch (e) {
      failed++;
      if (failed <= 3) log(`  ! ${name}: ${(e as Error).message}`);
      // Their rate limiter answers 503. Backing off rather than hammering is the whole etiquette.
      if (/rate-limit/i.test((e as Error).message)) await sleep(5000);
    }
    if ((i + 1) % 100 === 0) log(`   ... ${i + 1} asked, ${found} tagged, ${blank} had nothing, ${failed} errors`);
    await sleep(PAUSE_MS);
  }

  db.forgetArtistTags();
  const after = db.artistTagCoverage();
  log(`Done: ${found} artists tagged, ${blank} had nothing on MusicBrainz, ${failed} errors`);
  log(`Coverage: ${after.withTags} of ${after.artistsPlayable} artists now carry tags`);
  log(`The genre guard uses these wherever Deezer left the genre blank. Nothing else changes.`);
}

main().then(() => process.exit(0), (e) => { console.log(`Failed: ${(e as Error).message}`); process.exit(1); });
