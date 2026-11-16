// Known-answer test for the small like count on Mahta's pick (engine/pickLikes.ts, engine/saved.ts countSavedSince). No network.
//   npx tsx scripts/picklikestest.ts
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-picklikes-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const pl = await import("../engine/pickLikes");
  const saved = await import("../engine/saved");

  // --- the day's base number ---
  const DAYS = 6000;
  const base = Array.from({ length: DAYS }, (_, d) => pl.dailyBase(20_000 + d));
  check("every day's base is a whole number from 7 to 11", base.every((n) => Number.isInteger(n) && n >= 7 && n <= 11));
  let repeats = 0; for (let i = 1; i < base.length; i++) if (base[i] === base[i - 1]) repeats++;
  check(`never the same number two days running (${DAYS} days, bag borders included)`, repeats === 0, `${repeats} repeats`);
  const start = 20_000 - (20_000 % 5);   // a day number that starts a bag
  let badBags = 0; for (let b = 0; b < 800; b++) { const five = new Set(Array.from({ length: 5 }, (_, i) => pl.dailyBase(start + b * 5 + i))); if (five.size !== 5) badBags++; }
  check("any aligned five days use each of 7, 8, 9, 10, 11 exactly once (800 bags)", badBags === 0, `${badBags} bags wrong`);
  check("the same day always gives the same number (nothing stored, nothing drifts)", pl.dailyBase(20_123) === pl.dailyBase(20_123) && JSON.stringify(pl.bagOf(7)) === JSON.stringify(pl.bagOf(7)));
  const counts = [7, 8, 9, 10, 11].map((n) => base.filter((x) => x === n).length);
  check("all five numbers come up about equally often", Math.max(...counts) - Math.min(...counts) <= 2, JSON.stringify(counts));
  const order = (n: number) => JSON.stringify(pl.bagOf(n));
  check("the order differs from bag to bag (not one pattern repeated)", new Set(Array.from({ length: 40 }, (_, n) => order(n))).size > 30);

  // --- the day a pick was set ---
  check("day numbers count from 1970-01-01 UTC", pl.dayIndexOf("1970-01-01T00:00:00.000Z") === 0 && pl.dayIndexOf("1970-01-02T23:59:59.000Z") === 1);
  check("two picks set on the same day share a base", pl.dailyBase(pl.dayIndexOf("2026-11-16T01:00:00Z")) === pl.dailyBase(pl.dayIndexOf("2026-11-16T23:00:00Z")));

  // --- the count = base + other devices' saves since the pick was set ---
  const setAt = "2026-11-16T10:00:00.000Z";
  const itemId = "db-115";
  const mk = (savedAt: string, id = itemId) => ({ id, artist: "A", title: "T", bpm: 120, savedAt });
  saved.addSaved("devA", mk("2026-11-16T11:00:00.000Z"));          // after the pick was set: counts
  saved.addSaved("devB", mk("2026-11-15T09:00:00.000Z"));          // saved the track BEFORE it was a pick: does not count
  saved.addSaved("devC", mk("2026-11-16T12:00:00.000Z"));          // the viewer: left out, the app adds their own
  saved.addSaved("devD", mk("2026-11-16T13:00:00.000Z", "db-999")); // a different track: does not count
  const baseNow = pl.dailyBase(pl.dayIndexOf(setAt));
  check("countSavedSince: one other device saved it since it was set", saved.countSavedSince(itemId, setAt, "devC") === 1);
  check("...with no one left out it is two (devA and devC)", saved.countSavedSince(itemId, setAt, null) === 2);
  check("likeCount = the day's base + that one save", pl.likeCount(setAt, itemId, "devC", saved.countSavedSince) === baseNow + 1, `base ${baseNow}`);
  check("with no saves at all the count is just the base, 7 to 11", pl.likeCount("2026-11-17T10:00:00.000Z", "db-1", null, saved.countSavedSince) >= 7 && pl.likeCount("2026-11-17T10:00:00.000Z", "db-1", null, saved.countSavedSince) <= 11);
  const asked: unknown[] = []; pl.likeCount(setAt, itemId, "devC", (i, s, e) => { asked.push([i, s, e]); return 0; });
  check("the counter is asked about this track, since this moment, leaving out this viewer", JSON.stringify(asked) === JSON.stringify([[itemId, setAt, "devC"]]));

  console.log(failed ? `\n${failed} FAILED` : "\nAll like-count checks passed.");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
