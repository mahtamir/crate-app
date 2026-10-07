// What the genre guard actually changes, on real searches.
//
//   npm run guard                                  the three searches that came back wrong
//   npm run guard -- "anetha - watch us glow"      any search you like
//
// Runs each search twice - guard off, then guard on - and prints the two lists side by side, plus
// what the guard dropped and what moved up to take its place. Reads only: no network, no writes,
// nothing deployed. The guard stays off for testers until CRATE_GENRE_GUARD=1 is set on the server.
import "dotenv/config";
import * as db from "../engine/db";
import { blockedByGenre, findMatches, type ScoredMatch } from "../engine/match";
import type { AnalyzedTrack } from "../engine/types";

const DEFAULTS = ["ignez - i met you", "ignez - a love dream", "anetha - watch us glow"];
const queries = process.argv.slice(2).filter((a) => a !== "--");
const PAGE = 16;

function label(t: AnalyzedTrack): string {
  const g = t.genres.length ? t.genres.join("/") : "untagged";
  return `${g}${t.label ? " · " + t.label : ""}`;
}

function run(seed: AnalyzedTrack, on: boolean): ScoredMatch[] {
  if (on) process.env.CRATE_GENRE_GUARD = "1";
  else delete process.env.CRATE_GENRE_GUARD;
  const r = findMatches(seed, "score", "balanced", PAGE);
  delete process.env.CRATE_GENRE_GUARD;
  return r;
}

let anyRun = false;
for (const q of (queries.length ? queries : DEFAULTS)) {
  const seed = db.findByQuery(q);
  if (!seed) {
    console.log(`\n"${q}" is not in the library - search for it in the app once, then run this again.`);
    continue;
  }
  anyRun = true;
  const off = run(seed, false);
  const on = run(seed, true);

  console.log(`\n${"=".repeat(96)}`);
  console.log(`${seed.artist} - ${seed.title}   ${Math.round(seed.bpm)} BPM`);
  console.log(`${"=".repeat(96)}`);

  // How much of the reachable pool the guard removes, before any ranking
  const reachable = db.findByBpmWindow(seed.bpm, 8).filter((t) => t.id !== seed.id && !!t.previewUrl);
  process.env.CRATE_GENRE_GUARD = "1";
  const blocked = reachable.filter(blockedByGenre);
  delete process.env.CRATE_GENRE_GUARD;
  console.log(`\n  near this tempo: ${reachable.length} playable, guard blocks ${blocked.length} (${reachable.length ? Math.round(100*blocked.length/reachable.length) : 0}%)`);

  console.log(`\n  ${"NOW".padEnd(46)} WITH THE GUARD ON`);
  for (let i = 0; i < PAGE; i++) {
    const a = off[i], b = on[i];
    const fmt = (m?: ScoredMatch) => m ? `${m.score.toFixed(1)} ${(m.track.artist + " - " + m.track.title).slice(0, 38)}` : "(nothing left)";
    const gone = a && !on.some((m) => m.track.id === a.track.id) ? " <" : "  ";
    console.log(`  ${String(i + 1).padStart(2)} ${fmt(a).padEnd(44)}${gone} ${fmt(b)}`);
  }

  const dropped = off.filter((m) => !on.some((x) => x.track.id === m.track.id));
  const gained = on.filter((m) => !off.some((x) => x.track.id === m.track.id));
  console.log(`\n  DROPPED from the first page (${dropped.length}):`);
  for (const m of dropped) console.log(`     ${m.score.toFixed(1)}  ${(m.track.artist + " - " + m.track.title).slice(0, 48).padEnd(50)}${label(m.track)}`);
  console.log(`  MOVED UP to replace them (${gained.length}):`);
  for (const m of gained) console.log(`     ${m.score.toFixed(1)}  ${(m.track.artist + " - " + m.track.title).slice(0, 48).padEnd(50)}${label(m.track)}`);

  const worstOff = off.length ? off[off.length - 1].score : 0;
  const worstOn = on.length ? on[on.length - 1].score : 0;
  console.log(`\n  page filled: ${off.length}/16 -> ${on.length}/16     worst score on the page: ${worstOff.toFixed(1)} -> ${worstOn.toFixed(1)}`);
  if (on.length < PAGE) console.log(`  ^ the guard left this seed short of a full page - that is the cost to watch for`);
}

if (!anyRun) console.log("\nNothing to compare.\n");
