// Known-answer test for the listening lab (engine/lab.ts), on a made-up library in a throwaway database.
//   npx tsx scripts/labtest.ts
// Uses the same planted artists as captest.ts: artist X's closest-sounding tracks (X3, X4) are the ones today's list drops,
// and X1 / X2 are the ones today's list keeps, so which track belongs to which list is known in advance.
import fs from "fs";
import os from "os";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-labtest-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");
for (const k of ["CRATE_SOUND_RERANK", "CRATE_SOUND_CAP_BY_SOUND", "CRATE_POOL_CUTOFF", "CRATE_GENRE_GUARD", "CRATE_HIDE_LABELS", "CRATE_SOUND_MIN_COVERAGE"]) delete process.env[k];

let state = 20261111;
const rnd = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const DIM = 1280;
function toHalf(x: number): number {
  const f = new Float32Array(1); const u = new Uint32Array(f.buffer); f[0] = x;
  const b = u[0], sign = (b >>> 16) & 0x8000; let exp = ((b >>> 23) & 0xff) - 127 + 15; let man = b & 0x7fffff;
  if (exp <= 0) { if (exp < -10) return sign; man = (man | 0x800000) >> (1 - exp); if (man & 0x1000) man += 0x2000; return sign | (man >> 13); }
  if (exp >= 31) return sign | 0x7c00;
  if (man & 0x1000 && ((man & 0x2fff) !== 0x1000 || man & 0x2000)) { man += 0x2000; if (man & 0x800000) { man = 0; exp++; } }
  return exp >= 31 ? sign | 0x7c00 : sign | (exp << 10) | (man >> 13);
}
const halfBytes = (v: number[]) => { const o = new Uint8Array(DIM * 2); v.forEach((x, i) => { const h = toHalf(x); o[2 * i] = h & 0xff; o[2 * i + 1] = h >> 8; }); return o; };
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const unit = (v: number[]) => { const n = Math.sqrt(dot(v, v)); return v.map((x) => x / n); };
function withCosine(sHat: number[], c: number): number[] { let n = Array.from({ length: DIM }, gauss); const p = dot(n, sHat); n = unit(n.map((x, i) => x - p * sHat[i])); const k = Math.sqrt(1 - c * c); return sHat.map((x, i) => c * x + k * n[i]); }

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

