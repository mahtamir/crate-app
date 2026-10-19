// Every answer the taste test has stored, per person, never merged.
//
//   npm run verdicts
//
// Mahta's answers are the reference set - Crate is her crate. A tester disagreeing with her is not
// a tie to be averaged, it is the answer to a different question (does her taste generalise). So
// this prints one block per person and never a combined average.
//
// It also prints the one number the test was built to get: how often the track from the top of the
// page beat the one from deep in the list. The pass mark was set before any listening: the top
// track must win at least 65% of the times either was picked. At 50% the ranking is a coin flip.
//
// No network, no writes.
import "dotenv/config";
import fs from "fs";
import path from "path";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const PASS_MARK = 0.65;
/** Answers where nothing was really listened to are shown but kept out of the rate. */
const MIN_LISTEN_MS = 5000;

async function main() {
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`);
    process.exit(1);
  }
  const taste = await import("../engine/taste");
  const db = await import("../engine/db");

  const all = taste.allVerdicts();
  if (all.length === 0) {
    console.log("\nNo answers stored yet.\n");
    return;
  }

  const name = (id: number) => {
    const t = db.findByDbId(id);
    return t ? `${t.artist} - ${t.title}` : `track ${id}`;
  };

  const byPerson = new Map<string, typeof all>();
  for (const v of all) {
    const key = `${v.who}\u0000${v.deviceId}`;
    byPerson.set(key, [...(byPerson.get(key) ?? []), v]);
  }

  for (const [key, rows] of byPerson) {
    const [who, deviceId] = key.split("\u0000");
    console.log(`\n${"=".repeat(96)}\n${who}  (device ${deviceId.slice(0, 20)})  -  ${rows.length} answers\n`);

    let topWins = 0, deepWins = 0, midWins = 0, none = 0, thin = 0;
    for (const v of rows) {
      const listened = v.candidates.reduce((s, c) => s + c.playedMs, 0);
      const tooThin = listened < MIN_LISTEN_MS;
      if (tooThin) thin++;
      const pickedBand = v.candidates.find((c) => c.trackId === v.pickedTrackId)?.band;
      if (!tooThin) {
        if (v.pickedNone) none++;
        else if (pickedBand === "top") topWins++;
        else if (pickedBand === "mid") midWins++;
        else if (pickedBand === "deep") deepWins++;
      }
      console.log(`  ${v.createdAt.slice(0, 16).replace("T", " ")}  ${name(v.seedTrackId)}`);
      for (const c of v.candidates) {
        const mark = c.trackId === v.pickedTrackId ? "PICKED" : "      ";
        console.log(`     ${mark}  ${c.band.padEnd(4)} rank ${String(c.rank).padStart(2)}  ${c.score.toFixed(1)}/10  heard ${String(Math.round(c.playedMs / 1000)).padStart(3)}s   ${name(c.trackId)}`);
      }
      if (v.pickedNone) console.log(`     PICKED  none of them`);
      if (tooThin) console.log(`     (under ${MIN_LISTEN_MS / 1000}s listened in total - left out of the rate below)`);
    }

    const decided = topWins + deepWins;
    console.log(`\n  ${who}: top ${topWins} · middle ${midWins} · deep ${deepWins} · none ${none}` +
      (thin ? ` · ${thin} too thin to count` : ""));
    if (decided === 0) {
      console.log(`  Not enough answers between the top and deep track to say anything yet. (n=${decided})`);
    } else {
      const rate = topWins / decided;
      console.log(`  Top beat deep ${topWins} of ${decided} (${Math.round(rate * 100)}%, n=${decided}). ` +
        `Pass mark set before listening: ${Math.round(PASS_MARK * 100)}%. ` +
        `${rate >= PASS_MARK ? "PASS - the ranking tracks this ear." : "NOT A PASS on this sample."}`);
      if (decided < 20) console.log(`  n=${decided} is small. Treat this as a hint, not a rate.`);
    }
  }
  // Everyone answers the same seeds, so "did these two agree about THIS track" is answerable.
  // Printed as who-picked-what, never as an agreement score: Mahta's answers are the reference -
  // Crate is her crate - and a tester disagreeing with her is not a tie to be averaged away.
  const bySeed = new Map<number, { who: string; pick: string }[]>();
  for (const v of all) {
    const band = v.candidates.find((c) => c.trackId === v.pickedTrackId)?.band;
    bySeed.set(v.seedTrackId, [
      ...(bySeed.get(v.seedTrackId) ?? []),
      { who: v.who, pick: v.pickedNone ? "none" : band ?? "?" },
    ]);
  }
  const shared = [...bySeed].filter(([, rows]) => new Set(rows.map((r) => r.who)).size > 1);
  if (shared.length > 0) {
    console.log(`\n${"=".repeat(96)}\nSeeds more than one person answered\n`);
    for (const [seedId, rows] of shared) {
      const picks = rows.map((r) => `${r.who}: ${r.pick}`).join("  ·  ");
      const same = new Set(rows.map((r) => r.pick)).size === 1 ? "AGREE" : "differ";
      console.log(`  ${same.padEnd(6)} ${name(seedId)}`);
      console.log(`         ${picks}`);
    }
    console.log(`\n  ${shared.length} seeds answered by more than one person.`);
  }

  console.log("\nReported per person on purpose: averaging different people's taste builds a matching engine for nobody.\n");
}

main();
