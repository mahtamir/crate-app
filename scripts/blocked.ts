import "dotenv/config";
import * as db from "../engine/db";
import { blockedByGenre } from "../engine/match";
process.env.CRATE_GENRE_GUARD = "1";
const all = db.findByBpmWindow(126, 8).filter((t) => !!t.previewUrl);
const blocked = all.filter(blockedByGenre);
console.log(`near 126 BPM: ${all.length} playable, ${blocked.length} blocked (${Math.round(100*blocked.length/all.length)}%)\n`);
console.log("30 AT RANDOM THAT THE GUARD IS REMOVING — look for anything you'd actually play:\n");
for (const t of blocked.sort(() => Math.random() - 0.5).slice(0, 30))
  console.log(`  ${(t.artist + " - " + t.title).slice(0, 46).padEnd(48)}${(t.genres.join("/") || "untagged").padEnd(20)}${t.label || "no label"}`);