async function main() {
  // A lab_rounds table as an EARLIER version made it (no mode column), with one finished-looking round in it, put there before
  // anything opens the database - to check the new column is added and the old round counts as the cap comparison.
  {
    const old = new DatabaseSync(process.env.CRATE_DB_PATH as string);
    old.exec(`CREATE TABLE lab_rounds (id TEXT PRIMARY KEY, seed_id INTEGER NOT NULL, seed_label TEXT NOT NULL, left_variant TEXT NOT NULL CHECK (left_variant IN ('A', 'B')), list_a TEXT NOT NULL, list_b TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE lab_picks (round_id TEXT PRIMARY KEY, pick TEXT NOT NULL CHECK (pick IN ('left', 'right', 'same')), created_at TEXT NOT NULL);`);
    old.prepare("INSERT INTO lab_rounds VALUES ('old-round', 1, 'Old - Round', 'A', '[]', '[]', '2026-11-10T00:00:00Z')").run();
    old.prepare("INSERT INTO lab_picks VALUES ('old-round', 'left', '2026-11-10T00:01:00Z')").run();
    old.close();
  }
  const db = await import("../engine/db");
  const lab = await import("../engine/lab");
  type Features = { bpm: number; pitch: number; mode: number; energy: number; danceability: number; instrumentalness: number; valence: number; acousticness: number; loudness: number };
  const rows: { trackId: number; dim: number; vec: Uint8Array }[] = [];
  let counter = 0;
  const add = (artist: string, title: string, f: Features, vec: number[] | null) => {
    const n = counter++;
    const saved = db.saveTrack({ artist, title, isrc: `LAB${String(n).padStart(9, "0")}`, deezerId: 3_000_000 + n, deezerArtistId: 7_000_000 + n, reccobeatsId: null, spotifyId: null, previewUrl: `https://cdn.dzcdn.net/preview/${n}.mp3`, coverUrl: null, artistFans: 1000, durationSec: 30, releaseDate: "2024-01-01", albumTitle: null, albumId: null, label: null, genres: [] }, f, "reccobeats");
    if (vec) rows.push({ trackId: saved.id, dim: DIM, vec: halfBytes(vec) });
    return saved;
  };
  const PERFECT: Features = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  const L1: Features = { ...PERFECT, bpm: 126, mode: 0, energy: 0.6, valence: 0.6 };
  const L2: Features = { ...PERFECT, bpm: 128, pitch: 6, mode: 0, energy: 0.8, valence: 0.2 };
  const L3: Features = { ...PERFECT, bpm: 130, pitch: 6, mode: 0, energy: 0.9, valence: 0.1, danceability: 0.1, instrumentalness: 0.9 };
  const sHat = unit(Array.from({ length: DIM }, gauss));
  const seedTrack = add("The Seed", "Seed Song", PERFECT, sHat);
  for (let i = 0; i < 120; i++) add(`Filler ${i}`, `Filler Song ${i}`, { bpm: 118 + rnd() * 14, pitch: Math.floor(rnd() * 12), mode: rnd() < 0.5 ? 1 : 0, energy: rnd(), danceability: rnd(), instrumentalness: rnd(), valence: rnd(), acousticness: rnd(), loudness: -14 + rnd() * 8 }, Array.from({ length: DIM }, gauss));
  add("Artist X", "X1", PERFECT, withCosine(sHat, 0.60)); add("Artist X", "X2", PERFECT, withCosine(sHat, 0.30));
  add("Artist X", "X3", L3, withCosine(sHat, 0.98)); add("Artist X", "X4", L2, withCosine(sHat, 0.95)); add("Artist X", "X5", L1, withCosine(sHat, 0.90));
  // A song with NO fingerprint, to check the warning and that both lists are then identical
  const noFp = add("Quiet Artist", "No Print", PERFECT, null);
  db.saveSoundVectors(rows); rows.length = 0;

  const names = (cards: { id: number }[]) => cards.map((c) => db.findByDbId(c.id)!.title);
  const all = (r: { left: { id: number }[]; right: { id: number }[] }) => [...names(r.left), ...names(r.right)];
  const must = (r: ReturnType<typeof lab.generateRound>) => { if (r.ok === false) throw new Error(r.error); return r.round; };

  console.log("THE ROUND");
  const round = must(lab.generateRound({ query: "The Seed - Seed Song" }));
  const leftHasX3 = names(round.left).includes("X3");
  const todayList = leftHasX3 ? round.right : round.left, switchList = leftHasX3 ? round.left : round.right;
  check("the list with the switch holds X3 and X4 (the closest-sounding of artist X) and not X1 or X2", ["X3", "X4"].every((t) => names(switchList).includes(t)) && !names(switchList).includes("X1") && !names(switchList).includes("X2"), names(switchList).filter((t) => t.startsWith("X")).join(","));
  check("today's list holds X1 and X2 (what the old score likes) and not X3 or X4", ["X1", "X2"].every((t) => names(todayList).includes(t)) && !names(todayList).includes("X3") && !names(todayList).includes("X4"), names(todayList).filter((t) => t.startsWith("X")).join(","));
  check("each list is one page (16 or fewer) and the seed itself is not in either", round.left.length <= 16 && round.right.length <= 16 && !all(round).includes("Seed Song"), `${round.left.length} / ${round.right.length}`);
  check("the lists differ, and the count of tracks in only one of them is reported", round.different >= 4, String(round.different));
  const flagged = [...round.left, ...round.right].filter((c) => c.alsoInOther).length;
  check("a track in both lists is marked 'also in the other list'", flagged > 0 && round.left.filter((c) => c.alsoInOther).length === round.right.filter((c) => c.alsoInOther).length, `${flagged} cards`);
  check("each card carries a playable audio address through the app's own proxy", [...round.left, ...round.right].every((c) => c.audioUrl?.startsWith("/api/audio-proxy?url=https%3A%2F%2Fcdn.dzcdn.net")) && round.seed.audioUrl !== null);
  const json = JSON.stringify(round);
  check("BLIND: nothing in what the browser receives says which list is today's (no variant, no sound scores, no 'switch')", !/variant|list_a|list_b|today|switch|cosine|similar|score/i.test(json));
  check("a song not in the library gives a clear error and creates nothing", (() => { const r = lab.generateRound({ query: "Nobody - Nothing At All" }); return r.ok === false && /not in the library/i.test(r.error); })());
  const nf = must(lab.generateRound({ seedId: noFp.id }));
  check("a song with no fingerprint: warned, and both lists are today's (nothing differs)", nf.noFingerprint === true && nf.different === 0 && JSON.stringify(names(nf.left)) === JSON.stringify(names(nf.right)));

  console.log("\nTHE SWITCHES ARE LEFT AS THEY WERE");
  const snap = () => `${process.env.CRATE_SOUND_RERANK ?? "(unset)"}/${process.env.CRATE_SOUND_CAP_BY_SOUND ?? "(unset)"}`;
  const was = snap(); lab.generateRound({ seedId: seedTrack.id });
  check("both unset before: both unset after", was === "(unset)/(unset)" && snap() === was, `${was} -> ${snap()}`);
  process.env.CRATE_SOUND_RERANK = "1"; process.env.CRATE_SOUND_CAP_BY_SOUND = "1"; lab.generateRound({ seedId: seedTrack.id });
  check("both on before (the live setup): both on after", snap() === "1/1", snap());
  process.env.CRATE_SOUND_RERANK = "1"; delete process.env.CRATE_SOUND_CAP_BY_SOUND; lab.generateRound({ seedId: seedTrack.id });
  check("re-rank on and cap off before (live today): same after", snap() === "1/(unset)", snap());
  delete process.env.CRATE_SOUND_RERANK;

  console.log("\nRANDOM SIDES");
  let leftIsSwitch = 0; const N = 60;
  for (let i = 0; i < N; i++) { const r = must(lab.generateRound({ seedId: seedTrack.id })); if (names(r.left).includes("X3")) leftIsSwitch++; }
  check(`over ${N} rounds the switch's list lands on the left a fair share of the time (not always one side)`, leftIsSwitch >= 15 && leftIsSwitch <= 45, `${leftIsSwitch} of ${N}`);
  check("the stored left/right mapping agrees with what was sent", (() => { const r = must(lab.generateRound({ seedId: seedTrack.id })); const v = lab.leftVariantForTest(r.id); return (v === "B") === names(r.left).includes("X3"); })());

  console.log("\nMARKS, PICKS AND THE REVEAL (fresh round)");
  const r2 = must(lab.generateRound({ seedId: seedTrack.id }));
  const idOf = (title: string) => [...r2.left, ...r2.right].find((c) => db.findByDbId(c.id)!.title === title)!.id;
  const l2 = names(r2.left).includes("X3") ? "left" : "right";               // the side the switch's list is on
  const t2 = l2 === "left" ? "right" : "left";                               // today's side
  check("mark X3 yes and X4 yes (only in the switch list), X1 no and X2 no (only in today's)", [lab.setMark(r2.id, idOf("X3"), "yes"), lab.setMark(r2.id, idOf("X4"), "yes"), lab.setMark(r2.id, idOf("X1"), "no"), lab.setMark(r2.id, idOf("X2"), "no")].every((x) => x.ok));
  check("a verdict can be changed and cleared", lab.setMark(r2.id, idOf("X2"), "yes").ok && lab.setMark(r2.id, idOf("X2"), null).ok);
  check("a track that is not in the round, a bad verdict and an unknown round are all refused", !lab.setMark(r2.id, 999999, "yes").ok && !lab.setMark(r2.id, idOf("X3"), "maybe" as any).ok && !lab.setMark("nope", idOf("X3"), "yes").ok);
  check("reopening the round returns exactly the saved ticks", (() => { const m = lab.roundMarks(r2.id); return m[idOf("X3")] === "yes" && m[idOf("X4")] === "yes" && m[idOf("X1")] === "no" && m[idOf("X2")] === undefined; })());
  const pk = lab.setPick(r2.id, l2 as "left" | "right");
  check("picking the switch's side reveals: switch won, the switch's side, and the unique-track tallies", pk.ok && pk.reveal?.pick === "switch" && pk.reveal.todayWas === t2 && pk.reveal.switch.yes === 2 && pk.reveal.today.no === 1 && pk.reveal.today.yes === 0, JSON.stringify(pk.reveal && { pick: pk.reveal.pick, today: pk.reveal.today, switch: pk.reveal.switch }));
  check("an invalid pick is refused", !lab.setPick(r2.id, "middle" as any).ok);

  // Three more rounds with known verdicts so the totals have known answers.
  const play = (pickToday: boolean | "same", yesOnSwitch: number, noOnToday: number) => {
    const r = must(lab.generateRound({ seedId: seedTrack.id }));
    const side = names(r.left).includes("X3") ? "left" : "right";
    const id = (t: string) => [...r.left, ...r.right].find((c) => db.findByDbId(c.id)!.title === t)!.id;
    if (yesOnSwitch >= 1) lab.setMark(r.id, id("X3"), "yes");
    if (yesOnSwitch >= 2) lab.setMark(r.id, id("X4"), "yes");
    if (noOnToday >= 1) lab.setMark(r.id, id("X1"), "no");
    if (noOnToday >= 2) lab.setMark(r.id, id("X2"), "no");
    lab.setPick(r.id, pickToday === "same" ? "same" : pickToday ? (side === "left" ? "right" : "left") : (side as "left" | "right"));
  };
  play(true, 0, 0); play(false, 2, 2); play("same", 1, 0);
  const res = lab.labResults();
  const tot = res.totals;
  check("totals: 5 rounds picked (4 made here + 1 from an earlier version, which was picked 'today'): the switch won 2, today won 2, 1 was a draw", tot.picked === 5 && tot.switchBetter === 2 && tot.todayBetter === 2 && tot.same === 1, JSON.stringify({ picked: tot.picked, switchBetter: tot.switchBetter, todayBetter: tot.todayBetter, same: tot.same }));
  check("totals: would-play on switch-only tracks = 2+0+2+1 = 5; no on today-only tracks = 1+0+2+0 = 3 (round 1 cleared X2)", tot.onlySwitch.yes === 2 + 0 + 2 + 1 && tot.onlyToday.no === 1 + 0 + 2 + 0 && tot.onlyToday.yes === 0 && tot.onlySwitch.no === 0, JSON.stringify({ onlySwitch: tot.onlySwitch, onlyToday: tot.onlyToday }));
  check("rounds that were only generated (never picked) do not count as wins but are listed", tot.rounds > tot.picked && res.rounds.length === tot.rounds);

  check("(before the new comparison) the round made by an earlier version was kept and counts as the cap comparison", lab.labResults(100, "cap").rounds.some((r) => r.id === "old-round" && r.mode === "cap" && r.pick === "today"));
  // The verdict totals only (rounds that were merely generated add to "rounds" and to the track counts, so those are left out).
  const verdictsOf = (t: ReturnType<typeof lab.labResults>["totals"]) => JSON.stringify({ picked: t.picked, a: t.todayBetter, b: t.switchBetter, same: t.same, ty: t.onlyToday.yes, tn: t.onlyToday.no, sy: t.onlySwitch.yes, sn: t.onlySwitch.no });
  const capTotals = verdictsOf(lab.labResults(100, "cap").totals);

  console.log("\nTHE SECOND COMPARISON: SOUND ORDER ON (today) AGAINST OFF");
  // Control, computed straight from the engine with the real switches (not through the lab): the two lists must differ on this
  // library, otherwise nothing below could tell a working comparison from a broken one.
  const { findMatches } = await import("../engine/match");
  const direct = (rerank: boolean) => { const before = process.env.CRATE_SOUND_RERANK; if (rerank) process.env.CRATE_SOUND_RERANK = "1"; else delete process.env.CRATE_SOUND_RERANK; try { return findMatches(db.findByDbId(seedTrack.id)!, "match", "balanced", 400, []).slice(0, 16).map((m) => m.track.id); } finally { if (before === undefined) delete process.env.CRATE_SOUND_RERANK; else process.env.CRATE_SOUND_RERANK = before; } };
  const withSound = direct(true), withoutSound = direct(false);
  check("CONTROL: on this library the engine's page differs with the sound order on and off (so the test can tell them apart)", JSON.stringify(withSound) !== JSON.stringify(withoutSound), `${withSound.filter((x) => !withoutSound.includes(x)).length} tracks only with sound`);
  const sr = must(lab.generateRound({ seedId: seedTrack.id, mode: "sound" }));
  check("the round says it is the sound comparison", sr.mode === "sound");
  const srSide = (ids: number[]) => (JSON.stringify(sr.left.map((c) => c.id)) === JSON.stringify(ids) ? "left" : JSON.stringify(sr.right.map((c) => c.id)) === JSON.stringify(ids) ? "right" : null);
  check("one side is EXACTLY the engine's page with the sound order on, in the same order", srSide(withSound) !== null, String(srSide(withSound)));
  check("the other side is EXACTLY the engine's page with the sound order off, in the same order", srSide(withoutSound) !== null && srSide(withoutSound) !== srSide(withSound), String(srSide(withoutSound)));
  check("BLIND: the sound round also gives nothing away", !/variant|list_a|list_b|today|switch|cosine|similar|score/i.test(JSON.stringify(sr)));
  check("the switches are left exactly as they were after a sound round (unset / unset)", snap() === "(unset)/(unset)", snap());
  process.env.CRATE_SOUND_RERANK = "1"; lab.generateRound({ seedId: seedTrack.id, mode: "sound" });
  check("re-rank on before (the live setup): still on after a sound round", snap() === "1/(unset)", snap());
  delete process.env.CRATE_SOUND_RERANK;
  const nfs = must(lab.generateRound({ seedId: noFp.id, mode: "sound" }));
  check("a song with no fingerprint: both sound-comparison lists are identical and it is flagged", nfs.noFingerprint === true && nfs.different === 0);
  check("an unknown comparison is refused and creates nothing", (() => { const r = lab.generateRound({ seedId: seedTrack.id, mode: "weather" as any }); return r.ok === false; })());
  check("leaving the comparison out means the cap comparison (what every older caller got)", must(lab.generateRound({ seedId: seedTrack.id })).mode === "cap");

  // Verdicts: tracks only in the ON list that I would play, tracks only in the OFF list that I would not. Known answers.
  const sound1 = must(lab.generateRound({ seedId: seedTrack.id, mode: "sound" }));
  const onSide = JSON.stringify(sound1.left.map((c) => c.id)) === JSON.stringify(withSound) ? "left" : "right";
  const offSide = onSide === "left" ? "right" : "left";
  const onOnly = (onSide === "left" ? sound1.left : sound1.right).filter((c) => !c.alsoInOther).map((c) => c.id);
  const offOnly = (offSide === "left" ? sound1.left : sound1.right).filter((c) => !c.alsoInOther).map((c) => c.id);
  for (const id of onOnly) lab.setMark(sound1.id, id, "yes");
  for (const id of offOnly) lab.setMark(sound1.id, id, "no");
  const pk1 = lab.setPick(sound1.id, onSide as "left" | "right");
  check("picking the sound-ON side reveals it as today's and records the mode", pk1.ok && pk1.reveal?.pick === "today" && pk1.reveal.mode === "sound" && pk1.reveal.today.yes === onOnly.length && pk1.reveal.switch.no === offOnly.length, JSON.stringify(pk1.reveal && { pick: pk1.reveal.pick, today: pk1.reveal.today, switch: pk1.reveal.switch }));
  const soundRes = lab.labResults(100, "sound");
  check("sound totals: exactly 1 round picked, today (sound on) better; the unpicked sound rounds are listed but not counted", soundRes.mode === "sound" && soundRes.totals.picked === 1 && soundRes.totals.todayBetter === 1 && soundRes.totals.switchBetter === 0 && soundRes.rounds.every((r) => r.mode === "sound"), JSON.stringify(soundRes.totals));
  check("the two comparisons never mix: the cap verdict totals (picks, would-play, no) are exactly what they were before any sound round", verdictsOf(lab.labResults(100, "cap").totals) === capTotals, `${verdictsOf(lab.labResults(100, "cap").totals)} vs ${capTotals}`);
  check("every round in the cap results is a cap round", lab.labResults(100, "cap").rounds.every((r) => r.mode === "cap"));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} check(s) FAILED.` : "\nAll checks passed.");
  process.exit(failed ? 1 : 0);
}
main();
