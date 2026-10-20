// Is it the pool, or the ranking? The same seed, matched against the library as it was before a
// cutoff day and as it is today, shown as two pages in random order so neither is known.
//
//   npm run poolcompare                         the default seeds, cutoff 2026-10-06
//   npm run poolcompare -- --cutoff 2026-10-09 "Artist - Title" "Artist - Title"
//   npm run poolcompare -- --reveal             print the key under the pages instead of in a file
//
// How to use it: for each seed, read Page A and Page B (names, BPM, label, and a Deezer link to
// hear any track) and say which page is more RELATED to the seed - same scene, same feeling - or
// "same" if you cannot tell. Then show the key and count.
//
// THE BAR, FIXED BEFORE ANYONE LOOKED (2026-10-20): the older pool must win on at least 7 of 8
// seeds where a page was chosen (about 1 time in 29 by luck). 6 of 8 is a lean, not a pass.
// Pages that are identical, and "same" answers, are left out of the count. Ask a second DJ for
// their own pass; their answers are never merged with anyone else's.
//
// What it does NOT prove: the older pool is rebuilt from `analyzed_at`, so it is a close replay,
// not an exact one (see CRATE_POOL_CUTOFF in engine/match.ts for the gaps). A clear win for the
// older pool says "the newer tracks hurt"; it does not say which of them, or why.
//
// Safety: read-only. It opens the database read-only first and refuses a missing or small one,
// because importing engine/db.ts would otherwise create an empty file. The only thing it writes
// is the key file in /tmp. It sets CRATE_POOL_CUTOFF inside its own process only.
//
// Known-answer control, run before anything is shown: with a cutoff far in the future the "older"
// page must equal today's page exactly. If it does not, the tool stops.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { randomInt } from "crypto";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_TRACKS = Number(process.env.CRATE_MIN_TRACKS || 10_000);
const PAGE = 16;

const DEFAULT_SEEDS = [
  "Ignez - Euphoria",
  "Fred again.. - I Luv U",
  "Finit - Andy Bros remix",
  "Carl Finlow - Anomaly",
  "SDH - No Miracles",
  "James Shinra - Spinet",
  "100hz - The Field",
  "Bloodtone - Axiom",
];

function parseArgs(argv: string[]) {
  let cutoff = "2026-10-06";
  let reveal = false;
  let keyFile = "/tmp/poolcompare-key.txt";
  const seeds: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--cutoff") cutoff = argv[++i] ?? "";
    else if (argv[i] === "--reveal") reveal = true;
    else if (argv[i] === "--key") keyFile = argv[++i] ?? keyFile;
    else seeds.push(argv[i]);
  }
  return { cutoff, reveal, keyFile, seeds: seeds.length ? seeds : DEFAULT_SEEDS };
}

