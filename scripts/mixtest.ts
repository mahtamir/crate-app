// Known-answer test for src/lib/mix.ts (the pitch gap and key relation shown on cards and in the full-screen view).
//   npx tsx scripts/mixtest.ts
import { keyRelation, pitchGap } from "../src/lib/mix";
import { camelotCompatibility, scoreCandidate } from "../engine/match";

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

console.log("KEY RELATION against the engine's own rule, every pair of the 24 keys");
const keys: string[] = []; for (let n = 1; n <= 12; n++) for (const l of ["A", "B"]) keys.push(`${n}${l}`);
let mismatches = 0, total = 0;
for (const a of keys) for (const b of keys) { total++; const r = keyRelation(a, b); if (!r || r.score !== camelotCompatibility(a, b)) mismatches++; }
check(`all ${total} pairs get exactly the engine's number`, mismatches === 0, `${mismatches} differ`);
const rel = (a: string, b: string) => keyRelation(a, b)!;
check("same key: 8B and 8B -> 'Same key', good", rel("8B", "8B").label === "Same key" && rel("8B", "8B").tone === "good");
check("relative: 8A and 8B -> 'Relative key', good", rel("8A", "8B").label === "Relative key" && rel("8A", "8B").tone === "good");
check("one step on the wheel, with the direction: 8B to 9B is up, 8B to 7B is down, and 12 wraps round to 1", rel("8B", "9B").label === "1 step up" && rel("8B", "7B").label === "1 step down" && rel("12A", "1A").label === "1 step up" && rel("1A", "12A").label === "1 step down");
check("two steps is the energy lift or drop, amber: 8A to 10A up, 8A to 6A down", rel("8A", "10A").label === "2 steps up · energy lift" && rel("8A", "6A").label === "2 steps down · energy drop" && rel("8A", "10A").tone === "ok");
check("diagonal (one step AND the other letter) is amber: 8A to 9B", rel("8A", "9B").label === "Diagonal · riskier" && rel("8A", "9B").tone === "ok");
check("anything further is a clash, red: 8A to 2B, 1A to 7A", rel("8A", "2B").tone === "bad" && rel("1A", "7A").tone === "bad" && rel("8A", "2B").label === "Key clash");
check("a missing or odd key gives null (nothing is shown), not a wrong answer", keyRelation(undefined, "8A") === null && keyRelation("8A", null) === null && keyRelation("13A", "8A") === null && keyRelation("8C", "8A") === null && keyRelation("", "") === null);

console.log("\nPITCH GAP");
check("125 -> 127 is 1.6% faster", pitchGap(125, 127)?.text === "1.6% faster" && pitchGap(125, 127)?.short === "+1.6%", JSON.stringify(pitchGap(125, 127)));
check("128 -> 126 is 1.6% slower (rounded the same way)", pitchGap(128, 126)?.text === "1.6% slower" && pitchGap(128, 126)?.short === "-1.6%", JSON.stringify(pitchGap(128, 126)));
check("the pitch fader goes the OTHER way from the gap: a faster match needs pitch down, a slower one pitch up, a same-tempo one no change", pitchGap(125, 127)?.adjust === "pitch down 1.6%" && pitchGap(128, 126)?.adjust === "pitch up 1.6%" && pitchGap(126, 126)?.adjust === "no pitch change", `${pitchGap(125, 127)?.adjust} | ${pitchGap(128, 126)?.adjust} | ${pitchGap(126, 126)?.adjust}`);
check("126 and 126 is 'Same tempo'; so is a gap too small to matter (126 vs 126.05)", pitchGap(126, 126)?.text === "Same tempo" && pitchGap(126, 126.05)?.text === "Same tempo");
check("half time: a 64 BPM match for a 128 seed is the SAME tempo when mixed at double; 65 BPM is 1.6% faster", pitchGap(128, 64, "half")?.text === "Same tempo" && pitchGap(128, 65, "half")?.text === "1.6% faster");
check("double time: a 128 match for a 64 seed is the same tempo when mixed at half; 130 is 1.6% faster", pitchGap(64, 128, "double")?.text === "Same tempo" && pitchGap(64, 130, "double")?.text === "1.6% faster");
check("zero or missing tempo gives null", pitchGap(0, 125) === null && pitchGap(125, 0) === null && pitchGap(NaN, 125) === null);

console.log("\nPITCH GAP against the engine's own tempo distance (scoreCandidate's bpmDelta), over a spread of seeds and candidates");
const mk = (bpm: number) => ({ id: 1, artist: "A", title: "T", bpm, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10, isrc: null, deezerId: null, deezerArtistId: null, reccobeatsId: null, spotifyId: null, previewUrl: "x", coverUrl: null, artistFans: null, durationSec: 30, releaseDate: null, albumTitle: null, albumId: null, label: null, genres: [], source: "reccobeats", analyzedAt: "2026-01-01", releaseCheckedAt: null }) as any;
const per: Record<string, { n: number; off: number; ratio: number[] }> = { same: { n: 0, off: 0, ratio: [] }, half: { n: 0, off: 0, ratio: [] }, double: { n: 0, off: 0, ratio: [] } };
for (const seed of [70, 90, 100, 120, 125, 128, 135, 140, 150, 174]) for (const d of [-9, -6, -4, -2, -0.5, 0, 0.5, 2, 4, 6, 9]) for (const mult of [1, 0.5, 2]) {
  const cand = (seed + d) * mult;
  const m = scoreCandidate(mk(seed), mk(cand), "balanced");
  if (!m) continue;
  const g = pitchGap(seed, cand, m.tempoRelation);
  const gapBpm = g ? Math.abs((g.pct / 100) * seed) : NaN;
  const row = per[m.tempoRelation]; row.n++;
  if (!g || Math.abs(gapBpm - m.bpmDelta) > 0.06 * Math.max(1, seed / 100)) { row.off++; if (gapBpm > 0) row.ratio.push(m.bpmDelta / gapBpm); }
}
check("same-time matches: our gap in BPM equals the engine's bpmDelta (to rounding)", per.same.n > 50 && per.same.off === 0, `${per.same.n} pairs, ${per.same.off} differ`);
check("half-time matches: the same, exactly", per.half.n > 50 && per.half.off === 0, `${per.half.n} pairs, ${per.half.off} differ`);
// KNOWN ENGINE ASYMMETRY, found 2026-11-12 and left alone on purpose (a matching change needs Mahta's yes and a preview): for a
// double-time match the engine measures the distance in the DOUBLED tempo's units (|2 x seed - candidate|), which is twice the real gap
// at the tempo you mix at, while a half-time match is measured in the seed's units. So the same 6.5% window lets a half-time match
// through at up to 6.5% real pitch gap but a double-time one only up to about 3.2%. This test pins today's behaviour: if it fails,
// the engine changed - check that the change was meant.
const ratios = per.double.ratio.map((r) => Math.round(r * 10) / 10);
check("KNOWN ASYMMETRY: for double-time matches the engine's bpmDelta is about TWICE the real pitch gap", per.double.n > 30 && per.double.off > 30 && ratios.every((r) => r >= 1.8 && r <= 2.2), `${per.double.off} of ${per.double.n} pairs; ratio ${Math.min(...ratios)}-${Math.max(...ratios)}`);

console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
