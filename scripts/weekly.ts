// One page of numbers you can copy to your phone: who searched, who came back, how people joined.
// Read-only: it prints and changes nothing. Test devices marked in the admin Growth tab are left out.
//
//   npm run weekly
//   CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run weekly     (when run from another folder)
import "dotenv/config";
import fs from "fs";
import path from "path";

const dbPath = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
if (!fs.existsSync(dbPath)) { console.error(`No database at ${dbPath}. Nothing was created. Set CRATE_DB_PATH to the file to read.`); process.exit(1); }

(async () => {
  const { insights } = await import("../engine/insights");
  const r = insights();
  const p = (n: number, d: number) => (d > 0 ? `${Math.round((100 * n) / d)}%` : "-");
  const cell = (c: { active: number; mature: number } | null) => (c ? `${c.active}/${c.mature} (${p(c.active, c.mature)})` : "-");
  const h = r.headline;
  const L: string[] = [];
  L.push(`CRATE WEEKLY  -  ${r.asOf.slice(0, 10)}   (${r.counted} people counted, ${r.internalCount} test devices left out)`);
  L.push("");
  L.push(`People who searched this week: ${h.activeThisWeek}  (last week ${h.activeLastWeek})`);
  L.push(`Joined this week:              ${h.joinedThisWeek}`);
  L.push(`Power users (3-4 of last 4 weeks): ${h.power}   Casual: ${h.casual}   Lapsed: ${h.dormant}   Never started: ${h.neverStarted}   New (3 days): ${h.newlyJoined}`);
  L.push("");
  L.push("DO PEOPLE COME BACK (finished weeks only, each person from their own join day)");
  L.push(`  week 2: ${cell(r.retention.overall[1])}    week 3: ${cell(r.retention.overall[2])}    week 4: ${cell(r.retention.overall[3])}    week 5: ${cell(r.retention.overall[4])}`);
  L.push("");
  L.push(`ACTIVATION  searched within 24h of joining: ${r.activation.within24h.n} of ${r.activation.within24h.of}   within 7 days: ${r.activation.within7d.n} of ${r.activation.within7d.of}   never searched (7+ days): ${r.activation.neverSearched}   median hours to first search: ${r.activation.medianHoursToFirstSearch ?? "-"}`);
  L.push(`SEARCH SUCCESS (last ${r.success.days} days, an estimate): ${r.success.succeeded} of ${r.success.searches} searches (${p(r.success.succeeded, r.success.searches)}) were followed by a play, save, copy or Spotify tap within 15 minutes`);
  const total = r.invites.redeemedByReferral + r.invites.redeemedByYourCodes;
  L.push(`HOW PEOPLE JOIN: ${r.invites.redeemedByReferral} of ${total} through a friend's invite${r.invites.referralShare !== null ? ` (${Math.round(r.invites.referralShare * 100)}%)` : ""}`);
  L.push("");
  L.push("WEEK BY WEEK (7 days ending now, newest first):  searched | joined | searches | plays | saves");
  for (const w of r.series.slice(0, 6)) L.push(`  ${w.from.slice(5)} to ${w.to.slice(5)}:   ${String(w.activePeople).padStart(3)} | ${String(w.newPeople).padStart(3)} | ${String(w.searchesDistinct).padStart(4)} | ${String(w.plays).padStart(4)} | ${String(w.savesNet).padStart(4)}`);
  L.push("");
  L.push("CHECK BEFORE YOU QUOTE");
  L.push(`  first recorded activity: ${r.notes.firstEventAt ? r.notes.firstEventAt.slice(0, 10) : "none"}; joined >1 day before it: ${r.notes.joinedBeforeFirstEvent}; people with no activity at all: ${r.notes.neverHadAnEvent}`);
  console.log(L.join("\n"));
})();
