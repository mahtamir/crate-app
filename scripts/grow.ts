// The nightly pool grower.
//
// Searching only ever grows the library in the shape of what testers search for, which is how the
// pool ended up a thousand tracks from twenty-five artists - one scene, deep. This reads a plain
// list of artists (data/seeds.txt, the only file anyone edits) and grows the library around the
// scenes nobody searched for.
//
// Run it by hand to watch it work:    npm run grow
// Or leave it to cron, twice a day, outside when testers are actually awake (2026-11-16: testers
// are active roughly midnight-4am, so this runs at 5am and again at noon):
//     17 5,12 * * *  cd ~/Crate && npm run grow >> ~/grow.log 2>&1
// Whatever the real crontab says is the real schedule - check it with `crontab -l` on the server
// rather than trusting this comment, which is exactly the kind of thing that goes stale.
//
// `npm run previews` is the same job with the growing switched off, for when the library already
// holds more tracks than it can play. A track stored without a preview clip is invisible to
// matching, so a big unplayable backlog makes the pool smaller than its track count suggests, and
// clearing it is worth far more than adding to it.
//
// It is deliberately slow and small. Deezer's quota is shared with live searches, so a run that
// gobbles it would break the app for a tester mid-dig - which is why this belongs outside the hours
// testers are actually on, pauses between artists, stops the moment Deezer complains, and never
// does more than MAX_SEEDS a night.
import fs from "fs";
import path from "path";
import "dotenv/config";
import * as db from "../engine/db";
import * as deezer from "../engine/deezer";
import { backfillLabels, backfillPreviews, growLibraryAroundArtistName } from "../engine/discover";

// The list that ships with the code, and a server-only override. data/ is not in git (the live
// database lives there), so a list edited straight on the server goes in data/seeds.txt and is never
// touched by a deploy; otherwise the tracked seeds.txt is used.
function seedsPath(): string {
  if (process.env.CRATE_SEEDS_PATH) return process.env.CRATE_SEEDS_PATH;
  const serverLocal = path.resolve(process.cwd(), "data", "seeds.txt");
  return fs.existsSync(serverLocal) ? serverLocal : path.resolve(process.cwd(), "seeds.txt");
}
/**
 * Artists per run - deliberately small, and NOT limited by time. One artist measured at ~5 seconds
 * but added 146 tracks of which only 32 arrived playable: the other 114 need a preview clip fetched
 * from Deezer before matching can see them at all. Preview backfill is capped by Deezer's quota, so
 * the honest limit is how many unplayable tracks a night can be made playable, not how fast artists
 * can be scanned. Five artists is roughly 550 new tracks and ~450 previews to fetch, which a night
 * can clear. Twenty would add a pile that never clears and the pool would grow while the matchable
 * part of it stood still.
 */
const MAX_SEEDS = Number(process.env.CRATE_GROW_MAX_SEEDS || 5);
/** Breathing room between artists, so this never looks like a hammering to Deezer. */
const PAUSE_MS = Number(process.env.CRATE_GROW_PAUSE_MS || 3000);
/**
 * A related artist (or the seed itself) over this many Deezer fans is never pulled in - this is what
 * keeps growth from wandering into mainstream pop just because Deezer's "similar artists" said so.
 * A name typed into seeds.txt by hand is exempt from the genre blocklist but NOT from this: a scene
 * artist that blew up past this number is still too big for what Crate is for. Unset (0) disables it.
 */
const MAX_FANS = Number(process.env.CRATE_GROW_MAX_FANS || 50_000);
/**
 * Preview batches to clear. Each is 8 tracks, and Deezer's quota stops the run long before this
 * ceiling is reached - it is here only so a run cannot loop forever. Set high on purpose: the
 * backlog is tens of thousands of tracks, and a run that gives up early just leaves them locked.
 */
const BACKFILL_ROUNDS = Number(process.env.CRATE_GROW_BACKFILL_ROUNDS || 500);
/** Related-artist lookups: one small call each, taken in batches of ten until none are left. */
const RELATED_ROUNDS = Number(process.env.CRATE_GROW_RELATED_ROUNDS || 400);
const RELATED_PER_ARTIST = 25;
const RELATED_PAUSE_MS = Number(process.env.CRATE_GROW_RELATED_PAUSE_MS || 250);
/** Shorter than the pause between artists: a preview is one small call, and quota is the real brake. */
const BACKFILL_PAUSE_MS = Number(process.env.CRATE_GROW_BACKFILL_PAUSE_MS || 1000);

/**
 * Only one run at a time. Cron fires this twice a day and a run can take 10-20 minutes depending on
 * backlog size, so normally they never meet - but a slow run still running when the next one fires
 * would have two processes asking Deezer about the same tracks, spending twice the quota for one
 * result. The lock is a file holding the process id;
 * a stale one (the process is gone, or it is older than the longest sane run) is taken over, so a
 * crashed run cannot block every run after it.
 */
