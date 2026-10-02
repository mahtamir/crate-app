// How deep are the matches, really?
//
//   npm run depth "artist - title"        (run on the server, against the live pool)
//
// The app shows 16 matches. This asks how many good ones exist BEYOND those 16, which is the only
// thing that decides whether a "show me different ones" button would serve fresh strong matches or
// scrape the barrel. Read-only: it scores, it stores nothing.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";

const QUERY = process.argv.slice(2).join(" ");
const SHOWN = 16; // what the app returns today

if (!QUERY) {
  console.log('Give it a seed, e.g.  npm run depth "Bicep - Glue"');
  process.exit(1);
}

const seed = db.findByQuery(QUERY);
if (!seed) {
  console.log(`"${QUERY}" is not in the library. Try one a tester has searched, exactly as stored.`);
  process.exit(1);
}

// Far more than the app would ever show, so the tail is visible
const all = findMatches(seed, "score", "balanced", 200);

console.log(`\nSEED  ${seed.artist} - ${seed.title}  (${Math.round(seed.bpm)} BPM)`);
console.log(`total matches the engine can find: ${all.length}\n`);

if (all.length === 0) {
  console.log("Nothing passes the tempo gate - this seed has no pool around it at all.");
  process.exit(0);
}

const band = (from: number, to: number) => all.slice(from, to);
const avg = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : "-");

console.log("SCORE BY RANK  (what a refresh would hand over, page by page)");
for (let start = 0; start < Math.min(all.length, 64); start += SHOWN) {
  const page = band(start, start + SHOWN);
  if (page.length === 0) break;
  const scores = page.map((m) => m.score);
  const label = start === 0 ? "shown now  " : `refresh ${start / SHOWN}  `;
  console.log(
    `  ${label} ranks ${String(start + 1).padStart(3)}-${String(start + page.length).padEnd(3)}  ` +
      `best ${scores[0].toFixed(1)}  worst ${scores[scores.length - 1].toFixed(1)}  average ${avg(scores)}`
  );
}

const strong = all.filter((m) => m.score >= 7).length;
const decent = all.filter((m) => m.score >= 6).length;
console.log(`\nscoring 7+ : ${strong}${strong > SHOWN ? `  (${strong - SHOWN} good ones nobody ever sees)` : ""}`);
console.log(`scoring 6+ : ${decent}`);
console.log(`\ndistinct artists across all matches: ${new Set(all.map((m) => m.track.artist)).size}\n`);
