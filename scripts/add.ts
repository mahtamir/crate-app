// Adds artists to the seed list, checking each one against Deezer first.
//
//   npm run add -- "Burial" "Objekt" "Shanti Celeste"
//   npm run add -- "Anetha - Watch us glow"        (a track works too - the artist is taken from it)
//   npm run add -- --now "Burial"                  (grow it immediately instead of waiting for tonight)
//
// Every name is looked up before it is written down, so a typo or a namesake is caught here rather
// than silently seeding the wrong scene at 2am. What gets added goes to data/seeds.txt, which is
// server-local and never touched by a deploy.
//
// Growing an artist means: that artist, plus the ten artists Deezer says sit closest to them, plus
// their catalogs. So one good name is really eleven artists' worth of music.
import fs from "fs";
import path from "path";
import "dotenv/config";
import * as db from "../engine/db";
import * as deezer from "../engine/deezer";
import { growLibraryAroundArtistName } from "../engine/discover";
import { normalize } from "../engine/normalize";

const GROW_NOW = process.argv.includes("--now");
const names = process.argv
  .slice(2)
  .filter((a) => a !== "--" && a !== "--now")
  // "Anetha - Watch us glow" is a track; the artist is the part before the dash.
  .map((a) => a.split(" - ")[0].trim())
  .filter(Boolean);

if (names.length === 0) {
  console.log(`
Usage:  npm run add -- "Artist One" "Artist Two"

  Each name is checked on Deezer before anything is written.
  Add --now to grow the first one straight away instead of waiting for tonight.
`);
  process.exit(1);
}

// The same file grow.ts reads, resolved the same way: an override if one is set, otherwise the
// server-local data/seeds.txt, which a deploy never touches.
const SEEDS = process.env.CRATE_SEEDS_PATH || path.resolve(process.cwd(), "data", "seeds.txt");

function existing(): Set<string> {
  const files = [SEEDS, path.resolve(process.cwd(), "seeds.txt")];
  const out = new Set<string>();
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    for (const l of fs.readFileSync(f, "utf8").split("\n")) {
      const t = l.trim();
      if (t && !t.startsWith("#")) out.add(normalize(t));
    }
  }
  return out;
}

async function main(): Promise<void> {
  const already = existing();
  const toWrite: string[] = [];
  // Every name that resolved to a real artist, whether or not it was new to the list. --now works off
  // this: asking to grow an artist already on the list is the normal case once the list is populated,
  // and the first version did nothing at all in exactly that situation.
  const resolved: string[] = [];
  console.log("");

  for (const name of names) {
    const onList = already.has(normalize(name));
    let artist = null;
    try {
      artist = await deezer.findArtistLoose(name);
    } catch (e) {
      console.log(`  !  ${name.padEnd(28)} Deezer error: ${(e as Error).message}`);
      continue;
    }
    if (!artist) {
      console.log(`  x  ${name.padEnd(28)} not found on Deezer - check the spelling, nothing added`);
      continue;
    }
    resolved.push(artist.name);
    // What the library already holds for them. An artist Crate mostly has is a poor use of a grow -
    // Sarin cost a whole run for 2 new tracks because 225 of his 318 were already stored.
    const have = db.storedForArtist(artist.id);
    const held = have.tracks === 0 ? "nothing yet" : `${have.tracks} tracks here, ${have.playable} playable`;
    if (onList) {
      console.log(
        `  -  ${name.padEnd(28)} already on the list${GROW_NOW ? ", growing it now" : ", skipped"}  ·  ${held}`
      );
      continue;
    }

    // Growth works outward through Deezer's related artists. An artist with none is a dead end: the
    // seed's own catalog still goes in, but there is no scene behind them to pull.
    let related = 0;
    try {
      related = (await deezer.getRelatedArtists(artist.id, 10)).length;
    } catch { /* leave as unknown */ }

    const found = artist.name.toLowerCase() === name.toLowerCase() ? "" : `  (matched "${artist.name}")`;
    const warn = related === 0 ? "  <- Deezer lists NO related artists, so only their own tracks come in" : "";
    console.log(
      `  +  ${name.padEnd(28)} ${String(artist.nb_fan ?? 0).padStart(8)} fans, ${String(artist.nb_album ?? 0).padStart(3)} albums, ` +
        `${String(related).padStart(2)} related  ·  ${held}${found}${warn}`
    );
    toWrite.push(artist.name);
    already.add(normalize(name));
    already.add(normalize(artist.name));
  }

  if (toWrite.length === 0 && !(GROW_NOW && resolved.length > 0)) {
    console.log("\nNothing new to add.\n");
    return;
  }

  if (toWrite.length > 0) {
  fs.mkdirSync(path.dirname(SEEDS), { recursive: true });
  const header = fs.existsSync(SEEDS)
    ? ""
    : "# Artists added from the server with: npm run add -- \"Name\"\n# One per line. The nightly job works down this list.\n";
  const stamp = new Date().toISOString().slice(0, 10);
  fs.appendFileSync(SEEDS, `${header}\n# added ${stamp}\n${toWrite.join("\n")}\n`);

  console.log(`\n${toWrite.length} added to ${SEEDS}`);
  console.log(`The nightly job takes 5 artists a night, so these are in from tonight.`);
  }

  if (GROW_NOW) {
    // Capped: pasting a long list with --now would spend the whole Deezer quota in one go and leave
    // live searches unable to identify anything.
    const now = resolved.slice(0, 3);
    if (now.length < resolved.length) console.log(`\nGrowing the first ${now.length} of ${resolved.length} now - the rest wait for the nightly job.`);
    for (const name of now) {
      console.log(`\nGrowing "${name}" now...`);
      const r = await growLibraryAroundArtistName(name);
      // The whole report, not just the total. "+0 tracks" on its own is unreadable: it cannot say
      // whether the artist was unreachable, whether everything was already stored, or whether the
      // per-artist cap held it back - and all three were guessed at in turn on 2026-10-12 before
      // anyone noticed these numbers were being computed on every run and then dropped.
      if (r.skipped) {
        console.log(`  ${r.skipped}`);
      } else {
        console.log(`  +${r.added} tracks (${r.addedPlayable} playable straight away) from ${r.artistsConfirmed} of ${r.artistsScanned} artists`);
        console.log(
          `  where the rest went: ${r.tracksSeen} tracks seen · ${r.alreadyStored} already stored` +
            ` · ${r.deferred} held back by the per-artist cap · ${r.withoutData} with no data from ReccoBeats`
        );
        if (r.artistsConfirmed === 0) {
          console.log(`  NOTHING WAS IMPORTED because no catalog could be confirmed for this artist. Either Deezer`);
          console.log(`  returns no top tracks for them, or no ReccoBeats artist of that name shares a track title`);
          console.log(`  with Deezer's top 15. Crate needs both to agree before it will store anything.`);
        } else if (r.added === 0) {
          console.log(`  Nothing new: every track Crate could see was already in the library.`);
        } else {
          console.log(`  The rest become playable when tonight's preview job runs.`);
        }
      }
      for (const e of r.errors.slice(0, 3)) console.log(`  error: ${e}`);
    }
  } else if (toWrite.length > 0) {
    console.log(`To start one right now instead:  npm run add -- --now "${toWrite[0]}"`);
  }
  console.log("");
}

main().then(() => process.exit(0), (e) => { console.log(`Failed: ${(e as Error).message}`); process.exit(1); });
