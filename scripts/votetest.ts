// Known-answer test for the vote counts the admin panel shows, now that a track can be both saved and
// flagged "not a match". Runs on a throwaway database; touches nothing else.
//   npx tsx scripts/votetest.ts
import fs from "fs";
import os from "os";
import path from "path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "crate-votetest-"));
process.env.CRATE_DB_PATH = path.join(tmp, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  const access = await import("../engine/access");
  const P = JSON.stringify({ q: "seed one", artist: "Artist A", title: "Track P" });
  const Q = JSON.stringify({ q: "seed two", artist: "Artist B", title: "Track Q" });
  const sum = () => { const s = access.voteSummary(); return `saved ${s.likes}, flagged ${s.dislikes}, both ${s.savedAndFlagged}`; };
  const is = (likes: number, dislikes: number, both: number) => { const s = access.voteSummary(); return s.likes === likes && s.dislikes === dislikes && s.savedAndFlagged === both; };

  console.log("VOTE COUNTS (answers known in advance)");
  check("nothing yet: 0 saved, 0 flagged, 0 both", is(0, 0, 0), sum());

  access.logEvent("dev-a", "like", P);
  check("A saves P: 1 saved, 0 flagged, 0 both", is(1, 0, 0), sum());

  access.logEvent("dev-a", "dislike", P);
  check("A also flags P (saving no longer undoes it): 1 saved, 1 flagged, 1 both", is(1, 1, 1), sum());

  access.logEvent("dev-b", "dislike", Q);
  check("B flags Q only: 1 saved, 2 flagged, still 1 both", is(1, 2, 1), sum());

  access.logEvent("dev-b", "like", P);
  check("B saves P while A also flagged it: 2 saved, 2 flagged, both still 1 (A saved+flagged P; B only saved)", is(2, 2, 1), sum());

  access.logEvent("dev-a", "undislike", P);
  check("A takes the flag back: 2 saved, 1 flagged, 0 both", is(2, 1, 0), sum());

  access.logEvent("dev-a", "unlike", P);
  access.logEvent("dev-a", "like", P);
  check("A un-saves then saves again: still 2 saved (a tap and an un-tap net to zero)", is(2, 1, 0), sum());

  access.logEvent("dev-b", "like", Q);
  check("B saves Q, which B had flagged: 3 saved, 1 flagged, 1 both", is(3, 1, 1), sum());

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}
main();