async function main() {
  const { cutoff, reveal, keyFile, seeds } = parseArgs(process.argv.slice(2));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) {
    console.error(`--cutoff must be a date like 2026-10-06 (got "${cutoff}"). Nothing was run.`);
    process.exit(1);
  }
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the file to read.`);
    process.exit(1);
  }
  const probe = new DatabaseSync(DB_PATH, { readOnly: true });
  const playable = (probe.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''").get() as { n: number }).n;
  const before = (probe.prepare("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != '' AND analyzed_at < ?").get(cutoff) as { n: number }).n;
  probe.close();
  if (playable < MIN_TRACKS) {
    console.error(`${DB_PATH} holds only ${playable} playable tracks (needs ${MIN_TRACKS}). Refusing: this is not the live library.`);
    process.exit(1);
  }

  const db = await import("../engine/db");
  const { findMatches, tempoWindow } = await import("../engine/match");
  type Match = ReturnType<typeof findMatches>[number];

  const pageAt = (seed: Parameters<typeof findMatches>[0], at: string | null): Match[] => {
    if (at) process.env.CRATE_POOL_CUTOFF = at;
    else delete process.env.CRATE_POOL_CUTOFF;
    try {
      return findMatches(seed, "match", "balanced", PAGE);
    } finally {
      delete process.env.CRATE_POOL_CUTOFF;
    }
  };
  const ids = (p: Match[]) => p.map((m) => m.track.id).join(",");

  console.log(`\nPOOL COMPARE  -  library ${playable} playable tracks, ${before} (${Math.round((100 * before) / playable)}%) stored before ${cutoff}.`);
  console.log(`Bar, fixed before looking: the OLDER pool must win on at least 7 of 8 chosen seeds. 6 of 8 is a lean, not a pass.`);
  // The live app runs with the genre guard on (set in its .env). A run without it shows pages no tester sees.
  console.log(process.env.CRATE_GENRE_GUARD
    ? `Genre guard: ON (as on the live app).\n`
    : `Genre guard: OFF  <-- the live app runs it ON. These pages are NOT what testers see. Run again with DOTENV_CONFIG_PATH=/root/Crate/.env in front.\n`);

  // Known-answer control: a cutoff after everything must change nothing.
  const probeSeed = seeds.map((q) => db.findByQuery(q)).find((s) => s);
  if (!probeSeed) {
    console.error("None of the seeds were found in this library, so the control could not run. Stopping.");
    process.exit(1);
  }
  if (ids(pageAt(probeSeed, "9999-12-31")) !== ids(pageAt(probeSeed, null))) {
    console.error("CONTROL FAILED: a cutoff in the far future changed the page. The tool is not trustworthy. Stopping.");
    process.exit(1);
  }
  console.log("Control passed: a cutoff after everything gives today's page exactly.\n");

  const key: string[] = [`KEY  (cutoff ${cutoff}; "older" = the library as stored before that day)\n`];
  let totalNowNew = 0, totalNowShown = 0, baseNewSum = 0, baseCount = 0;
  const letters: string[] = [];
  let shown = 0;

  for (const q of seeds) {
    const seed = db.findByQuery(q);
    if (!seed || !seed.previewUrl) {
      console.log(`--- ${q}\n    not found in this library (or has no clip) - skipped\n`);
      key.push(`${q}: not found, skipped`);
      continue;
    }
    const now = pageAt(seed, null);
    const old = pageAt(seed, cutoff);
    const label = `${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM)`;
    const same = ids(now) === ids(old);
    const flip = randomInt(2) === 1;                       // true: A is today's page
    const A = flip ? now : old, B = flip ? old : now;
    shown++;

    console.log(`=== SEED ${shown}: ${label}`);
    if (same) {
      console.log("    Both pages are the same 16 tracks - nothing to judge here.\n");
    } else {
      for (const [name, page] of [["A", A], ["B", B]] as const) {
        console.log(`  Page ${name}` + (page.length < PAGE ? `  (only ${page.length} found)` : ""));
        page.forEach((m, i) => {
          const t = m.track;
          const link = t.deezerId ? `https://www.deezer.com/track/${t.deezerId}` : "no link";
          console.log(`   ${String(i + 1).padStart(2)}. ${t.artist.slice(0, 28)} - ${t.title.slice(0, 40)} | ${Math.round(t.bpm)} BPM | ${(t.label ?? "no label").slice(0, 24)} | ${link}`);
        });
      }
      console.log("");
    }

    // Numbers kept out of sight until the pages are judged.
    const newOnNow = now.filter((m) => m.track.analyzedAt >= cutoff).length;
    const overlap = now.filter((m) => old.some((o) => o.track.id === m.track.id)).length;
    const reach = db.findByBpmWindow(seed.bpm, tempoWindow(seed.bpm)).filter((t) => !!t.previewUrl && t.id !== seed.id);
    const newShare = reach.length ? reach.filter((t) => t.analyzedAt >= cutoff).length / reach.length : 0;
    totalNowNew += newOnNow; totalNowShown += now.length; baseNewSum += newShare; baseCount++;
    const older = flip ? "B" : "A";
    letters.push(older);
    key.push(
      `${shown}. ${label}${seed.analyzedAt >= cutoff ? "  [the seed itself arrived after the cutoff]" : ""}\n` +
      (same ? "     identical pages\n" : `     OLDER pool = Page ${older}   |   ${overlap} of 16 tracks are on both pages\n`) +
      `     of today's page, ${newOnNow} of ${now.length} arrived after the cutoff; ${Math.round(100 * newShare)}% of everything in this seed's tempo window did`
    );
  }

  if (shown === 0) {
    console.log("No seed could be shown.");
    return;
  }
  key.push(
    `\nACROSS THE SEEDS: ${totalNowNew} of ${totalNowShown} tracks on today's pages arrived after the cutoff (${Math.round((100 * totalNowNew) / Math.max(1, totalNowShown))}%), ` +
    `against ${Math.round((100 * baseNewSum) / Math.max(1, baseCount))}% of the pool they were drawn from. ` +
    `If the first is clearly higher, new arrivals are over-represented at the top.`,
  );
  key.push(`\nTally your answers: for each seed, did you pick the OLDER page? Need 7 of 8 chosen seeds. Same / identical do not count.`);

  if (reveal) {
    console.log("\n" + key.join("\n") + "\n");
  } else {
    fs.writeFileSync(keyFile, key.join("\n") + "\n");
    console.log(`Key saved to ${keyFile}. Judge every seed first, then run:  cat ${keyFile}\n`);
  }
}

main();
