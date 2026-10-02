// Installs (or removes) the overnight preview job in cron, so nobody has to use crontab -e.
//
//   npm run schedule          install it
//   npm run schedule -- off   take it out again
//
// Safe to run twice: it strips its own previous line before adding one, matching on the marker
// comment only, so every other cron entry on the machine is left exactly as it was.
const { execSync } = require("child_process");
const path = require("path");

const MARKER = "# crate-previews";
const REPO = path.resolve(__dirname, "..");
// 1am to 7:30am, every half hour. Deezer's limit resets every 15 minutes, so many small passes
// clear far more than one long one, and each pass stops itself the moment Deezer pushes back.
const WHEN = "*/30 1-7 * * *";
// bash -lc loads the login profile, so node and npm are on PATH. Cron's own PATH is tiny and a
// plain "npm" there fails with "command not found" - silently, in the middle of the night.
const LINE = `${WHEN} /bin/bash -lc 'cd ${REPO} && npm run previews' >> $HOME/grow.log 2>&1 ${MARKER}`;

const off = process.argv.includes("off");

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
  console.log("Overnight preview job REMOVED. Any other cron jobs are untouched.");
} else {
  console.log("Overnight preview job INSTALLED.");
  console.log("  runs:  every 30 minutes, 1:00am to 7:30am");
  console.log("  does:  unlocks tracks that have no audio clip yet");
  console.log(`  log:   ${process.env.HOME}/grow.log`);
  console.log("");
  console.log("Nothing else to do. Check any morning with:  npm run shape");
}
console.log("");
console.log("Scheduled jobs on this machine now:");
for (const l of currentCrontab().split("\n").filter((l) => l.trim())) console.log(`  ${l}`);
console.log("");
