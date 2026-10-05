// Installs (or removes) the overnight preview job in cron, so nobody has to use crontab -e.
//
//   npm run schedule           unlock tracks that have no clip yet (every 30 min, 1am-7:30am)
//   npm run schedule -- grow   grow the pool from seeds.txt, and clear previews after (2am and 4am)
//   npm run schedule -- off    take it out again
//
// Safe to run twice: it strips its own previous line before adding one, matching on the marker
// comment only, so every other cron entry on the machine is left exactly as it was.
const { execSync } = require("child_process");
const path = require("path");

const MARKER = "# crate-previews";
const REPO = path.resolve(__dirname, "..");

const off = process.argv.includes("off");
const grow = process.argv.includes("grow");

// Unlocking is a long grind through tens of thousands of tracks, so it runs every half hour and
// leans on Deezer's limit resetting every 15 minutes. Growing is not: the seed list is short, each
// artist is skipped for 7 days after being grown, and `npm run grow` clears previews after itself
// anyway - so twice a night is plenty, and a third pass would find nothing left to do.
const WHEN = grow ? "17 2,4 * * *" : "*/30 1-7 * * *";
const TASK = grow ? "grow" : "previews";
// bash -lc loads the login profile, so node and npm are on PATH. Cron's own PATH is tiny and a
// plain "npm" there fails with "command not found" - silently, in the middle of the night.
const LINE = `${WHEN} /bin/bash -lc 'cd ${REPO} && npm run ${TASK}' >> $HOME/grow.log 2>&1 ${MARKER}`;

function currentCrontab() {
  try {
    return execSync("crontab -l 2>/dev/null", { encoding: "utf8" });
  } catch {
    return ""; // no crontab yet
  }
}

const kept = currentCrontab()
  .split("\n")
  .filter((l) => l.trim() && !l.includes(MARKER));

const next = off ? kept : [...kept, LINE];
execSync("crontab -", { input: next.join("\n") + "\n" });

console.log("");
if (off) {
  console.log("Overnight job REMOVED. Any other cron jobs are untouched.");
} else {
  console.log(`Overnight job INSTALLED  (${TASK})`);
  console.log(`  runs:  ${grow ? "2:17am and 4:17am" : "every 30 minutes, 1:00am to 7:30am"}`);
  console.log(`  does:  ${grow ? "adds artists from seeds.txt, then unlocks what it added" : "unlocks tracks that have no audio clip yet"}`);
  console.log(`  log:   ${process.env.HOME}/grow.log`);
  console.log("");
  console.log("Nothing else to do. Check any morning with:  npm run shape");
}
console.log("");
console.log("Scheduled jobs on this machine now:");
for (const l of currentCrontab().split("\n").filter((l) => l.trim())) console.log(`  ${l}`);
console.log("");
