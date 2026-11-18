// Known-answer test: the admin's view of hearts on Mahta's pick (engine/pickHearts.ts + the two queries behind it). Throwaway database; every answer
// below is planted, written down before the run.
//   npx tsx scripts/pickheartstest.ts
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-pickhearts-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const access = await import("../engine/access");
  const saved = await import("../engine/saved");
  const ph = await import("../engine/pickHearts");

  // Three real testers (names are what the dashboard shows).
  const mk = (deviceId: string, name: string) => { const code = access.createPersonalCode(name); access.redeemCode(code, deviceId, name); };
  mk("devA", "Ana"); mk("devB", "Ben"); mk("devC", "Cleo");
  check("setup: the three testers exist", ["devA", "devB", "devC"].every((d) => access.findDevice(d)?.name));

  const ITEM = "db-115", OTHER = "db-999", LABEL = "Aphex – Windowlicker", SET_AT = "2026-11-16T10:00:00.000Z";
  const item = (id: string, savedAt: string) => ({ id, artist: "A", title: "T", bpm: 120, savedAt });

  // --- the "now" list: saves of the pick since it was set ---
  saved.addSaved("devA", item(ITEM, "2026-11-16T11:00:00.000Z"));
  saved.addSaved("devB", item(ITEM, "2026-11-16T12:00:00.000Z"));
  saved.addSaved("devC", item(ITEM, "2026-11-15T09:00:00.000Z"));   // saved BEFORE it was the pick: not a heart on the pick
  saved.addSaved("devA", item(OTHER, "2026-11-16T13:00:00.000Z"));  // a different track
  const savers = saved.listSaversSince(ITEM, SET_AT);
  check("listSaversSince: exactly Ana and Ben", savers.map((s) => s.deviceId).sort().join() === "devA,devB", JSON.stringify(savers));
  check("hasSaved: true for a saved track, false otherwise", saved.hasSaved("devA", ITEM) && !saved.hasSaved("devC", OTHER) && !saved.hasSaved("devB", OTHER));

  // --- the history: events written the way the server writes them, in a known order ---
  const d = ph.packDetail(ITEM, LABEL);
  access.logEvent("devA", ph.PICK_HEART, d);
  access.logEvent("devB", ph.PICK_HEART, d);
  access.logEvent("devA", ph.PICK_UNHEART, d);   // Ana takes it back...
  access.logEvent("devA", ph.PICK_HEART, d);     // ...and hearts again
  access.logEvent("devC", "save", "ignored");     // an unrelated event must not appear
  const ev = access.listEventsOfTypes([ph.PICK_HEART, ph.PICK_UNHEART], 50);
  check("listEventsOfTypes: only the four pick events, unrelated one left out", ev.length === 4 && ev.every((e) => e.type.startsWith("pick_")), `${ev.length} rows`);
  check("...newest first (Ana's last heart on top)", ev[0].name === "Ana" && ev[0].type === ph.PICK_HEART && ev[3].name === "Ana" && ev[3].type === ph.PICK_HEART);

  // --- the report ---
  const rep = ph.buildReport({ itemId: ITEM, label: LABEL, setAt: SET_AT }, savers, ev, (id) => access.findDevice(id)?.name ?? null);
  check("count is the real number right now (2)", rep.count === 2, String(rep.count));
  check("now list: Ben (12:00) above Ana (11:00)", rep.now.map((n) => n.name).join() === "Ben,Ana", rep.now.map((n) => n.name).join());
  check("history keeps all four, including the un-heart", rep.history.length === 4 && rep.history.filter((h) => h.kind === "unheart").length === 1 && rep.history.filter((h) => h.kind === "heart").length === 3);
  check("history says who and which track", rep.history.every((h) => h.track === LABEL) && rep.history.some((h) => h.name === "Ben"));
  check("an un-heart leaves the now list but stays in history (Ana un-hearted then hearted: she is in both)", rep.now.some((n) => n.name === "Ana") && rep.history.some((h) => h.kind === "unheart" && h.name === "Ana"));

  // --- no pick, and a past pick ---
  const none = ph.buildReport(null, [], ev, (id) => access.findDevice(id)?.name ?? null);
  check("no pick: count 0, no now list, history still there", none.pick === null && none.count === 0 && none.now.length === 0 && none.history.length === 4);
  const dev = ph.unpackDetail(ph.packDetail("db-7", "X | Y"));
  check("a name containing a bar survives packing", dev.itemId === "db-7" && dev.label === "X | Y", JSON.stringify(dev));
  check("a device with no name shows as Someone", ph.buildReport(null, [{ deviceId: "ghost", savedAt: SET_AT }], [], () => null).now[0].name === "Someone");

  console.log(failed ? `\n${failed} FAILED` : "\nAll pick-heart checks passed.");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
