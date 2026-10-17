# QUEUE — what's next, in priority order

Written 2026-10-11. Split into **agreed and ready** (Mahta has said yes, approach decided) and
**not decided yet** (needs her call first).

---

# PART 0 — open from the 2026-10-15 session (do these first, in order)

1. **[Mostly done 2026-10-16]** The server checkout is `31437a4` - the rebuild is the one thing left to
   confirm (`STATE.md` section 1 has the one-liner). Original item:
   **Confirm the live app is on the new version.** `main` holds the tappable waveform (`31437a4`)
   and Mahta was given the deploy command, but she never pasted its output. On the server:
   `cd ~/Crate && git log --oneline -1`. If it is not `31437a4` or later, testers still have the old
   buttons. Undo line if needed: `cd ~/Crate && git checkout f3fcbae && npm run build && pm2 restart crate`.
2. **Tidy the test copy.** A second app is still running on port 3001 and reads the live database.
   `pm2 delete crate-test` stops it; `rm -rf ~/Crate-test` deletes the folder. Ask her first - she
   may want to keep it for testing the next change. If kept: `cd ~/Crate-test && git pull && npm run build && pm2 restart crate-test` refreshes it.
3. **What's New still promises a "Full clip" button** (`src/content/changelog.ts`, the Rafan entry)
   and a 2026-10-01 entry says play "starts on the loudest part". Both are out of date since
   `31437a4`. Testers read this. Needs a short new entry in Mahta's voice - her call on wording.
4. **The start-point blind test has not been run.** `http://crate-ai.duckdns.org/starttest` (or
   `:3001/starttest`). Pass mark 7 of 10, set before listening. Nothing for testers changes unless it
   passes. Note: each search on that page grows the library like a normal search.
5. **The four read-only scripts are still on `claude/clever-meitner-xzpcb6`** (see CHANGELOG
   2026-10-15). Mahta's decision: leave `energytest` behind (recommended - its only purpose died with
   the energy idea), and whether `arrivals` may bring its 13 read-only lines into `engine/db.ts`.
6. **The matching investigation** - the dedicated session. Brief: `handoff/NEXT-SESSION.md`.
   **In progress 2026-10-16:** diagnosis confirmed live (`AUDIT-RESULTS.md`, last section); two switches
   built and off (`MATCHING.md` Part 7) - **then FAILED the listening test, 1 of 4: they stay off.**
   Then **recipes** for the test copy (`MATCHING.md` Part 8): `npm run recipecheck` on the server, then
   Mahta listens on `crate-test` with `CRATE_RECIPE` set - **underground shelved: its changes land at #14-16.**
   **Then the score fix `CRATE_SCORE_TOP` (MATCHING Part 9): built, tested, off - next step is
   `npm run calibrate` on the server. The current, ordered plan is `NEXT-SESSION.md` section 5.**
   Then: the sound-fingerprint research (cost, speed, rights - before any code), and the reference set. Superseded plan: `npm run scenecheck` on the server · listen to its
   pairs · switches on `crate-test` only · Mahta's 20-seed reference set · then the 10.0 ceiling / tie-break.
   Still to run from Phase 0: `npm run notmatch`, `npm run engagement`, `tail -n 50 ~/grow.log`.
   Mahta's working doc: https://claude.ai/code/artifact/b42adf7b-67f1-4bbb-9be6-54774e492e46

---

# PART A — agreed and ready to build

## 1. The leak-stop backtest — prove it before deploying anything

**What it is:** a script that replays every search ever logged in `usage_events` and prints, for
each one, "WOULD HAVE SKIPPED" or "WOULD HAVE GROWN" under a proposed new growth rule. It changes
nothing — it only shows what the rule would have done.

**Why it matters:** 12% of the playable pool is by artists over 50k followers, and 939 of those
tracks arrived as **related artists that nobody chose**. The leak is real. But the fix touches how
the library grows, which is the slowest thing to undo — a bad rule starves the pool for weeks before
anyone notices. The backtest is the cheap way to find out.

**Already decided about the approach:**
- The rule only skips related-artist growth when we **positively know** the seed is not club music.
- **Unknown must grow normally.** If unknown were treated as "skip", growth would die for exactly
  the untagged underground artists Mahta cares most about. This is the whole bias risk and it is
  non-negotiable.
