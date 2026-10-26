// What the library has plenty of and what it lacks. Read-only - it only counts.
//
//   node scripts/poolmap.cjs
//
// Run on the server. Counts PLAYABLE tracks only (matching can never return the rest), first by
// tempo in 10 BPM steps, then by style family.
//
// A track's style comes from two weak sources, joined: the genres Deezer keeps on its album (blank
// on about a third of the library) and the tags MusicBrainz gives its ARTIST (one set per artist,
// not per track, and absent for small artists). So a family count is "tracks whose artist or album
// says so", not a verdict on each track. A track can sit in more than one family (a "breaks / drum
// and bass" artist counts in both), so the family numbers do not add up to the total.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const db = new DatabaseSync(DB_PATH, { readOnly: true });

const FAMILIES = [
  ["techno", /techno/],
  ["house", /\bhouse\b/],
  ["tech house", /tech[\s-]?house/],
  ["deep / minimal", /minimal|deep house|microhouse/],
  ["trance", /trance/],
  ["drum & bass / jungle", /drum\s*(&|and|n|'n')?\s*bass|\bdnb\b|\bd&b\b|jungle|liquid funk|neurofunk/],
  ["breakbeat / breaks", /break(s|beat)?\b|big beat|bassline|nu skool/],
  ["UK garage / 2-step", /garage|2[\s-]?step|speed garage/],
  ["dubstep / bass music", /dubstep|bass music|grime|riddim|future bass/],
  ["electro / EBM / industrial", /electro\b|ebm|industrial|body music/],
  ["dark wave / synth", /dark ?wave|cold ?wave|synth[\s-]?(pop|wave)|new wave|italo/],
  ["disco / funk", /disco|nu[\s-]?disco|funk/],
  ["ambient / IDM / downtempo", /ambient|idm|downtempo|trip[\s-]?hop|chillout|braindance/],
  ["acid", /\bacid\b/],
  ["hardcore / hard dance", /hardcore|hard ?techno|gabber|hardstyle|happy hard/],
  ["afro / latin / world", /afro|latin|amapiano|world|tribal|cumbia|reggaeton/],
];

const n = (sql, ...p) => db.prepare(sql).get(...p).n;
const playableSql = "preview_url IS NOT NULL AND preview_url != ''";
const playable = n(`SELECT COUNT(*) n FROM tracks WHERE ${playableSql}`);
const bar = (x, max) => "#".repeat(max ? Math.round((40 * x) / max) : 0);
const pct = (x, of) => (of ? ((100 * x) / of).toFixed(1) + "%" : "-");

