// What did the pool just take in? Read-only.
//
//   npm run arrivals              everything stored in the last 2 hours
//   npm run arrivals -- 24        the last 24 hours
//
// WHY THIS EXISTS
// Adding artists is the one action in this project that cannot be undone with a switch. `npm run add
// "<artist>" --now` writes to the live database, and growth pulls in the artist's catalogue plus the
// catalogues of whoever Deezer calls related - which is how 939 tracks by artists nobody chose, a
// nu-metal wing, Turkish pop and Brazilian pop got in (`npm run origin`, 2026-10-10).
//
// Before this, the only way to see what an add had done was to compare two `npm run shape` totals,
// which says how MANY arrived and nothing about WHAT. This prints the actual tracks, newest first,
// with the three things that decide whether they belong: how famous the artist is, what genre the
// release carries, and how long the recording is.
//
// HOW TO READ THE FLAGS
//   FAMOUS   artist over 50k followers. Not junk - Carl Cox is real club music - but it eats
//            directly into "records nobody else is playing", which is the whole promise.
//   GENRE    the release carries a tag that is not club music. The genre guard will refuse to show
//            these at match time IF they are tagged, so they are mostly harmless - but they are
//            still rows, and an untagged one of the same kind would not be refused.
//   SHORT    under 90 seconds. Not a track: a snippet, an interlude, or the wrong recording. 628
//            playable rows were already like this on 2026-10-12.
//   NO CLIP  arrived without a preview, so matching cannot reach it at all. Roughly 60% of what
//            growth stores. Judge an add by its playable count, never by rows added.
//
// Nothing is written. No network.
import "dotenv/config";
import * as db from "../engine/db";

const HOURS = Number(process.argv.slice(2).filter((a) => a !== "--")[0] || 2);
const since = new Date(Date.now() - HOURS * 3600_000).toISOString();

/** The same words the genre guard refuses on, kept in step with engine/match.ts by hand. */
const NOT_CLUB = /\b(pop|rock|metal|jazz|blues|folk|country|rap|hip hop|r&b|soul|reggae|latin|african|asian|indian|brazilian|classical|kids|children|sports|comedy|spoken|film scores?|games?|chalga|singer.?songwriter|emo|grunge|ska|gospel|opera|musical)\b/i;

const rows = db.recentlyStored(since);

if (rows.length === 0) {
  console.log(`\nNothing has been stored in the last ${HOURS} hour${HOURS === 1 ? "" : "s"}.\n`);
  process.exit(0);
}

const playable = rows.filter((r) => !!r.previewUrl);
const famous = rows.filter((r) => (r.artistFans ?? 0) > 50000);
const offGenre = rows.filter((r) => NOT_CLUB.test((r.genres ?? []).join(" ")));
const short = rows.filter((r) => (r.durationSec ?? 999) < 90);

console.log(`\nSTORED IN THE LAST ${HOURS} HOUR${HOURS === 1 ? "" : "S"}`);
console.log(`  rows added            ${rows.length}`);
console.log(`  of those playable     ${playable.length}   ${((100 * playable.length) / rows.length).toFixed(0)}%   <- the only ones matching can reach`);
console.log(`  artist over 50k       ${famous.length}`);
console.log(`  non-club genre tag    ${offGenre.length}`);
console.log(`  under 90 seconds      ${short.length}`);

// Grouped by artist rather than listed flat: one add brings in dozens of tracks by a handful of
// artists, and the question being asked is "do these ARTISTS belong", not "does this track".
const byArtist = new Map<string, { tracks: number; playable: number; fans: number | null; genres: Set<string>; labels: Set<string> }>();
for (const r of rows) {
  const key = r.artist;
  const e = byArtist.get(key) ?? { tracks: 0, playable: 0, fans: r.artistFans, genres: new Set<string>(), labels: new Set<string>() };
  e.tracks++;
  if (r.previewUrl) e.playable++;
  if (r.artistFans !== null && (e.fans === null || r.artistFans > e.fans)) e.fans = r.artistFans;
  for (const g of r.genres ?? []) if (g) e.genres.add(g);
  if (r.label) e.labels.add(r.label);
  byArtist.set(key, e);
}

console.log(`\nBY ARTIST  ·  ${byArtist.size} artists, most tracks first\n`);
console.log(`  ${"rows".padStart(5)} ${"play".padStart(5)} ${"fans".padStart(8)}  flags     artist  ·  genre  ·  label`);
const sorted = [...byArtist].sort((a, b) => b[1].tracks - a[1].tracks);
for (const [artist, e] of sorted.slice(0, 40)) {
  const genres = [...e.genres].join("/");
  const flags = [
    (e.fans ?? 0) > 50000 ? "FAMOUS" : "",
    NOT_CLUB.test(genres) ? "GENRE" : "",
    e.playable === 0 ? "NO CLIP" : "",
  ].filter(Boolean).join(" ");
  console.log(
    `  ${String(e.tracks).padStart(5)} ${String(e.playable).padStart(5)} ${String(e.fans ?? "-").padStart(8)}  ${flags.padEnd(9)} ${artist}  ·  ${genres || "no genre"}  ·  ${[...e.labels].slice(0, 2).join(", ") || "no label"}`.slice(0, 150)
  );
}
if (sorted.length > 40) console.log(`  ... and ${sorted.length - 40} more artists`);

console.log(`
  Read the FAMOUS and GENRE rows and decide whether those artists belong in Crate. If a single add
  brought in a wing of something off-topic, that is the related-artist fan-out doing it - put
  CRATE_EXTRAS_PER_ARTIST=0 in front of the next one, and bear in mind that even then each related
  artist still donates the tracks that arrive already playable.

  Nothing here can be undone with a switch. Deciding to stop is the only brake.
`);