- Growing from the **seed artist's own catalogue** always continues. Only the related-artist fan-out
  is affected — that is where the 939 came from.
- Nothing deploys until Mahta has seen the backtest output.

**How to check it worked:** the script prints a list; Mahta reads it and confirms the skipped
searches look like genuinely off-topic ones (Slipknot, Radiohead) and the grown ones look like real
digging. **Undo:** it's a read-only script, nothing to undo.

---

## 2. Grow from saves, copies and Spotify clicks — not from every typed search

**What it is:** move the growth trigger off "every search" and onto the actions that show real
interest — a save, a copy, a Spotify click.

**Why it matters:** this is the organic version of the leak fix, and Mahta prefers it to a word-list
rule. Her words: *"I mostly rather expanding pool by my users searches... we might be able to make
the grow more organic rather than pushed."* A tester typing "Slipknot" to see what happens is not
the same signal as a tester saving a track.

**Agreed.** Mahta said: *"agree about grow on saved and copied ones or the ones navigate to spotify
which are few yet."*

**Open risk, stated honestly:** there are only **112 saved tracks** across 25 devices. Saves and
Spotify clicks are rare. If growth moves entirely onto them, the pool may stop growing almost
completely. The pool currently adds ~1,600 tracks a day. **This needs a measurement before it
ships:** count saves, copies and Spotify clicks per week from `usage_events`, and compare to the
number of searches per week. If the ratio is tiny, the honest answer is to keep search-growth and
weight the strong signals higher, not replace one with the other.

---

## 3. Play / pause / next / back inside the detail modal

**Update 2026-10-15:** the intro/drop/outro and Full clip buttons are gone (`31437a4`). The only way
to start playback in the modal today is tapping its waveform. This item matters more now.

**What it is:** playback controls in the full-screen track view, so a tester can move through
matches without closing the modal.

**Why it matters:** Mahta asked for it directly: *"right now there is no play pause or next or back
button... integrate them into detail modals, so no closing, they can go next."*

**Already half-there:** `onTogglePlay` is already declared and destructured in `FullScreenPlayer` and
never used. The plumbing for play/pause exists; next/back need the match list index passed in.

**Scope:** front-end only. No matching logic. Low risk.

---

## 4. A combined "under 50k" option on the fan-count filter

**What it is:** the filter currently offers **Any / Underground (under 5k) / Emerging (5k–50k)**.
Underground and Emerging are either/or, so there is no way to say "everything that isn't famous".

**Why it matters:** Mahta wants the default to be *"emerging and underground first."* With today's
options that is impossible — picking Emerging hides all 26,031 under-5k tracks.

**Measured 2026-10-11:** under 5k = 26,031, 5k–50k = 15,574, combined = 41,605 = **88% of playable.**
Only **16** playable tracks have no fan number, so the filter's "drop anything with an unknown fan
count" behaviour costs essentially nothing. I checked this; it is not a guess.

**Where:** `src/components/CompactFilterBar.tsx` (the `FollowerFilterOption` type, currently
`'any' | 'underground' | 'emerging'`) and the filter block in `src/components/DiggingRadar.tsx`
around line 80.

**Decision still needed from Mahta:** whether the new combined option becomes the **default**.
Changing the default changes what every tester sees, which is a matching-visible change — her rule
says it ships behind a visible control defaulting to current behaviour. Recommendation: add the
option now, leave the default on "Any", and let her flip it once she has looked at it.

---

## 5. Labels on the first page

**What it is:** show labels as entry points on the landing page alongside artists.

**Why it matters:** Kave, a power user, asked for it: *"it will be nice if u add labels in first
page, we mostly dig by label and artist more than songs."* The landing page currently offers
genre-shaped suggestions, which contradicts Crate's own advice not to search by genre — Mahta
spotted that contradiction herself.

**Labels discussed:** Drumcode, Dirtybird, Pets Recordings, Trommel, Soundbots, Limousine Dream,
TSOL. Mahta corrected me on genre: **Trommel and TSOL are mostly acid, not techno.** And she is
explicit that Crate is not a techno-only tool: *"im not only look for techno, i want acid funk and
more many not only and only techno."*

**Blocked on:** label coverage was the reason to wait. It is now **78%**, which is high enough.
**What still needs checking:** how many playable tracks each of those seven labels actually has on
the live server, before any of them goes on the landing page. A label with 4 tracks behind it is a
dead end for a tester. Label strings in Deezer are unreliable free text, so the count has to be run,
not assumed.

