// Known-answer test for the admin panel's weekly / total numbers. Plants events at known times on a
// throwaway database and checks every number the panel would show. Touches nothing else.
//   npx tsx scripts/admintest.ts
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "crate-admintest-"));
process.env.CRATE_DB_PATH = path.join(tmp, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const access = await import("../engine/access");
  const raw = new DatabaseSync(process.env.CRATE_DB_PATH!);
  const DAY = 86_400_000;
  // A fixed "now" at noon UTC, so no planted event sits near a day or week boundary.
  const t0 = new Date(); t0.setUTCHours(12, 0, 0, 0);
  const NOW = t0.getTime();
  const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

  // Two testers: Ann joined 20 days ago, Bo joined 2 days ago.
  const codeA = access.createPersonalCode("Ann"), codeB = access.createPersonalCode("Bo");
  access.redeemCode(codeA, "dev-ann", "Ann");
  access.redeemCode(codeB, "dev-bo", "Bo");
  raw.prepare("UPDATE devices SET created_at = ? WHERE device_id = 'dev-ann'").run(ago(20));
  raw.prepare("UPDATE devices SET created_at = ?, last_seen_at = ? WHERE device_id = 'dev-bo'").run(ago(2), ago(1));
  raw.prepare("UPDATE devices SET last_seen_at = ? WHERE device_id = 'dev-ann'").run(ago(3));
  const ev = (dev: string, type: string, days: number, n = 1) => { for (let i = 0; i < n; i++) raw.prepare("INSERT INTO usage_events (device_id, event_type, detail, created_at) VALUES (?, ?, NULL, ?)").run(dev, type, ago(days)); };

  ev("dev-ann", "search", 10, 3);   // the week before last week:   3 searches (8-14 days ago bucket)
  ev("dev-ann", "search", 9, 1);    //                              1 more
  ev("dev-ann", "search", 3, 2);    // this week:                   2 searches
  ev("dev-bo", "search", 1, 4);     // this week:                   4 searches
  ev("dev-bo", "play", 1, 5);       // this week:                   5 plays
  ev("dev-bo", "save", 1, 2);       // this week:                   2 saves ...
  ev("dev-bo", "unsave", 1, 1);     //                              ... 1 taken back = 1 net
  ev("dev-ann", "play", 10, 2);     // last week:                   2 plays

  const o = access.adminOverview("total"), w = access.adminOverview("week");
  const row = (ov: typeof o, label: string) => ov.rows.find((r) => r.label === label)!;
  const T = o.trend;

  console.log("ADMIN TOTAL / WEEK (answers known in advance)");
  check("this week: 6 searches (Ann 2 + Bo 4)", T.thisWeek.searches === 6, String(T.thisWeek.searches));
  check("last week: 4 searches (Ann 3 + 1)", T.lastWeek.searches === 4, String(T.lastWeek.searches));
  check("all time: 10 searches", T.totals.searches === 10, String(T.totals.searches));
  check("this week: 5 plays; last week 2; all time 7", T.thisWeek.plays === 5 && T.lastWeek.plays === 2 && T.totals.plays === 7, `${T.thisWeek.plays} / ${T.lastWeek.plays} / ${T.totals.plays}`);
  check("this week: 1 net save (2 saves, 1 taken back)", T.thisWeek.saves === 1 && T.totals.saves === 1, `${T.thisWeek.saves} / ${T.totals.saves}`);
  check("new testers: 1 this week (Bo), 0 last week, 2 in total", T.thisWeek.newTesters === 1 && T.lastWeek.newTesters === 0 && T.totals.newTesters === 2, `${T.thisWeek.newTesters} / ${T.lastWeek.newTesters} / ${T.totals.newTesters}`);
  check("active testers: 2 this week, 1 last week", T.thisWeek.activeTesters === 2 && T.lastWeek.activeTesters === 1, `${T.thisWeek.activeTesters} / ${T.lastWeek.activeTesters}`);
  const d = (n: number) => T.daily.find((x) => x.day === ago(n).slice(0, 10));
  check("daily chart: 7 days, oldest first, ending today", T.daily.length === 7 && T.daily[6].day === new Date().toISOString().slice(0, 10), `${T.daily[0]?.day} .. ${T.daily[6]?.day}`);
  check("daily chart: 2 searches 3 days ago, 4 searches + 5 plays + 1 save yesterday, nothing today", d(3)?.searches === 2 && d(1)?.searches === 4 && d(1)?.plays === 5 && d(1)?.saves === 1 && T.daily[6].searches === 0, JSON.stringify(T.daily.map((x) => x.searches)));
  check("per-tester, all time: Ann 6 searches, Bo 4", row(o, "Ann").searches === 6 && row(o, "Bo").searches === 4, `${row(o, "Ann").searches} / ${row(o, "Bo").searches}`);
  check("per-tester, last 7 days: Ann 2 searches, Bo 4; Ann plays 0 (hers were 10 days ago)", row(w, "Ann").searches === 2 && row(w, "Bo").searches === 4 && row(w, "Ann").plays === 0, `${row(w, "Ann").searches} / ${row(w, "Bo").searches} / plays ${row(w, "Ann").plays}`);
  check("the two views report which window they cover", o.range === "total" && w.range === "week");
  check("the existing top numbers did not move: 2 testers, 6 searches this week", o.totalDevices === 2 && o.searchesThisWeek === 6, `${o.totalDevices} / ${o.searchesThisWeek}`);

  raw.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}
main();