console.log(`\n${DB_PATH}   (read-only)`);
console.log(`taken ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
console.log(`playable tracks: ${playable}\n`);

// ---- tempo ----------------------------------------------------------------------------------
console.log("TEMPO  (playable tracks, 10 BPM steps; tracks with no BPM listed last)");
const bins = new Map();
for (const r of db.prepare(`SELECT CAST(bpm/10 AS INTEGER)*10 AS b, COUNT(*) c FROM tracks WHERE ${playableSql} AND bpm > 0 GROUP BY b ORDER BY b`).all()) {
  bins.set(r.b, r.c);
}
const noBpm = n(`SELECT COUNT(*) n FROM tracks WHERE ${playableSql} AND (bpm IS NULL OR bpm <= 0)`);
const maxBin = Math.max(1, ...bins.values());
for (const [b, c] of [...bins.entries()].filter(([b]) => b >= 60 && b < 220)) {
  console.log(`  ${String(b).padStart(3)}-${String(b + 9).padEnd(3)} ${String(c).padStart(6)}  ${pct(c, playable).padStart(6)}  ${bar(c, maxBin)}`);
}
const outside = [...bins.entries()].filter(([b]) => b < 60 || b >= 220).reduce((s, [, c]) => s + c, 0);
if (outside) console.log(`  outside 60-219   ${String(outside).padStart(6)}`);
if (noBpm) console.log(`  no BPM           ${String(noBpm).padStart(6)}`);

// ---- style families -------------------------------------------------------------------------
let tagTable = true;
let tagRows;
try { tagRows = db.prepare("SELECT artist_norm, tags FROM artist_tags WHERE tags IS NOT NULL AND tags != ''").all(); }
catch { tagTable = false; tagRows = []; }
const tagOf = new Map(tagRows.map((r) => [String(r.artist_norm), String(r.tags)]));

const rows = db.prepare(`SELECT artist_norm, deezer_artist_id, genres, bpm FROM tracks WHERE ${playableSql}`).all();
const stat = new Map(FAMILIES.map(([name]) => [name, { tracks: 0, artists: new Set(), bpms: [] }]));
let unknownStyle = 0;
for (const r of rows) {
  const text = `${r.genres || ""}|${tagOf.get(String(r.artist_norm)) || ""}`.toLowerCase();
  if (text === "|") { unknownStyle++; continue; }
  for (const [name, re] of FAMILIES) {
    if (re.test(text)) {
      const s = stat.get(name);
      s.tracks++;
      s.artists.add(r.deezer_artist_id ?? r.artist_norm);
      if (r.bpm > 0) s.bpms.push(r.bpm);
    }
  }
}
const q = (arr, p) => (arr.length ? Math.round(arr[Math.min(arr.length - 1, Math.floor(arr.length * p))]) : "-");

console.log("\nSTYLE FAMILIES  (a track can be in several; so these do not add up to the total)");
console.log(`  ${"family".padEnd(28)} ${"tracks".padStart(7)} ${"artists".padStart(8)}   BPM typical (middle 80%)`);
const sorted = [...stat.entries()].sort((a, b) => b[1].tracks - a[1].tracks);
const maxFam = Math.max(1, ...sorted.map(([, s]) => s.tracks));
for (const [name, s] of sorted) {
  s.bpms.sort((a, b) => a - b);
  const spread = s.bpms.length ? `${q(s.bpms, 0.1)}-${q(s.bpms, 0.9)}  (median ${q(s.bpms, 0.5)})` : "-";
  console.log(`  ${name.padEnd(28)} ${String(s.tracks).padStart(7)} ${String(s.artists.size).padStart(8)}   ${spread.padEnd(26)} ${bar(s.tracks, maxFam)}`);
}
console.log(`\n  playable tracks with NO style info at all: ${unknownStyle}  (${pct(unknownStyle, playable)}) - they are in no family above`);
if (!tagTable) console.log("  (no artist_tags table here: families come from Deezer's album genres only)");
else console.log(`  artists with MusicBrainz tags: ${tagOf.size}`);

// ---- thin spots: each family at each tempo ---------------------------------------------------
console.log("\nTHIN SPOTS  (playable tracks per family and tempo step; blank = none)");
const steps = [];
for (let b = 70; b <= 190; b += 10) steps.push(b);
console.log(`  ${"".padEnd(28)} ${steps.map((b) => String(b).padStart(5)).join("")}`);
for (const [name, re] of FAMILIES) {
  const counts = new Map(steps.map((b) => [b, 0]));
  for (const r of rows) {
    if (!(r.bpm > 0)) continue;
    const text = `${r.genres || ""}|${tagOf.get(String(r.artist_norm)) || ""}`.toLowerCase();
    if (!re.test(text)) continue;
    const b = Math.floor(r.bpm / 10) * 10;
    if (counts.has(b)) counts.set(b, counts.get(b) + 1);
  }
  if (![...counts.values()].some((v) => v)) continue;
  console.log(`  ${name.padEnd(28)} ${steps.map((b) => String(counts.get(b) || "").padStart(5)).join("")}`);
}
console.log("\n  Read across: a family with plenty of tracks overall but empty steps is thin THERE.");
console.log("  A search is tempo-gated (about 6.5% either side), so a seed at 174 BPM only sees the 170 step.\n");
