// Fills in the record label (and Deezer's genre tags) for tracks that have none.
//
//   npm run labels          fill as much as Deezer's quota allows
//
// Scoring's only signal that knows what the music IS - rather than what it sounds like - is the scene:
// the label a track came out on. Tempo, key, energy and mood cannot tell a disco record from Turkish
// pop at the same BPM; "Apollo" or "Cold Transmission" can. Until this is filled in, that signal is
// blind for almost every search and matching ranks on sound alone.
//
// `npm run grow` does this every night as well; this is the same job on demand, for watching it work.
import "dotenv/config";
import * as db from "../engine/db";
import * as deezer from "../engine/deezer";
import { backfillLabels } from "../engine/discover";

const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const log = (line: string) => console.log(`${stamp()}  ${line}`);

function coverage(label: string): void {
  const s = db.poolStats();
  const pct = s.total ? ((100 * s.withLabel) / s.total).toFixed(1) : "0.0";
  log(`${label}: ${s.withLabel} of ${s.total} tracks have a label (${pct}%), ${s.labelBacklog} still to ask about`);
}

async function main(): Promise<void> {
  coverage("Before");
  let lastLogged = 0;
  const r = await backfillLabels(undefined, undefined, (p) => {
    if (p.albumsAsked - lastLogged >= 50) {
      lastLogged = p.albumsAsked;
      log(`  ... ${p.albumsAsked} albums asked, ${p.tracksLabelled} tracks labelled, ${p.tracksNoLabel} had no label`);
    }
  });
  log(
    `Done: ${r.tracksLabelled} tracks labelled from ${r.albumsAsked} albums` +
      ` (${r.tracksNoLabel} releases have no label, ${r.isrcLookups} looked up by ISRC)`
  );
  if (r.stoppedForQuota) {
    log(`Stopped early - Deezer is rate-limiting (${deezer.quotaCooldownSecondsLeft()}s cooldown). Run it again later, or leave it to the nightly job.`);
  }
  for (const err of r.errors) log(`  error: ${err}`);
  coverage("After");
}

main().then(() => process.exit(0), (e) => { log(`Run failed: ${(e as Error).message}`); process.exit(1); });
