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
console.log(`\nHOW EACH DIMENSION AGREED (1.00 = identical, 0 = opposite)\n`);
console.log(`  ${"#".padStart(2)} ${"bpm".padStart(5)} ${"key".padStart(5)} ${"acou".padStart(5)} ${"loud".padStart(5)} ${"enrg".padStart(5)} ${"danc".padStart(5)} ${"inst".padStart(5)} ${"val".padStart(5)}   ${"score".padStart(5)}  track`);
for (let i = 0; i < Math.min(12, matches.length); i++) {
  const m = matches[i];
  const sim = (n: string) => {
    const p = m.parts?.find((x) => x.name === n);
    return p ? p.similarity.toFixed(2) : "  - ";
  };
  console.log(
    `  ${String(i + 1).padStart(2)} ${sim("bpm").padStart(5)} ${sim("key").padStart(5)} ${sim("acousticness").padStart(5)} ${sim("loudness").padStart(5)} ${sim("energy").padStart(5)} ${sim("danceability").padStart(5)} ${sim("instrumentalness").padStart(5)} ${sim("valence").padStart(5)}   ${m.score.toFixed(1).padStart(5)}  ${m.track.artist} - ${m.track.title}`.slice(0, 118)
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
