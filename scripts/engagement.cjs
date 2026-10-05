// What testers actually do, from the events the app already logs. Read-only.
//
//   node scripts/engagement.cjs          the last 30 days
//   node scripts/engagement.cjs 7        the last 7 days
//
// Engagement work that starts from a guess about where people stop is how a month gets spent
// polishing a step nobody reaches. Every number here comes from usage_events, which has recorded
// search, play, save, copy and the rest since the first tester.
const { DatabaseSync } = require("node:sqlite");
const path = require("path");

const DB_PATH = process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite");
const DAYS = Number(process.argv[2] || 30);
const since = new Date(Date.now() - DAYS * 86400_000).toISOString();

const db = new DatabaseSync(DB_PATH);
const n = (sql, ...a) => db.prepare(sql).get(...a).n;
const row = (label, value, note) => console.log(`  ${label.padEnd(26)} ${String(value).padStart(6)}  ${note || ""}`);

// The cohort is real accounts only. usage_events also holds rows from test device ids that were
// never registered, and counting those against the devices table gave percentages over 100% and a
// negative "never did anything" - visible nonsense, which is the only reason it was caught.
const COHORT = "device_id IN (SELECT device_id FROM devices)";
const devices = n("SELECT COUNT(*) n FROM devices");
const pct = (x) => (devices ? `${((100 * x) / devices).toFixed(0)}%` : "-");

console.log(`\nLast ${DAYS} days  ·  ${devices} testers with an account\n`);

// The funnel, by PEOPLE rather than by events: one tester searching forty times is one person who
// searched, and counting events instead is how a handful of enthusiasts look like a healthy app.
const did = (...types) =>
  n(
    `SELECT COUNT(DISTINCT device_id) n FROM usage_events
     WHERE event_type IN (${types.map(() => "?").join(",")}) AND created_at >= ? AND ${COHORT}`,
    ...types,
    since
  );

console.log("HOW FAR PEOPLE GET  (how many testers ever did this)");
const searched = did("search");
const played = did("play");
const saved = did("save");
const copied = did("copy_link");
row("searched", searched, pct(searched));
row("played a track", played, pct(played));
row("saved one", saved, pct(saved));
row("copied one", copied, pct(copied), "<- the point of the whole app");
row("left for Spotify", did("spotify_exit"));
// One person who did both is one person, not two
  row("voted on a match", did("dislike", "like"));

console.log("\nCOMING BACK  (the number that decides whether anything else matters)");
const daysActive = (min) =>
  n(
    `SELECT COUNT(*) n FROM (
       SELECT device_id FROM usage_events WHERE created_at >= ? AND ${COHORT}
       GROUP BY device_id HAVING COUNT(DISTINCT substr(created_at, 1, 10)) >= ?
     )`,
    since,
    min
  );
row("used it on 1 day", daysActive(1), pct(daysActive(1)));
row("came back a 2nd day", daysActive(2), pct(daysActive(2)));
row("used it on 5+ days", daysActive(5), pct(daysActive(5)));
row("never did anything", devices - daysActive(1), pct(devices - daysActive(1)));

console.log("\nHOW HARD THEY DIG  (per tester who searched at all)");
const searches = n(`SELECT COUNT(*) n FROM usage_events WHERE event_type='search' AND created_at >= ? AND ${COHORT}`, since);
const plays = n(`SELECT COUNT(*) n FROM usage_events WHERE event_type='play' AND created_at >= ? AND ${COHORT}`, since);
const saves = n(`SELECT COUNT(*) n FROM usage_events WHERE event_type='save' AND created_at >= ? AND ${COHORT}`, since);
const copies = n(`SELECT COUNT(*) n FROM usage_events WHERE event_type='copy_link' AND created_at >= ? AND ${COHORT}`, since);
const per = (x) => (searched ? (x / searched).toFixed(1) : "-");
row("searches each", per(searches), `${searches} in all - an AVERAGE, see the list below`);
row("plays each", per(plays), `${plays} in all`);
row("saves each", per(saves), `${saves} in all`);
row("copies each", per(copies), `${copies} in all`);
console.log(`  ${"saves per search".padEnd(26)} ${(searches ? saves / searches : 0).toFixed(2).padStart(6)}  <- did the search earn anything`);

// An average over a skew is a lie: 21 people "averaging 42 searches each" was a handful of testers
// doing hundreds while most did two or three. The per-person list is what the averages above hide,
// and it is the difference between "everyone digs" and "two people dig, nineteen looked once".
console.log("\nWHO IS ACTUALLY DIGGING  (busiest first)");
const people = db
  .prepare(
    `SELECT u.device_id,
            COALESCE(d.name, '?') AS name,
            COUNT(DISTINCT substr(u.created_at,1,10)) AS days,
            SUM(u.event_type='search')    AS searches,
            SUM(u.event_type='play')      AS plays,
            SUM(u.event_type='save')      AS saves,
            SUM(u.event_type='copy_link') AS copies
     FROM usage_events u JOIN devices d ON d.device_id = u.device_id
     WHERE u.created_at >= ?
     GROUP BY u.device_id ORDER BY searches DESC, plays DESC LIMIT 12`
  )
  .all(since);
console.log(`  ${"who".padEnd(16)} ${"days".padStart(5)} ${"search".padStart(7)} ${"play".padStart(6)} ${"save".padStart(5)} ${"copy".padStart(5)}`);
for (const p of people) {
  console.log(
    `  ${String(p.name).slice(0, 16).padEnd(16)} ${String(p.days).padStart(5)} ${String(p.searches).padStart(7)} ` +
      `${String(p.plays).padStart(6)} ${String(p.saves).padStart(5)} ${String(p.copies).padStart(5)}`
  );
}
const quiet = devices - people.length;
if (quiet > 0) console.log(`  ${`+ ${quiet} more who did nothing`.padEnd(16)}`);

console.log("\nWHEN  (most recent first)");
const byDay = db
  .prepare(
    `SELECT substr(created_at,1,10) AS day, COUNT(*) AS events, COUNT(DISTINCT device_id) AS people
     FROM usage_events WHERE created_at >= ? AND ${COHORT} GROUP BY day ORDER BY day DESC LIMIT 14`
  )
  .all(since);
for (const d of byDay) console.log(`  ${d.day}   ${String(d.people).padStart(3)} people   ${String(d.events).padStart(5)} actions`);
console.log("");
