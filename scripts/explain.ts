// Why did these tracks match this seed?
//
//   npm run explain -- "artist - title"
//
// For the top matches, prints what each dimension contributed and the raw values behind it, next to
// the seed's own. A match that looks wrong to a listener but scores well will show here which
// dimension agreed - and which ones the seed could not offer an opinion on at all. Read-only.
import "dotenv/config";
import * as db from "../engine/db";
import { findMatches } from "../engine/match";

const QUERY = process.argv.slice(2).join(" ");
const seed = QUERY ? db.findByQuery(QUERY) : null;
if (!seed) {
  console.log(QUERY ? `"${QUERY}" is not in the library.` : 'Usage: npm run explain -- "artist - title"');
  process.exit(1);
}

const f = (v: number | null | undefined) => (v === null || v === undefined ? "  - " : v.toFixed(2));
const matches = findMatches(seed, "score", "balanced", 300);

console.log(`\nSEED  ${seed.artist} - ${seed.title}`);
console.log(`  bpm ${Math.round(seed.bpm)}   energy ${f(seed.energy)}   dance ${f(seed.danceability)}   instr ${f(seed.instrumentalness)}   valence ${f(seed.valence)}   acou ${f(seed.acousticness)}   loud ${seed.loudness === null ? "  - " : seed.loudness.toFixed(1)}   key ${seed.pitch === null ? "NONE" : "yes"}   (source: ${seed.source})`);
const rel = db.relatedCoverage();
const seedRelated = seed.deezerArtistId !== null ? db.relatedArtistIds(seed.deezerArtistId).size : 0;
console.log(`  related artists known for this seed's artist: ${seedRelated}   (library covered: ${rel.asked} of ${rel.artists} artists asked)`);
// Why the lift did or did not fire: where this artist's related artists are in the library
if (seed.deezerArtistId !== null) {
  const ids = [...db.relatedArtistIds(seed.deezerArtistId)];
  const where = db.relatedPresence(ids, seed.bpm);
  const withTempo = where.present.filter((p) => p.nearTempo > 0);
  console.log(`  of those ${ids.length}: ${where.notInLibrary} have no tracks in the library at all, ${where.present.length - withTempo.length} have tracks but none playable near ${Math.round(seed.bpm)} BPM, ${withTempo.length} have some that could match`);
  for (const p of where.present.slice(0, 8)) {
    console.log(`      ${p.artist.slice(0, 30).padEnd(30)} ${String(p.tracks).padStart(4)} tracks  ${String(p.playable).padStart(4)} playable  ${String(p.nearTempo).padStart(3)} near tempo`);
  }
}
console.log(`  of the top 30, lifted by "related artist": ${matches.slice(0, 30).filter((m) => m.compared.includes("related artist")).length}`);
// The same search with the lift switched off, to show what it actually changes
process.env.CRATE_NO_RELATED = "1";
const without = findMatches(seed, "score", "balanced", 300);
delete process.env.CRATE_NO_RELATED;
const ids = (list: typeof matches, n: number) => list.slice(0, n).map((m) => m.track.id);
const newOnPage1 = ids(matches, 16).filter((id) => !ids(without, 16).includes(id)).length;
const newInTop50 = ids(matches, 50).filter((id) => !ids(without, 50).includes(id)).length;
const liftedShare = matches.length ? Math.round((100 * matches.filter((m) => m.compared.includes("related artist")).length) / matches.length) : 0;
console.log(`  share of all ${matches.length} matches that got the lift: ${liftedShare}%   (a lift handed to most of the list separates nothing)`);
console.log(`  with the lift vs without:  ${newOnPage1} of the first 16 are different tracks,  ${newInTop50} of the first 50`);
console.log(`\nHOW EACH DIMENSION AGREED (1.00 = identical, 0 = opposite)\n`);
console.log(`  ${"#".padStart(2)} ${"bpm".padStart(5)} ${"key".padStart(5)} ${"acou".padStart(5)} ${"loud".padStart(5)} ${"enrg".padStart(5)} ${"danc".padStart(5)} ${"inst".padStart(5)} ${"val".padStart(5)}   ${"score".padStart(5)}  rel  track`);
for (let i = 0; i < Math.min(12, matches.length); i++) {
  const m = matches[i];
  const sim = (n: string) => {
    const p = m.parts?.find((x) => x.name === n);
    return p ? p.similarity.toFixed(2) : "  - ";
  };
  console.log(
    `  ${String(i + 1).padStart(2)} ${sim("bpm").padStart(5)} ${sim("key").padStart(5)} ${sim("acousticness").padStart(5)} ${sim("loudness").padStart(5)} ${sim("energy").padStart(5)} ${sim("danceability").padStart(5)} ${sim("instrumentalness").padStart(5)} ${sim("valence").padStart(5)}   ${m.score.toFixed(1).padStart(5)}  ${m.compared.includes("related artist") ? " yes" : "  - "}  ${m.track.artist} - ${m.track.title}`.slice(0, 124)
  );
}

console.log(`\nTHEIR OWN VALUES`);
console.log(`  ${"#".padStart(2)} ${"bpm".padStart(4)} ${"acou".padStart(5)} ${"loud".padStart(5)} ${"enrg".padStart(5)} ${"danc".padStart(5)} ${"inst".padStart(5)} ${"val".padStart(5)}  ${"genre/label"}`);
for (let i = 0; i < Math.min(12, matches.length); i++) {
  const t = matches[i].track;
  console.log(
    `  ${String(i + 1).padStart(2)} ${String(Math.round(t.bpm)).padStart(4)} ${f(t.acousticness).padStart(5)} ${(t.loudness === null ? "  - " : t.loudness.toFixed(1)).padStart(5)} ${f(t.energy).padStart(5)} ${f(t.danceability).padStart(5)} ${f(t.instrumentalness).padStart(5)} ${f(t.valence).padStart(5)}  ${[(t as any).genres?.join?.("/"), (t as any).label].filter(Boolean).join(" · ") || "(no genre or label stored)"}`.slice(0, 118)
  );
}
console.log(`
  With no key, acousticness and loudness stand in for it (the acou and loud columns). A seed that has
  a key leaves those two as "-": they are not used for it. A match that is far from the seed on
  acou or loud is what a jazz track among electronic ones looks like.
`);