---

## 6. Easier navigation / "what do I even search" help

**What it is:** something on the landing page that tells a first-time tester what Crate wants from
them — and lets someone who doesn't know what to search just try it.

**Why it matters:** Mahta's words: *"i wanna add something for easier navigation and search so they
know, not genre search and can see the results in matching, some dont know what to search and just
wanna try it out."*

**Pieces discussed, none built:** a "Surprise me" button, recent searches on the landing page, and a
rework of the home-page hierarchy so artists and labels come before genre-shaped tiles.

---

# PART B — not decided yet

## 7. Hand-check BPM against Beatport — 6 tracks

**What it is:** take 6 tracks from Crate, look them up on Beatport, and compare the BPM.

**Why it matters:** Crate measures BPM from a 30-second Deezer clip via ReccoBeats. Beatport's
number comes from the full track. They can disagree. **I told Mahta these are "not wrong, just
measured differently" — and I cannot currently prove that.** If ReccoBeats is actually wrong, every
tempo match in the app is built on a bad number, and that is the most important thing in Crate.
Mahta asked for 6 tracks to check and **the list was never produced.** This is the single cheapest
high-value check in the queue.

## 8. Size `SAME_LABEL_BONUS` from the live pool

Currently 0.08, roughly 0.8 of a point out of 10, **never deliberately chosen**. It is the biggest
single thumb on the scale. Label coverage is now 78%, so it can be measured properly.
`npm run labellift` already exists to listen to its effect. **Matching logic — needs Mahta's
go-ahead before anything changes.**

## 9. Re-check `SCORE_FLOOR` / `SCORE_CEIL` against the live pool

**Ran 2026-10-15:** suggests 0.58 / 1.00 (in use 0.65 / 0.99). It mostly lifts deep matches and
barely moves the top, so it does not answer "too many 10s" - that is a separation problem, not a
scale problem (FEEDBACK 2026-10-15). Not applied.

**2026-10-16:** that 1.00 was an artifact - calibrate read the clamped `rawScore`. Rewritten to read the
real, unclamped strength, and the "too many 10s" fix is now `CRATE_SCORE_TOP` (MATCHING.md Part 9), off
until calibrate is run on the server and Mahta has listened on `crate-test`.

`npm run calibrate` on the server, compare to the current 0.65 / 0.99. **Correction to an earlier
note: these *were* set from a live calibrate run** across 42 seeds (commits `ee001d2`, `7b18069`) —
verified by reading the code. The reason to re-run is different: that calibration was done when the
pool was roughly 31k tracks and it is now 52k, and a bigger pool shifts the score distribution, so
the stretch slowly stops matching reality. Read-only to check; changing them is matching logic.

## 10. The 100–115 BPM shelf

**2026-10-15: 8.5% (4,369 of 51,379 playable). Still stuck.** Not yet known whether testers search
there - check that before building anything.

8.6% of playable, unmoved in nine days while the pool grew by 6,500+ tracks. Growth is not filling
it. **Nothing has been decided and nothing has been built.** Options not yet discussed with Mahta:
seed the growth list with artists who work at that tempo, or accept the shelf is thin and say so in
the UI when a seed lands there.

## 11. Energy and danceability are flat dimensions

Parked from earlier in the session. The suspicion is that these two features barely vary across the
pool, so the 0.15 and 0.1 weights on them are buying almost nothing. **Never measured.** One query
over the live pool settles it.

## 12. Tempo / pitch display — "nudge this up 3.2%"

A DJ told Mahta he downloads a track and changes the tempo in a separate app. The idea is to show
the pitch percentage needed to match the seed, and possibly play the preview at that adjusted tempo.

**Status: brainstorm only, explicitly no edits.** Mahta's words: *"no edits just brainstorming and
critical thinking."* Open questions she raised and we did not finish: which part of which song the
nudge refers to, whether it belongs on the match list or on saved sections, and whether it should
measure top-to-bottom within a saved stack.

## 13. Full tracks instead of 30-second previews

Discussed. Not scoped. Would change what Crate legally and technically is. No decision.

## 13b. "Hidden gems" growth rule — curated, organic expansion

