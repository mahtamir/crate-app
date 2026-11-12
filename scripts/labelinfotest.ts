// Known-answer test for the label facts lookup (engine/labelinfo.ts). No network: MusicBrainz answers are fixtures shaped like the
// real ones seen when probing the service (field names, and the traps each label showed), and the clock and sleeping are fake.
//   npx tsx scripts/labelinfotest.ts
import fs from "fs";
import os from "os";
import path from "path";
import type { MbLabel } from "../engine/labelinfo";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crate-labelinfo-"));
process.env.CRATE_DB_PATH = path.join(dir, "test.sqlite");

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "  ok   " : "  FAIL "}${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };

type Entry = MbLabel;
const E = (o: Partial<MbLabel> & { id: string; name: string } & Record<string, any>): MbLabel => ({ score: 100, ...o });

async function main() {
  const li = await import("../engine/labelinfo");
  const db = await import("../engine/db");

  // --- names ---
  check("nameKey keeps punctuation", li.nameKey("!K7 Records") === "!k7 records" && li.stripKey("!K7 Records") === "!k7" && li.stripKey("K7 Records") === "k7");
  check("stripKey drops one trailing suffix only", li.stripKey("Warp Records") === "warp" && li.stripKey("Records Records") === "records");
  check("queryNames asks twice only when the name has a suffix", JSON.stringify(li.queryNames("Warp Records")) === JSON.stringify(["Warp Records", "Warp"]) && li.queryNames("Hospital").length === 1);

  // --- User-Agent: generic, no contact unless set ---
  check("User-Agent is generic by default", li.userAgent({}) === "CrateApp/1.0");
  check("User-Agent adds a contact only when the owner sets one", li.userAgent({ CRATE_MB_CONTACT: "me@example.org" }) === "CrateApp/1.0 ( me@example.org )");

  // --- decisions on real-shaped answers ---
  const warpEmpty = E({ id: "w-empty", name: "Warp Records", type: "Production" });                                        // empty shell, no country/area/year
  const warpReal = E({ id: "w-real", name: "Warp", type: "Original Production", country: "GB", area: { name: "Sheffield" }, "life-span": { begin: "1989" }, tags: [{ name: "electronic", count: 9 }, { name: "idm", count: 6 }, { name: "british", count: 5 }, { name: "experimental", count: 3 }, { name: "techno", count: 2 }] });
  let d = li.decide("Warp Records", [warpEmpty, warpReal], { firstYear: 1990 });
  check("Warp Records -> the real 'Warp', Sheffield, 1989", d.status === "found" && d.mbid === "w-real" && d.since === 1989 && d.place === "Sheffield, United Kingdom", JSON.stringify(d));
  check("style tags: commonest first, nationality dropped, at most 3", d.status === "found" && JSON.stringify(d.tags) === JSON.stringify(["electronic", "idm", "experimental"]), d.status === "found" ? JSON.stringify(d.tags) : "");

  check("housekeeping and nationality tags are dropped (english, european, fixme)", JSON.stringify(li.styleTags([{ name: "english", count: 3 }, { name: "european", count: 2 }, { name: "fixme", count: 1 }, { name: "techno", count: 1 }], "Berlin, Germany")) === JSON.stringify(["techno"]));
  check("curly and straight apostrophes are the same name (Spinnin')", li.nameKey("Spinnin\u2019 Records") === li.nameKey("Spinnin' Records") && li.decide("Spinnin' Records", [E({ id: "sp", name: "Spinnin\u2019 Records", country: "NL", "life-span": { begin: "2005" } }), E({ id: "spw", name: "Spinnin' Records White Label", country: "NL" })], { firstYear: 2010 }).status === "found");
  check("name-joke and French nationality tags are dropped", JSON.stringify(li.styleTags([{ name: "alliteration", count: 1 }, { name: "britannique", count: 1 }, { name: "uk garage", count: 1 }], null)) === JSON.stringify(["uk garage"]));
  d = li.decide("!K7 Records", [E({ id: "k7", name: "K7 Records", country: "IT", "life-span": { begin: "1996" } })], { firstYear: 1998 });
  check("!K7 must NOT match the unrelated K7 Records", d.status === "none", JSON.stringify(d));

  d = li.decide("Mute", [E({ id: "mute-real", name: "Mute", country: "GB", area: { name: "London" }, "life-span": { begin: "1978" } }), E({ id: "mute-bl", name: "Mute", type: "Bootleg Production", country: "DE", "life-span": { begin: "1990" } })], { firstYear: 1985 });
  check("Mute: bootleg entry is dropped, real one found", d.status === "found" && d.mbid === "mute-real", JSON.stringify(d));

  d = li.decide("Columbia", [E({ id: "c1", name: "Columbia", country: "US", "life-span": { begin: "1887" } }), E({ id: "c2", name: "Columbia", country: "GB", "life-span": { begin: "1917" } })], { firstYear: 1990 });
  check("Columbia: two real entries -> ambiguous, nothing shown", d.status === "ambiguous", JSON.stringify(d));
  check("the same entry listed twice is not ambiguous", li.decide("X", [E({ id: "x", name: "X", country: "DE", "life-span": { begin: "2001" } }), E({ id: "x", name: "X", country: "DE", "life-span": { begin: "2001" } })], { firstYear: 2005 }).status === "found");

  d = li.decide("Defected", [E({ id: "def", name: "Defected", type: "Original Production" })], { firstYear: 2000 });
  check("Defected: an empty shell (no place, no year) shows nothing", d.status === "none", JSON.stringify(d));

  d = li.decide("WSNWG", [E({ id: "ws", name: "WSNWG", country: "DE", area: { name: "Berlin" }, "life-span": { begin: "2018" }, tags: [{ name: "techno", count: 3 }] })], { firstYear: 2019 });
  check("WSNWG: Berlin, Germany, since 2018", d.status === "found" && d.place === "Berlin, Germany" && d.since === 2018, JSON.stringify(d));

  d = li.decide("Late Label", [E({ id: "late", name: "Late Label", country: "NL", "life-span": { begin: "2015" } })], { firstYear: 2009 });
  check("start year later than our oldest release -> conflict, nothing shown", d.status === "conflict", JSON.stringify(d));
  d = li.decide("Close Label", [E({ id: "cl", name: "Close Label", country: "NL", "life-span": { begin: "2010" } })], { firstYear: 2009 });
  check("one year of slack is allowed", d.status === "found");
  d = li.decide("Unknown Year", [E({ id: "uy", name: "Unknown Year", country: "NL", "life-span": { begin: "2015" } })], { firstYear: null });
  check("no release year in Crate: cannot contradict, so it is allowed", d.status === "found");

  check("low-scoring same name is ignored", li.decide("Nope", [E({ id: "n", name: "Nope", score: 40, country: "FR", "life-span": { begin: "1999" } })], { firstYear: 2000 }).status === "none");
  check("empty answer -> none", li.decide("Nothing Here", [], { firstYear: 2000 }).status === "none");
  check("country only is enough to show", (() => { const r = li.decide("C Only", [E({ id: "co", name: "C Only", country: "JP" })], { firstYear: 2000 }); return r.status === "found" && r.place === "Japan" && r.since === null; })());

  // --- the runner with a fake service, fake clock ---
  const answers: Record<string, { status: number; json: any }[]> = {};
  const urls: string[] = [];
  const uas: string[] = [];
  let clock = 1_000_000; const sleeps: number[] = [];
  const fetchJson = async (url: string, ua: string) => {
    urls.push(url); uas.push(ua);
    const q = decodeURIComponent(url.split("query=")[1].split("&")[0]).replace(/^label:"|"$/g, "");
    const queue = answers[q];
    if (!queue || queue.length === 0) return { status: 200, json: { labels: [] } };
    return queue.length > 1 ? queue.shift()! : queue[0];
  };
  const sleep = async (ms: number) => { sleeps.push(ms); clock += ms; };
  const now = () => clock;
  const ok = (labels: Entry[]) => ({ status: 200, json: { labels } });

  answers["Warp Records"] = [ok([warpEmpty])];
  answers["Warp"] = [ok([warpReal])];
  answers["Hospital"] = [{ status: 503, json: null }, { status: 503, json: null }, ok([E({ id: "h", name: "Hospital", country: "GB", area: { name: "London" }, "life-span": { begin: "1996" }, tags: [{ name: "drum and bass", count: 4 }] })])];
  answers["Late Label"] = [ok([E({ id: "late", name: "Late Label", country: "NL", "life-span": { begin: "2015" } })])];

  const put: any[] = [];
  const S = await li.runLookups({
    labels: [{ label: "Warp Records", tracks: 50, firstYear: 1990 }, { label: "Hospital", tracks: 40, firstYear: 1999 }, { label: "Late Label", tracks: 9, firstYear: 2009 }, { label: "Nobody", tracks: 5, firstYear: 2001 }],
    fetchJson, sleep, now, put: (r) => put.push(r), ua: li.userAgent({}),
  });
  const byLabel = Object.fromEntries(put.map((r) => [r.label, r]));
  check("runner: Warp Records stored as found from the SECOND (shortened) query", byLabel["Warp Records"]?.status === "found" && byLabel["Warp Records"].mbName === "Warp" && urls.some((u) => /query=label%3A%22Warp%22/.test(u)));
  check("runner: 503 twice then success -> found (retried, not failed)", byLabel["Hospital"]?.status === "found" && byLabel["Hospital"].place === "London, United Kingdom", JSON.stringify(byLabel["Hospital"]));
  check("runner: backoff waits 5 s then 15 s after the two 503s", sleeps.includes(5000) && sleeps.includes(15000));
  check("runner: conflict stored as conflict", byLabel["Late Label"]?.status === "conflict");
  check("runner: unknown label stored as none (so it is not asked again)", byLabel["Nobody"]?.status === "none");
  check("runner: summary counts", S.found === 2 && S.conflict === 1 && S.none === 1 && S.error === 0 && S.asked === 4 && S.stoppedEarly === null, JSON.stringify(S));
  check("runner: every request used the generic User-Agent", uas.length > 0 && uas.every((u) => u === "CrateApp/1.0"));

  // spacing: no two requests closer than the gap on the fake clock
  const stamps: number[] = []; clock = 5_000_000;
  const gapFetch = async (url: string, ua: string) => { stamps.push(clock); return fetchJson(url, ua); };
  await li.runLookups({ labels: [{ label: "A1", tracks: 3, firstYear: null }, { label: "A2", tracks: 3, firstYear: null }, { label: "A3", tracks: 3, firstYear: null }], fetchJson: gapFetch, sleep, now, put: () => {}, ua: "t", minGapMs: 1100 });
  const gaps = stamps.slice(1).map((s, i) => s - stamps[i]);
  check("runner: at least 1.1 s between requests", stamps.length === 3 && gaps.every((g) => g >= 1100), JSON.stringify(gaps));

  // a service that is down: stop after N failures in a row, store errors (retried later), do not hammer
  let calls = 0;
  const downFetch = async () => { calls++; return { status: 503, json: null }; };
  const put2: any[] = [];
  const S2 = await li.runLookups({ labels: Array.from({ length: 10 }, (_, i) => ({ label: `L${i}`, tracks: 3, firstYear: null })), fetchJson: downFetch, sleep, now, put: (r) => put2.push(r), maxConsecutiveErrors: 3 });
  check("runner: stops after 3 failures in a row", S2.stoppedEarly !== null && S2.error === 3 && put2.length === 3 && put2.every((r) => r.status === "error"), JSON.stringify(S2));
  check("runner: each failed label was tried 4 times, not endlessly", calls === 12, `calls=${calls}`);

  // a thrown network error counts as trouble, a 404 is a real answer and is not retried
  let n404 = 0;
  const S3 = await li.runLookups({ labels: [{ label: "Gone", tracks: 3, firstYear: null }], fetchJson: async () => { n404++; return { status: 404, json: null }; }, sleep, now, put: () => {} });
  check("runner: a 404 is not retried", n404 === 1 && S3.error === 1);

  // --- the database layer: only label_info is written; skip/resume rules ---
  const raw = new (await import("node:sqlite")).DatabaseSync(process.env.CRATE_DB_PATH as string);
  const F = { bpm: 125, pitch: 0, mode: 1, energy: 0.5, danceability: 0.5, instrumentalness: 0.5, valence: 0.5, acousticness: 0.5, loudness: -10 };
  let n = 0;
  const add = (artist: string, label: string | null, date: string | null, preview: string | null = "https://cdn.dzcdn.net/p.mp3") => {
    const i = n++;
    const t = db.saveTrack({ artist, title: `T${i}`, isrc: `LI${String(i).padStart(10, "0")}`, deezerId: 7_000_000 + i, deezerArtistId: 1 + i, reccobeatsId: null, spotifyId: null, previewUrl: preview, coverUrl: null, artistFans: 10, durationSec: 30, releaseDate: date, albumTitle: null, albumId: null, label: null, genres: [] }, F, "reccobeats");
    if (label !== null) db.attachRelease(t.id, label, []);
  };
  for (let i = 0; i < 4; i++) add(`A${i}`, "Big Label", `${2005 + i}-03-01`);
  for (let i = 0; i < 3; i++) add(`B${i}`, "Medium", "2020-01-01");
  for (let i = 0; i < 2; i++) add(`C${i}`, "Small", "2021-01-01");
  add("D0", "Hidden", "2019-01-01", null); add("D1", "Hidden", "2019-01-01", null); add("D2", "Hidden", "2019-01-01", null);   // no playable tracks: not asked about
  add("E0", "big label", "2001-01-01");                                                                                      // same label, other spelling: folded into Big Label
  const list = db.labelsForLookup(3);
  check("labelsForLookup: biggest first, playable only, min tracks, spellings folded, first year found", JSON.stringify(list.map((l) => [l.label, l.tracks, l.firstYear])) === JSON.stringify([["Big Label", 4, 2005], ["Medium", 3, 2020]]), JSON.stringify(list));

  const before = (t: string) => (raw.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as { c: number }).c;
  const tracksBefore = before("tracks");
  db.labelInfoPut({ label: "Big Label", status: "found", mbid: "bl", mbName: "Big Label", place: "Berlin, Germany", since: 2004, tags: ["techno", "house"], score: 100, note: null });
  db.labelInfoPut({ label: "Medium", status: "ambiguous", mbid: null, mbName: null, place: null, since: null, tags: [], score: null, note: "2 entries" });
  db.labelInfoPut({ label: "Small", status: "error", mbid: null, mbName: null, place: null, since: null, tags: [], score: null, note: "failed" });
  check("labelInfoGet returns a found row", JSON.stringify(db.labelInfoGet("big LABEL")) === JSON.stringify({ place: "Berlin, Germany", since: 2004, tags: ["techno", "house"] }), JSON.stringify(db.labelInfoGet("big LABEL")));
  check("labelInfoGet shows nothing for ambiguous / error / unknown", db.labelInfoGet("Medium") === null && db.labelInfoGet("Small") === null && db.labelInfoGet("Never Heard Of") === null);
  const known = db.labelInfoKnown();
  check("labelInfoKnown reports status per label", known.get("big label")?.status === "found" && known.get("small")?.status === "error" && known.size === 3);
  check("only label_info was written: the tracks table is untouched", before("tracks") === tracksBefore && before("label_info") === 3);

  console.log(failed ? `\n${failed} FAILED` : "\nAll label-info checks passed.");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