const LOCK_PATH = path.resolve(process.cwd(), "data", "grow.lock");
const LOCK_STALE_MS = 60 * 60 * 1000;

function takeLock(): boolean {
  try {
    const raw = fs.existsSync(LOCK_PATH) ? fs.readFileSync(LOCK_PATH, "utf8") : "";
    const held = Number(raw.trim());
    if (held && held !== process.pid) {
      let alive = false;
      try { process.kill(held, 0); alive = true; } catch { alive = false; }
      const age = Date.now() - fs.statSync(LOCK_PATH).mtimeMs;
      if (alive && age < LOCK_STALE_MS) return false;
    }
    fs.mkdirSync(path.dirname(LOCK_PATH), { recursive: true });
    fs.writeFileSync(LOCK_PATH, String(process.pid));
    return true;
  } catch {
    return true; // never let a lock problem stop the actual work
  }
}

function releaseLock(): void {
  try {
    if (fs.existsSync(LOCK_PATH) && fs.readFileSync(LOCK_PATH, "utf8").trim() === String(process.pid)) {
      fs.unlinkSync(LOCK_PATH);
    }
  } catch { /* nothing to release */ }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const log = (line: string) => console.log(`${stamp()}  ${line}`);

/** Artist names from the seed list: one per line, # starts a note, blanks ignored. */
function readSeeds(file: string): string[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
}

function shapeLine(label: string): string {
  const s = db.libraryShape();
  const band = s.tracks ? ((100 * s.inCoreTempoBand) / s.tracks).toFixed(1) : "0.0";
  return `${label}: ${s.tracks} tracks, ${s.artists} artists, ${band}% at 115-135 BPM`;
}

async function main(): Promise<void> {
  if (!takeLock()) {
    log("Another run is already working - leaving it to finish.");
    return;
  }
  const file = seedsPath();
  const seeds = readSeeds(file);
  if (seeds.length === 0) {
    log(`No artists in ${file} - add some names, one per line, and run this again.`);
    return;
  }

  log(shapeLine("Before"));
  log(`${seeds.length} artists in the list, taking up to ${MAX_SEEDS} this run`);

  let grown = 0;
  let skipped = 0;
  let addedTotal = 0;

  for (const name of seeds) {
    if (grown >= MAX_SEEDS) {
      log(`Stopping at ${MAX_SEEDS} artists - the rest of the list waits for tomorrow`);
      break;
    }
    if (deezer.isQuotaExhausted()) {
      log(`Deezer quota is spent (${deezer.quotaCooldownSecondsLeft()}s cooldown) - stopping so searches keep working`);
      break;
    }

    try {
      // neighbourMaxFans, not maxFans: a name on this list was typed by hand, which is its own
      // vetting - only the Deezer "related artists" pulled in around it are capped and genre-checked.
      const r = await growLibraryAroundArtistName(name, { neighbourMaxFans: MAX_FANS || undefined });
      if (r.skipped) {
        skipped++;
        log(`- ${name}: ${r.skipped}`);
      } else {
        grown++;
        addedTotal += r.added;
        log(
          `+ ${name}: ${r.added} added (${r.addedPlayable} playable) from ${r.artistsConfirmed}/${r.artistsScanned} artists` +
            // Where the rest went: songs ReccoBeats listed, how many we already had, how many the per-artist
            // cap held back, how many had no audio data. Added only to make a low "added" count explainable.
            ` [saw ${r.tracksSeen}, already stored ${r.alreadyStored}, held back ${r.deferred}, no data ${r.withoutData}]` +
            (r.genreRejected ? `, ${r.genreRejected} related skipped (off-brand genre)` : "") +
            (r.errors.length ? ` [${r.errors.length} errors: ${r.errors[0]}]` : "")
        );
      }
    } catch (e) {
      log(`! ${name}: ${(e as Error).message}`);
    }

    await sleep(PAUSE_MS);
  }

  log(`Grown: ${grown} artists, ${skipped} skipped, ${addedTotal} tracks added`);

  // Most of what growth adds arrives without a preview clip, and matching skips those entirely, so
  // adding tracks without this would grow the library and not the matchable part of it. In the app
  // this backfill only runs eight at a time behind a live search, which ties it to how much testers
  // happen to search that day. At 4am nobody is waiting and the quota is untouched, so this is the
  // right moment to clear the backlog properly.
  let attached = 0;
  let attempted = 0;
  let unavailable = 0;
  const waiting = db.previewBacklog();
  if (waiting > 0) log(`Previews: ${waiting} tracks have never been asked about - starting`);
  for (let round = 0; round < BACKFILL_ROUNDS; round++) {
    const pv = await backfillPreviews();
    attempted += pv.attempted;
    attached += pv.attached;
    unavailable += pv.unavailable + pv.mismatched;
    if (pv.stoppedForQuota) {
      log(`Previews: Deezer is rate-limiting, stopping here. ${attached} unlocked this run.`);
      break;
    }
    if (pv.attempted === 0) break;
    // Printed as it goes: a silent run looks frozen, and this one can work for twenty minutes. The
    // first version printed nothing until the end, which read as "it did nothing" and was believed.
    if (attempted % 80 === 0) log(`  ... ${attached} unlocked, ${unavailable} had no clip, ${attempted} asked so far`);
    await sleep(BACKFILL_PAUSE_MS);
  }
  if (attempted > 0) {
    log(`Previews: ${attached} tracks unlocked, ${unavailable} had no clip on Deezer, ${attempted} asked`);
    log(`Previews: ${db.previewBacklog()} still waiting - run it again, or leave it to cron`);
  }

  // Labels: the one thing scoring has that knows what the music IS rather than what it sounds like.
  // Tempo, energy and mood cannot tell a disco record from Turkish pop at the same BPM; "Cold
  // Transmission" or "Apollo" can. It rode along with live searches six tracks at a time and never got
  // anywhere, so it runs here instead - per album, which is where a label actually lives.
  const labelsBefore = db.poolStats().withLabel;
  const labelBacklog = db.poolStats().labelBacklog;
  if (labelBacklog > 0) log(`Labels: ${labelBacklog} tracks have no label yet - starting`);
  let lastLogged = 0;
  const labels = await backfillLabels(undefined, undefined, (r) => {
    if (r.albumsAsked - lastLogged >= 100) {
      lastLogged = r.albumsAsked;
      log(`  ... ${r.albumsAsked} albums asked, ${r.tracksLabelled} tracks labelled, ${r.tracksNoLabel} had no label`);
    }
  });
  if (labels.albumsAsked > 0 || labels.isrcLookups > 0) {
    log(
      `Labels: ${labels.tracksLabelled} tracks labelled from ${labels.albumsAsked} albums` +
        ` (${labels.tracksNoLabel} releases have no label, ${labels.isrcLookups} looked up by ISRC)` +
        (labels.stoppedForQuota ? " - stopped early, Deezer is rate-limiting" : "")
    );
    const after = db.poolStats();
    const pct = after.total ? ((100 * after.withLabel) / after.total).toFixed(1) : "0.0";
    log(`Labels: coverage ${labelsBefore} -> ${after.withLabel} of ${after.total} tracks (${pct}%), ${after.labelBacklog} still to do`);
    for (const err of labels.errors) log(`  label error: ${err}`);
  }

  // Related artists: who Deezer says sits beside whom, so ranking can lift a track whose artist the
  // seed's own listeners also play. One small call per artist, oldest question first, so it fills
  // itself in over a night or two and then only has new artists to do. It stops the moment Deezer
  // pushes back, like the previews above, and an artist that errors is left unasked to be retried.
  const coverage0 = db.relatedCoverage();
  if (coverage0.artists - coverage0.asked > 0) {
    log(`Related artists: ${coverage0.artists - coverage0.asked} of ${coverage0.artists} artists not asked yet - starting`);
  }
  let relatedDone = 0;
  let relatedFound = 0;
  for (let round = 0; round < RELATED_ROUNDS; round++) {
    if (deezer.isQuotaExhausted()) {
      log(`Related artists: Deezer is rate-limiting, stopping here. ${relatedDone} asked this run.`);
      break;
    }
    const batch = db.relatedBacklog(10);
    if (batch.length === 0) break;
    for (const id of batch) {
      if (deezer.isQuotaExhausted()) break;
      try {
        const rel = await deezer.getRelatedArtists(id, RELATED_PER_ARTIST);
        db.saveRelated(id, rel.map((a) => a.id));
        relatedDone++;
        if (rel.length > 0) relatedFound++;
      } catch {
        // Left unasked so the next run retries it.
      }
      await sleep(RELATED_PAUSE_MS);
    }
    if (relatedDone > 0 && relatedDone % 100 === 0) {
      log(`  ... ${relatedDone} asked, ${relatedFound} had related artists`);
    }
  }
  if (relatedDone > 0) {
    const c = db.relatedCoverage();
    log(`Related artists: ${relatedDone} asked this run, ${relatedFound} had some. Now ${c.asked} of ${c.artists} covered, ${c.withRelations} with links.`);
  }

  log(shapeLine("After"));
}

main().then(
  () => {
    releaseLock();
    process.exit(0);
  },
  (e) => {
    releaseLock();
    log(`Run failed: ${(e as Error).message}`);
    process.exit(1);
  }
);
