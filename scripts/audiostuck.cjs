// Lists the times a tap gave up waiting for the phone's sound (the "Sound is held by another app" message), newest first:
// who, when, and what the phone was doing. state = what the audio system said, ran = it had worked before in this visit,
// silentClip = whether the silent-switch override took ("refused" = no), homeScreen = Crate opened from the home screen, ios = version.
//   node scripts/audiostuck.cjs
const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const db = new DatabaseSync(process.env.CRATE_DB_PATH || path.resolve(process.cwd(), "data", "crate.sqlite"));
let rows;
try {
  rows = db.prepare(
    `SELECT e.created_at, d.name, e.detail FROM usage_events e LEFT JOIN devices d ON d.device_id = e.device_id
     WHERE e.event_type = 'audio_stuck' ORDER BY e.id DESC LIMIT 30`
  ).all();
} catch (e) {
  console.log("Could not read the usage log from this database (" + String(e.message || e) + "). Run this from ~/Crate on the server.");
  process.exit(1);
}
if (rows.length === 0) { console.log("No tap has given up waiting for the sound yet."); process.exit(0); }
console.log(`${rows.length} most recent:`);
for (const r of rows) {
  let d = {}; try { d = JSON.parse(r.detail); } catch { /* shown raw below */ }
  console.log(`${r.created_at}  ${(r.name || "?").padEnd(14)} state=${d.state} ran=${d.ran} silentClip=${d.silentClip} homeScreen=${d.homeScreen} ios=${d.ios}`);
}