**What it is:** change what a fetch pulls in, for both a tester's search and Mahta's own list
(`npm run add`). Both go through the same code (`growFromArtist` in `engine/discover.ts`), so one
rule covers both.
- The searched / listed artist: always fetched.
- Only the **3 closest related artists**, not 10.
- Skip any related artist **over 15k fans**.
- Under **10k fans**: take more of their tracks. 10k–15k: fewer. Never the whole catalogue.
- Fan count unknown: fetch normally (unknown must grow, same rule as item 1).

**Why:** Mahta wants growth that stays curated while it expands: hidden gems, not famous names.
Today one search can pull up to ~450 tracks from the artist plus 10 related artists, whatever their
size.

**Open questions:** "closest" would mean the first 3 in Deezer's related list. Whether Deezer's order
really means closest is **unchecked**. The exact track counts per tier are not decided yet. Famous
seeds will add almost nothing — accepted as fine for hidden gems.

**Before anything ships:** run it through the backtest (item 1) first — read-only, shows what this
rule would have done to past searches. Changing growth is slow to undo. **Status: Mahta's idea
(2026-10-13), agreed in principle, not built.**

---

# PART C — open investigations (a question, not a task)

## 14. Kave's "less diversity, worse matching" report — UNRESOLVED

A power user has now said **twice**, on two separate occasions, that matching was better a few
nights earlier than it is now. The second time: *"few days ago there were more diversity and matching
and past days it has been less."*

**The cause has never been established.** Candidate explanations, none proven:
- The genre guard went live on 2026-10-07 and tightened again on 10-08 when MusicBrainz tags arrived
  (blocking at 106 BPM went 22% → 30%). Removing 30% of candidates from a thin shelf means the
  replacements are worse. **On one measured page the worst score went 6.4 → 6.0.** This is the most
  likely explanation and it is a known, accepted cost — but it has not been confirmed as what Kave
  is feeling.
- The artist-tag cache bug (fixed 10-09) meant the server used 926 tags for two days while 4,601
  existed, so the guard's behaviour genuinely changed from night to night during that window.
- The pool itself changed — it grew by over 6,500 tracks in the same period.

**Mahta texted him for detail and is waiting on his reply.** Do not close this out as noise, and do
not start changing weights to chase it before his answer arrives. The diagnostic path, if needed, is
the kill switches: `CRATE_GENRE_GUARD` off for one night and ask him directly.

## 15. What the guard *replaced*, not just what it removed

Mahta asked a sharp question that was only half answered: *"how to check the replacements? we are
guarding ok, but is it affecting matchings??"*

`npm run guard` shows what is added and removed. What it does not show plainly is **how much worse
the replacements are** across many seeds — we have exactly one measured data point (6.4 → 6.0 on the
Ignez page). A proper answer is a run over a few dozen seeds comparing the score of each slot before
and after the guard. That number decides whether the guard's cost is acceptable at the shelves where
the pool is thin.

## 16. The 100Hz bad-match case is still open

Mahta searched "100Hz — The Field" and the matches were badly off. **My instrumentalness theory was
wrong** — measured agreement on those matches was 0.76–0.97. The remaining explanation is the
commercial content in the pool, which is consistent with the `npm run origin` findings but has not
been proven for this specific case. Re-run this exact seed after any leak fix and compare.

## 17. MusicBrainz tag coverage is unknown

The full fetch finished (11,610 credited names, ~213 minutes), but **nobody has read the number since**.
The guard's strength depends directly on it. One command on the server:

```
cd ~/Crate && node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('data/crate.sqlite');
console.log('artists with tags', db.prepare('SELECT COUNT(DISTINCT artist) n FROM artist_tags').get().n);
" 2>/dev/null
```

Compare against 1,909 distinct artists in the library. The last figure seen in conversation was
4,601 rows, but that was mid-fetch and counts rows, not artists.

## 18. The ranked label list Mahta asked for was never finished

She asked: *"list the labels available now and rank them based on most famous, mostly genre and kinda
artists."* The labels she and Kave named are Drumcode, Dirtybird, Pets Recordings, Trommel,
Soundbots, Limousine Dream, TSOL. **A ranked list with live track counts was never produced.** It is
needed before any of them goes on the landing page (QUEUE item 5) — a label with four playable tracks
behind it is a dead end for a tester. `npm run labels` is the starting point; Deezer's label strings
are unreliable free text, so the counts must be run, not assumed.
