// Known-answer test for the Growth and Outreach numbers (engine/insights.ts), on a throwaway database.
//   npx tsx scripts/insightstest.ts
// A small planted history with a fixed "now" (2026-11-11 12:00 UTC), so every number below was worked out by hand first.
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-insightstest-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };
const cell = (c: { active: number; mature: number } | null) => (c ? `${c.active}/${c.mature}` : "-");

async function main() {
  const access = await import("../engine/access");
  const ins = await import("../engine/insights");
  const raw = new DatabaseSync(process.env.CRATE_DB_PATH!);
  const NOW = Date.parse("2026-11-11T12:00:00Z");
  const at = (s: string) => `${s}:00.000Z`.replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T");   // "2026-10-12 15:00" -> ISO

  // ---- people ----
  const person = (label: string, joined: string, via?: string) => {
    const code = via ?? access.createPersonalCode(label);
    access.redeemCode(code, `dev-${label}`, label);
    raw.prepare("UPDATE devices SET created_at = ?, last_seen_at = ? WHERE device_id = ?").run(at(joined), at(joined), `dev-${label}`);
    raw.prepare("UPDATE invite_codes SET redeemed_at = ? WHERE code = ?").run(at(joined), code);
    return code;
  };
  person("Ann", "2026-10-12 12:00"); person("Bo", "2026-10-12 12:00"); person("Me", "2026-10-12 12:00");     // "Me" will be marked as a test device
  person("Cy", "2026-10-26 12:00"); person("Di", "2026-11-05 12:00");
  const g1 = access.generateInviteCode("dev-Ann"), g2 = access.generateInviteCode("dev-Ann"), g3 = access.generateInviteCode("dev-Cy");
  if (g1.status !== "ok" || g2.status !== "ok" || g3.status !== "ok") throw new Error("could not make referral codes");
  person("Fay", "2026-11-09 12:00", g1.code); person("Ed", "2026-11-10 14:00", g2.code);                    // Ann's two referrals; Cy's referral is never used

  // ---- events (explicit times, never on a boundary) ----
  const ev = (who: string, type: string, when: string, detail?: string) => raw.prepare("INSERT INTO usage_events (device_id, event_type, detail, created_at) VALUES (?, ?, ?, ?)").run(`dev-${who}`, type, detail ?? null, at(when));
  ev("Ann", "search", "2026-10-12 15:00", "q1"); ev("Ann", "spotify_exit", "2026-10-12 16:00");                 // 60 min later: too late to count
  ev("Ann", "search", "2026-10-20 15:00", "q2"); ev("Ann", "save", "2026-10-20 15:10");                         // success
  ev("Ann", "search", "2026-10-27 15:00", "q3"); ev("Ann", "play", "2026-10-27 15:05");                         // success
  ev("Ann", "search", "2026-11-03 15:00", "q4");                                                                // nothing after: not a success
  ev("Bo", "search", "2026-10-12 18:00", "q5");
  ev("Bo", "search", "2026-10-21 18:00", "q6"); ev("Bo", "copy_link", "2026-10-21 18:14");                      // 14 min: success
  ev("Cy", "search", "2026-10-26 13:00", "q7"); ev("Cy", "unsave", "2026-10-26 13:01");                         // an UN-save is not a success
  ev("Cy", "search", "2026-11-03 13:00", "q8"); ev("Cy", "like", "2026-11-03 13:02");                           // success
  ev("Fay", "search", "2026-11-09 15:00", "q9"); ev("Fay", "play", "2026-11-09 15:01"); ev("Fay", "search", "2026-11-09 15:05", "q9");   // the second is a 'dig deeper': same search
  for (let d = 0; d < 20; d++) ev("Me", "search", `2026-10-${String(13 + (d % 18)).padStart(2, "0")} 10:00`, `me${d}`);                    // loud, and must change NOTHING
  ev("Me", "play", "2026-11-10 10:00");
  access.logEvent("dev-Ann", "dislike", "x");                                                                  // other event types must be ignored (and logged "now", outside every window)
  const notesTables = () => (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('internal_devices', 'outreach')").all() as { name: string }[]).length;
  ins.insights(NOW); ins.outreachList(NOW); ins.seriesCsv(NOW);
  check("READING NEVER WRITES: after the numbers, the outreach list and the CSV, neither notes table exists yet", notesTables() === 0, `${notesTables()} notes tables`);
  check("mark 'Me' as a test device", ins.setInternal("dev-Me", true).ok && ins.internalIds().has("dev-Me"));

  const r = ins.insights(NOW);
  console.log("RETENTION (join-week groups; each person's own clock; only finished weeks count)");
  const row = (cohort: string) => r.retention.rows.find((x) => x.cohort === cohort);
  check("the test device is left out: 6 people counted, 1 left out", r.counted === 6 && r.internalCount === 1, `${r.counted} / ${r.internalCount}`);
  check("cohort of Oct 12 (Ann, Bo): 2 people; weeks 0-3 = 2/2, 2/2, 1/2, 1/2; week 4 not finished yet", row("2026-10-12")?.people === 2 && [0, 1, 2, 3].map((k) => cell(row("2026-10-12")!.weeks[k])).join(" ") === "2/2 2/2 1/2 1/2" && row("2026-10-12")!.weeks[4] === null, row("2026-10-12")?.weeks.slice(0, 5).map(cell).join(" "));
  check("cohort of Oct 26 (Cy): week 0 = 1/1, week 1 = 1/1, week 2 not finished", row("2026-10-26")?.people === 1 && cell(row("2026-10-26")!.weeks[0]) === "1/1" && cell(row("2026-10-26")!.weeks[1]) === "1/1" && row("2026-10-26")!.weeks[2] === null);
  check("cohorts joined in the last 7 days show no finished week (Nov 2: Di; Nov 9: Fay + Ed)", row("2026-11-02")?.people === 1 && row("2026-11-09")?.people === 2 && row("2026-11-02")!.weeks.every((w) => w === null) && row("2026-11-09")!.weeks.every((w) => w === null));
  check("all together: weeks 0-4 = 3/3, 3/3, 1/2, 1/2, none", r.retention.overall.slice(0, 5).map(cell).join(" ") === "3/3 3/3 1/2 1/2 -", r.retention.overall.slice(0, 5).map(cell).join(" "));

  console.log("\nWHO IS ACTIVE");
  check("people who searched, per 7 days, newest first: 1, 2, 3, 1", r.series.slice(0, 4).map((w) => w.activePeople).join(",") === "1,2,3,1", r.series.slice(0, 4).map((w) => w.activePeople).join(","));
  check("people who joined, per 7 days, newest first: 3 (Di, Fay, Ed), 0, 1 (Cy), 0", r.series.slice(0, 4).map((w) => w.newPeople).join(",") === "3,0,1,0", r.series.slice(0, 4).map((w) => w.newPeople).join(","));
  check("headline: active this week 1, last week 2, joined this week 3", r.headline.activeThisWeek === 1 && r.headline.activeLastWeek === 2 && r.headline.joinedThisWeek === 3);
  check("groups: Ann power (3 of the last 4 weeks), Cy and Fay casual, Bo dormant, Di never started, Ed new", r.headline.power === 1 && r.headline.casual === 2 && r.headline.dormant === 1 && r.headline.neverStarted === 1 && r.headline.newlyJoined === 1, JSON.stringify(r.headline));
  const list = ins.outreachList(NOW);
  check("the outreach list has the right group per person and no test device", list.length === 6 && !list.some((x) => x.name === "Me") && ["Ann:power", "Bo:dormant", "Cy:casual", "Di:never started", "Ed:new", "Fay:casual"].every((s) => list.some((x) => `${x.name}:${x.segment}` === s)), list.map((x) => `${x.name}:${x.segment}`).join(", "));
  check("the list is ordered power, casual, dormant, never started, new", list.map((x) => x.segment).join(",") === "power,casual,casual,dormant,never started,new", list.map((x) => x.segment).join(","));

  console.log("\nACTIVATION AND SEARCH SUCCESS");
  check("searched within 24 hours of joining: 4 of the 5 who joined a day ago or more (Di never searched)", r.activation.within24h.n === 4 && r.activation.within24h.of === 5, JSON.stringify(r.activation.within24h));
  check("searched within 7 days: 3 of the 3 who joined a week ago or more; nobody joined and never searched", r.activation.within7d.n === 3 && r.activation.within7d.of === 3 && r.activation.neverSearched === 0);
  check("median time to a first search = 3 hours (1, 3, 3, 6)", r.activation.medianHoursToFirstSearch === 3, String(r.activation.medianHoursToFirstSearch));
  check("distinct searches in 30 days = 9 and 5 of them were followed by a play, save, like, copy or tap within 15 minutes", r.success.searches === 9 && r.success.succeeded === 5, `${r.success.succeeded} of ${r.success.searches}`);
  const wk0 = r.series[0], wk1 = r.series[1];
  check("Fay's repeat search is one distinct search but two events: this week 1 distinct, 2 events; last week 1 distinct (Ann Nov 3 + Cy Nov 3 = 2 events, 2 distinct)", wk0.searchesDistinct === 1 && wk0.searchesRaw === 2 && wk1.searchesDistinct === 2 && wk1.searchesRaw === 2, JSON.stringify({ wk0: [wk0.searchesRaw, wk0.searchesDistinct], wk1: [wk1.searchesRaw, wk1.searchesDistinct] }));
  check("plays and saves are counted in the week they happened", r.series[0].plays === 1 && r.series[2].plays === 1 && r.series[3].savesNet === 1 && r.series.every((w) => w.copies <= 1), `plays wk0 ${r.series[0].plays}, wk2 ${r.series[2].plays}; saves wk3 ${r.series[3].savesNet}`);

  console.log("\nINVITES");
  const ann = r.invites.rows.find((x) => x.inviter === "Ann"), cy = r.invites.rows.find((x) => x.inviter === "Cy");
  check("Ann sent 2, both redeemed, 1 of them (Fay) searched in the last 14 days; Cy sent 1, none redeemed", ann?.created === 2 && ann.redeemed === 2 && ann.stillActive === 1 && cy?.created === 1 && cy.redeemed === 0, JSON.stringify(r.invites.rows));
  check("redeemed through your own codes: 4 (Ann, Bo, Cy, Di; the test device is left out); through a friend's invite: 2; so 33% came from referrals", r.invites.redeemedByYourCodes === 4 && r.invites.redeemedByReferral === 2 && Math.round((r.invites.referralShare ?? 0) * 100) === 33, `${r.invites.redeemedByYourCodes} / ${r.invites.redeemedByReferral} / ${r.invites.referralShare}`);

  console.log("\nDATA NOTES");
  check("notes: the first recorded event is reported; nobody joined more than a day before it; Di and Ed have no events at all", r.notes.firstEventAt !== null && r.notes.joinedBeforeFirstEvent === 0 && r.notes.neverHadAnEvent === 2, JSON.stringify(r.notes));   // Di and Ed have no events

  console.log("\nMARKING AND UN-MARKING A TEST DEVICE");
  ins.setInternal("dev-Me", false);
  const back = ins.insights(NOW);
  check("un-marking 'Me' puts the loud device back into the numbers (7 counted) and changes the weekly totals", back.counted === 7 && back.series[2].searchesRaw > r.series[2].searchesRaw);
  ins.setInternal("dev-Me", true);
  check("an unknown device cannot be marked", ins.setInternal("nobody", true).ok === false);

  console.log("\nOUTREACH NOTES");
  check("save notes for Ann: messaged, 2026-11-11, would pay maybe, a note and a quote", ins.setOutreach("dev-Ann", { stage: "messaged", lastContacted: "2026-11-11", wouldPay: "maybe", note: "likes the sound filter", quote: "finds tracks I would never dig" }).ok);
  const a2 = ins.outreachList(NOW).find((x) => x.name === "Ann")!;
  check("the notes come back exactly, and a later partial save keeps the rest", a2.stage === "messaged" && a2.wouldPay === "maybe" && a2.quote.startsWith("finds") && (ins.setOutreach("dev-Ann", { stage: "interviewed" }), ins.outreachList(NOW).find((x) => x.name === "Ann")!.wouldPay === "maybe"));
  check("bad stage, bad would-pay, bad date and unknown device are all refused", !ins.setOutreach("dev-Ann", { stage: "ghosted" }).ok && !ins.setOutreach("dev-Ann", { wouldPay: "perhaps" }).ok && !ins.setOutreach("dev-Ann", { lastContacted: "yesterday" }).ok && !ins.setOutreach("nobody", { stage: "messaged" }).ok);
  check("notes are cut at 500 characters", (ins.setOutreach("dev-Bo", { note: "x".repeat(900) }), ins.outreachList(NOW).find((x) => x.name === "Bo")!.note.length === 500));
  check("no phone numbers or emails are stored anywhere in the outreach table (its columns)", (raw.prepare("PRAGMA table_info(outreach)").all() as { name: string }[]).map((c) => c.name).join(",") === "device_id,stage,last_contacted,would_pay,note,quote,updated_at");

  console.log("\nTHE WEEKLY FILE");
  const csv = ins.seriesCsv(NOW).trim().split("\n");
  check("CSV: a header and 26 weeks, oldest first, totals only", csv.length === 27 && csv[0].startsWith("week_start,") && csv[26].split(",")[2] === "1", `${csv.length} lines; newest week searchers = ${csv[26].split(",")[2]}`);
  check("CSV holds no names and no query text", !/Ann|Bo|Cy|Fay|q[0-9]|dev-/.test(csv.join("\n")));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}
main();
