// Does Crate's BPM agree with Deezer's? Read-only.
//
//   npm run bpmcheck              100 tracks
//   npm run bpmcheck -- 300       slower, steadier answer
//
// WHY THIS EXISTS
// 99.8% of the library's BPM comes from one source - ReccoBeats' catalog lookup, stored as
// `source = reccobeats`. Only 86 tracks were ever measured from the preview clip. That single number
// drives the tempo gate, which throws out every candidate before scoring, so if it is wrong the rest
// of the engine cannot recover: a 69 BPM record reads as 112 and lands at the top of a 112 BPM page.
//
// A hand-check of six tracks against Beatport on 2026-10-12 had three disagree (69/74/127 against a
// stored 112 for all three). Six is not a rate. This asks Deezer - which keeps a BPM of its own that
// Crate currently uses only as a last resort, and never compares against - for the same tracks, and
// counts how often the two agree.
//
// WHAT AGREEMENT DOES AND DOES NOT MEAN
// Deezer's number is also a catalog figure, not a fresh measurement. Two sources agreeing is weak
// evidence that both are right; two sources disagreeing is strong evidence that at least one is
// wrong, without saying which. So read a high disagreement rate as "the tempo data cannot be
// trusted", and a low one as "no reason to doubt it from here" - not as proof either way. Only a
// hand-check against Beatport or the record itself settles an individual track.
//
// COST AND SAFETY
// Nothing is written: no INSERT, no UPDATE, no DELETE. It reads rows, asks Deezer, prints, exits.
// Deezer's quota is shared with testers' live searches, so this pauses between calls and stops the
// moment Deezer signals a cooldown - a tester mid-search is never made to wait on a diagnostic.
import "dotenv/config";
import * as db from "../engine/db";
import * as deezer from "../engine/deezer";

const SAMPLES = Number(process.argv.slice(2).filter((a) => a !== "--")[0] || 100);
const PAUSE_MS = Number(process.env.CRATE_BPMCHECK_PAUSE_MS || 1200);
/** Within 2% counts as agreement - about a quarter of a beat at 120 BPM. */
const TOL = 0.02;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** How far apart two tempos are, as a share of the larger. */
const gap = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b);

/** How Crate's number relates to Deezer's, when it isn't simply the same. */
function relation(stored: number, dz: number): string {
  if (gap(stored, dz) <= TOL) return "same";
  if (gap(stored, dz * 2) <= TOL) return "Crate double";
  if (gap(stored * 2, dz) <= TOL) return "Crate half";
  if (gap(stored, dz * 1.5) <= TOL) return "Crate 1.5x high";
  if (gap(stored * 1.5, dz) <= TOL) return "Crate 1.5x low";
  return "different";
}

// Spread across the three tempo bands rather than taking the whole sample from one, so the answer is
// about the library and not about whichever shelf happened to be sampled.
const third = Math.ceil(SAMPLES / 3);
const sample = [
  ...db.samplePlayableInBand(0, 115, third),
  ...db.samplePlayableInBand(115, 136, third),
  ...db.samplePlayableInBand(136, 400, third),
].filter((t) => t.deezerId !== null);

async function main(): Promise<void> {
  if (sample.length === 0) {
    console.log("\nNo playable tracks with a Deezer id to check.\n");
    return;
  }


  console.log(`\nComparing Crate's BPM against Deezer's  ·  ${sample.length} tracks, ${PAUSE_MS}ms apart`);
  console.log(`Agreement means within ${(100 * TOL).toFixed(0)}%. Nothing is written.\n`);

  const counts = new Map<string, number>();
  const rows: { stored: number; dz: number; rel: string; who: string }[] = [];
  let askedOk = 0;
  let deezerBlank = 0;
  let failed = 0;
  let stoppedEarly = "";

  for (const t of sample) {
    if (deezer.isQuotaExhausted()) {
      stoppedEarly = `Deezer asked for a cooldown - stopped after ${askedOk + deezerBlank} of ${sample.length}. ` +
        `Try again in about ${Math.ceil(deezer.quotaCooldownSecondsLeft() / 60)} minutes.`;
      break;
    }
    try {
      const full = await deezer.getTrack(t.deezerId as number);
      const dz = typeof full.bpm === "number" ? full.bpm : 0;
      if (!dz || dz <= 0) {
        deezerBlank++;
      } else {
        askedOk++;
        const rel = relation(t.bpm, dz);
        counts.set(rel, (counts.get(rel) ?? 0) + 1);
        rows.push({ stored: t.bpm, dz, rel, who: `${t.artist} - ${t.title}` });
      }
    } catch (e: any) {
      failed++;
      // A quota error starts the cooldown inside the deezer module, so the check at the top of the
      // next turn of this loop is what actually stops the run.
      if (failed <= 3) console.log(`  could not ask about "${t.artist} - ${t.title}": ${e.message}`);
    }
    await sleep(PAUSE_MS);
  }

  const agree = counts.get("same") ?? 0;
  const pct = (n: number) => (askedOk ? `${((100 * n) / askedOk).toFixed(0)}%` : "-");

  console.log(`\nDeezer had a BPM for ${askedOk} of them. (no number: ${deezerBlank}, call failed: ${failed})\n`);
  if (askedOk > 0) {
    console.log(`  agree within ${(100 * TOL).toFixed(0)}%   ${String(agree).padStart(4)}   ${pct(agree)}`);
    for (const [rel, n] of [...counts].filter(([r]) => r !== "same").sort((a, b) => b[1] - a[1])) {
      console.log(`  ${rel.padEnd(18)} ${String(n).padStart(4)}   ${pct(n)}`);
    }

    // The worst disagreements first: those are the ones worth looking up by hand to find out which
    // source is wrong.
    const worst = rows.filter((r) => r.rel !== "same").sort((a, b) => gap(b.stored, b.dz) - gap(a.stored, a.dz));
    if (worst.length) {
      console.log(`\nTHE ${Math.min(15, worst.length)} FURTHEST APART  (look these up to see who is wrong)\n`);
      console.log(`  ${"Crate".padStart(7)} ${"Deezer".padStart(7)}  ${"relation".padEnd(18)} track`);
      for (const r of worst.slice(0, 15)) {
        console.log(
          `  ${r.stored.toFixed(1).padStart(7)} ${r.dz.toFixed(1).padStart(7)}  ${r.rel.padEnd(18)} ${r.who}`.slice(0, 118)
        );
      }
    }
  }
  if (stoppedEarly) console.log(`\n  ${stoppedEarly}`);
  console.log(`
    Two sources agreeing is weak evidence both are right. Two disagreeing is strong evidence one is
    wrong, but not which. A high disagreement rate means the tempo data cannot be trusted as it stands.
  `);
}

main().then(() => process.exit(0), (e) => { console.log(`Failed: ${(e as Error).message}`); process.exit(1); });
