// Does the same ear pick the same track the second time?
//
//   npm run retestcheck
//
// The taste quiz rests on one person's quick picks. Before anything is built on them it has to be
// shown that they are not noise: the same person, shown the same three tracks again, should pick
// the same one far more often than chance. With three tracks, chance is 1 in 3.
//
// THE BAR, FIXED BEFORE THE SECOND SITTING (2026-10-19):
//   "agree" = picked the very same track both times. The second sitting counts as steady if the
//   95% Wilson lower bound of the agreement share is above 1/3 (chance) in at least 8 compared
//   rounds - which for 12 rounds means 8 or more agreeing (7 of 12 does not clear it).
//   A round whose three tracks changed between sittings (the pool moved) is not compared.
//   A "none of them" on either sitting counts as a disagreement with any pick.
//
// What the answer means:
//   steady   -> the first sitting is not mostly noise; the "no stored field predicts the ear"
//               result (npm run fieldcheck) is then worth believing, and a new signal is justified.
//   unsteady -> the picks are partly noise; fix the way answers are collected before building
//               anything on them.
//
// Per person, never merged. Read-only: no network, no writes, refuses a missing or small database.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const MIN_TRACKS = 10_000;
const MIN_COMPARED = 8;
const CHANCE = 1 / 3;

export function wilsonLow(k: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = k / n, z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

export function steady(k: number, n: number): boolean {
  return n >= MIN_COMPARED && wilsonLow(k, n) > CHANCE;
}

function selfTest(): void {
  const fails: string[] = [];
  if (!steady(8, 12)) fails.push("8 of 12 must clear the bar");
  if (steady(7, 12)) fails.push("7 of 12 must NOT clear the bar");
  if (steady(5, 7)) fails.push("fewer than 8 compared rounds can never clear it");
  if (!steady(12, 12)) fails.push("12 of 12 must clear it");
  if (steady(4, 12)) fails.push("4 of 12 (about chance) must not clear it");
  if (fails.length) { console.error("SELF-TEST FAILED:\n  " + fails.join("\n  ")); process.exit(1); }
}

async function main() {
  selfTest();
  if (!fs.existsSync(DB_PATH)) {
    console.error(`No database at ${DB_PATH}. Nothing was created. Set CRATE_DB_PATH to the live file.`);
    process.exit(1);
  }
  const raw = new DatabaseSync(DB_PATH, { readOnly: true });
  const tracks = (raw.prepare("SELECT COUNT(*) AS n FROM tracks").get() as { n: number }).n;
  if (tracks < MIN_TRACKS) {
    console.error(`Only ${tracks} tracks at ${DB_PATH} - that is not the live library. Stopping.`);
    process.exit(1);
  }
  if (!raw.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='taste_verdicts'").get()) {
    console.log("\nNo taste test answers stored at all yet.\n");
    return;
  }
  const db = await import("../engine/db");
  const taste = await import("../engine/taste");

  const all = taste.allVerdicts();
  const retests = all.filter((v) => v.mode === "retest");
  console.log(`\ndatabase: ${DB_PATH}   ${retests.length} second-sitting answers stored`);
  console.log(`BAR (fixed before the second sitting): 95% Wilson lower bound of "picked the same track again" above chance (1/3), in at least ${MIN_COMPARED} compared rounds.`);
  console.log("Self-test passed (8 of 12 clears it, 7 of 12 does not, under 8 rounds never does).\n");
  if (retests.length === 0) { console.log("Nobody has done a second sitting yet (/tastetest?mode=retest).\n"); return; }

  const people = new Map<string, typeof retests>();
  for (const v of retests) people.set(`${v.who}\u0000${v.deviceId}`, [...(people.get(`${v.who}\u0000${v.deviceId}`) ?? []), v]);
  const name = (id: number) => { const t = db.findByDbId(id); return t ? `${t.artist} - ${t.title}` : `track ${id}`; };

  for (const [key, rows] of people) {
    const [who, deviceId] = key.split("\u0000");
    console.log(`${"=".repeat(100)}\n${who}: ${rows.length} second-sitting answers\n`);
    let agree = 0, compared = 0, changed = 0, noFirst = 0;
    const secs: number[] = [];
    let pickedUnheard = 0;   // a picked clip with under 1 s heard: the sign the timing bug is back
    for (const r of rows) {
      for (const c of r.candidates) secs.push(c.playedMs / 1000);
      const pc = r.candidates.find((c) => c.trackId === r.pickedTrackId);
      if (pc && pc.playedMs < 1000) pickedUnheard++;
      const ids = r.candidates.map((c) => c.trackId).sort((a, b) => a - b).join(",");
      // The most recent first-sitting answer for this song with the SAME three tracks.
      const firsts = all.filter((v) => v.deviceId === deviceId && v.mode === "depth" && v.seedTrackId === r.seedTrackId);
      if (firsts.length === 0) { noFirst++; continue; }
      const same = [...firsts].reverse().find((v) => v.candidates.map((c) => c.trackId).sort((a, b) => a - b).join(",") === ids);
      if (!same) { changed++; console.log(`  (not compared) ${name(r.seedTrackId)} - its three tracks changed since the first sitting`); continue; }
      compared++;
      const a = same.pickedNone ? "none" : name(same.pickedTrackId as number), b = r.pickedNone ? "none" : name(r.pickedTrackId as number);
      const ok = !same.pickedNone && !r.pickedNone && same.pickedTrackId === r.pickedTrackId;
      if (ok) agree++;
      const band = (v: typeof r) => v.pickedNone ? "none" : v.candidates.find((c) => c.trackId === v.pickedTrackId)?.band ?? "?";
      console.log(`  ${ok ? "SAME     " : "DIFFERENT"}  ${name(r.seedTrackId).slice(0, 44).padEnd(44)} first: ${band(same).padEnd(4)}  now: ${band(r)}${ok ? "" : `   (${a.slice(0, 30)} -> ${b.slice(0, 30)})`}`);
    }
    secs.sort((a, b) => a - b);
    const median = secs.length ? secs[Math.floor(secs.length / 2)] : 0;
    console.log(`\n  Picked the same track again in ${agree} of ${compared} compared rounds` + (compared ? ` (${Math.round((100 * agree) / compared)}%; chance is 33%)` : "") + ".");
    if (changed) console.log(`  ${changed} round(s) not compared because the pool moved and the three tracks changed.`);
    if (noFirst) console.log(`  ${noFirst} round(s) had no first-sitting answer to compare with.`);
    console.log(`  Median time listened per clip this sitting: ${median.toFixed(0)} s (the first sitting's times were undercounted by a bug, so they cannot be compared).`);
    console.log(`  Picked clips with under 1 s recorded: ${pickedUnheard} of ${rows.filter((r) => !r.pickedNone).length}. (The first sitting had many; after the fix this should be near 0. If it is not, the listening-time bug is still there.)`);
    if (compared < MIN_COMPARED) console.log(`  Only ${compared} compared rounds - fewer than ${MIN_COMPARED}, so no verdict yet.`);
    else console.log(steady(agree, compared)
      ? `  STEADY: ${who} picks the same track again well above chance. The first sitting is not mostly noise.`
      : `  NOT STEADY: ${who}'s picks do not repeat above chance on this sample. Treat the first sitting as partly noise.`);
    console.log("");
  }
}

main();
