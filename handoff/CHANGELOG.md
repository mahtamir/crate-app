# CHANGELOG — what we did in this session

Written 2026-10-11. This is the **engineering** record: every commit, what it was for, and what we
measured. It is not the tester-facing changelog — that is `CHANGELOG.md` at the project root, mirrored
by `src/content/changelog.ts`, written in Mahta's voice for the What's New feed in the app.

All commits listed below were made on branch `claude/amazing-cerf-hwd13y`. On **2026-10-12** that
branch was pushed to **`main`**, which had until then held only the initial scaffold commit. `main`
is now the home branch and the branch is a mirror. Nothing was rewritten or lost — it was a
fast-forward, so every commit hash below is unchanged.

---

## 2026-10-16 (matching session, branch `claude/eloquent-cray-qv33za`, not merged)

- **`CRATE_SCORE_TOP`: an honest top for the score, OFF by default** - nothing changes for testers. Set,
  only the 9.0-10 part of the scale is re-spread so 10.0 is rare; numbers, colours and order below 9.0 are
  untouched, and the order changes only among tracks that show the same number today. `npm run calibrate`
  rewritten: reads the unclamped strength (the old "ceiling 1.00" was the clamp), uses testers' recent
  searches, suggests the value, prints where to listen, and stops if its own controls fail.
  **Checked:** default identical to the original code; 10 hand-worked predictions passed, and failed when
  the tie-break was removed; calibrate's three controls passed and rejected a deliberately wrong simulation;
  52k-track run 364 MB peak; build and the startup line checked. Detail: `MATCHING.md` Part 9.
- **Matching recipes for the test copy** (`CRATE_RECIPE`: `today` / `tidy` / `underground`) - unset on
  live, so nothing changes for testers. `tidy` settles exact ties smaller-artist-first instead of by
  database order and drops snippets and mixes; `underground` also leaves out artists over 50k followers.
  `findMatches` split into `scoreCandidates` + `pickMatches` so one scoring serves every recipe.
  **Checked:** default identical to the original code row for row; 10 recipe predictions written before
  the run, all passed; reuse identical to fresh searches over 38,480 rows; `npm run lint` clean.
  Detail: `MATCHING.md` Part 8.
- **`npm run recipecheck`** - each recipe scored against testers' saves and flags, with every saved track
  it would remove named; checked on a library with known saves, flags and an undone flag.
- `scenecheck` now measures the related-artist lift and ignores `CRATE_RECIPE` in its "today" column.

- **Two switches for the scene lift in `engine/match.ts`, both OFF by default** - nothing changes for
  testers. `CRATE_NO_GENRE_BONUS` drops only the shared-genre lift; `CRATE_MAX_PER_LABEL=<n>` caps tracks
  per label like the existing 3-per-artist cap. Why: live measurements the same day (`AUDIT-RESULTS.md`)
  - the genre tag made 31 of 38 page-one promotions, the label lift stacked one imprint onto page one.
  **Checked** on a synthetic library against the old code: known answers predicted before the run
  (genre-sharer 8.2 -> 7.6; cap 2 keeps the best two; no-label tracks never capped), and the default
  identical row for row over 20 random seeds. `npm run lint` clean. Detail: `MATCHING.md` Part 7.
- The two code comments that put the bonuses at "~0.8" and "~0.2" points now say **2.35** and **0.59**.
- **`npm run scenecheck`** (read-only): are the label and genre lifts selective - the test that killed
  MusicBrainz tags, but ranked on sound only so the lifts cannot rig it, with two known-answer controls -
  and what each switch changes on page one, with tracks to listen to.
- `handoff/`: STATE (server facts confirmed 10-16, the new switches and script), MATCHING Part 7,
  AUDIT-RESULTS (10-16 measurements), QUEUE, FEEDBACK.

## 2026-10-15 (session started 2026-10-12, branch `claude/jolly-cerf-ptudnq`, merged to `main`)

- **`da3b8b2`** — Hidden page **`/starttest`**: a blind listening test for one idea. Deezer picks
  which 30 seconds of a song the preview is, so a good match can open on a breakdown while the seed
  sits on its peak. `src/lib/closestStart.ts` finds the stretch of each match's clip whose loudness
  and bass/mid/treble balance sit closest to the seed clip's. The page plays each match two ways
  (0:00 vs that stretch), A/B randomised, and reveals both at the end. **Pass mark set before
  listening: the new start wins 7 of 10.** Testers never see it; nothing in `engine/` changed.
  Checked with a known answer first: a clip with its first 12s turned down to 15% - the method
  started after the quiet part (15.5s). **Mahta has not run the blind test yet. Not built into the
  app; only goes to testers if it passes.**
- **`31437a4`** — **Tap the waveform to play from that spot**, on result cards, the bottom player
  bar and the full-screen player. A track that isn't playing starts from the tapped point. No drag:
  a swipe over a card still scrolls the list. **The intro / drop / outro / Full clip buttons, the
  coloured section strip and the "no intro" note are removed.** The bars themselves are drawn
  exactly as before (Mahta's explicit requirement); only a small dot on the playhead, a hover line
  on desktop and a tap flash were added. The full-screen label now reads "TAP ANYWHERE TO PLAY" -
  that screen still has no play button (QUEUE 3). Files: `src/App.tsx`, `DiggingRadar.tsx`,
  `TrackCard.tsx`, `MiniPlayer.tsx`, `FullScreenPlayer.tsx`, `WaveformPlayhead.tsx`,
  `src/lib/audioEngine.ts` (`playContinuousTrack` takes a `startRatio`).
  **Tested** in headless Chromium at phone size (390px, touch) and desktop against the real app with
  a mocked API and real Deezer clips: every tap check passed. **Mahta checked it by hand** on a
  second copy of the app on the server (`~/Crate-test`, pm2 `crate-test`, port 3001, reading the
  live database) before it was merged.
- **`0885445`** — The 2026-10-12 audit docs (`AUDIT-RESULTS.md`, `POOL-TARGETS.md`, the CLAUDE.md
  rules) copied onto `main`. **Left on `claude/clever-meitner-xzpcb6`:** the `engine/match.ts`
  energy switch (failed a blind test, dead) and the four read-only scripts `bpmcheck`, `energytest`,
  `tagcheck`, `arrivals`. Two of them do not work on `main` as they stand: `energytest` needs the
  dead energy switch (without it both halves print the same page), and `arrivals` needs a 13-line
  read-only function in `engine/db.ts`. Mahta has not decided.
- **Measured live (`npm run calibrate`, 42 random seeds, 2026-10-15):** suggested range 0.58 / 1.00
  against 0.65 / 0.99 in use. With today's range a typical search reads 9.7 at #1, 7.6 at #16. The
  suggestion mostly lifts the deep matches and barely moves the top - **it would not fix the "many
  10s" Mahta saw.** Not applied.
- **Measured live (`npm run explain -- "Ignez - Euphoria"`):** 10 of the top 12 are exactly 138 BPM
  and same key (bpm 1.00, key 1.00); every other dimension 0.80-1.00; five read 10.0. #5 Altinbas -
  Tenacity reads 10.0 with bpm 0.78 / key 0.80, lifted by the related-artist bonus. #2 is Astrix /
  Captain Hook on Iboga (psytrance). **Mahta listened: the numbers agree, the vibe does not** (see
  FEEDBACK.md). Same verdict on Fred again.. - iluv u, which returned drum & bass.

## 2026-10-11

- **`69a6144`** — Added `learner.md` at the project root: Mahta's own notes on how she wants to be
  worked with (short answers, one step at a time, no jargon, show how to check it worked, show how to
  undo it, end with the next step). Added one line at the top of `CLAUDE.md` pointing to it.
- **Measured the live pool** (`npm run shape`): 51,979 stored, 47,136 playable, 1,909 artists,
  preview backlog zero, 100–115 BPM still 8.6%.
- **Measured the fan-count split** on playable tracks: 16 unknown, 26,031 under 5k, 15,574 5k–50k,
  5,515 over 50k. This killed a worry I had raised about the fan-count filter silently hiding tracks
  with no fan number — it hides 16.
- **Verified the deployment facts on the server** (they were previously only remembered, not
  checked): the app is live at **http://crate-ai.duckdns.org**, the pm2 process is called **`crate`**,
  and the single cron entry runs `npm run grow` at **2:17am and 4:17am** into `~/grow.log` — not
  "2am and 4am" as I had written from memory. `CRATE_GENRE_GUARD=1` and `CRATE_GROW_MAX_SEEDS=15`
  are confirmed set; nothing else is.
- **Wrote `handoff/MATCHING.md`** — the whole engine read out of `engine/match.ts` line by line:
  every step of a search in order, every weight and constant, the full commit-by-commit change
  history with the feedback that drove each change, and an honest account of what is weak.
  **Two findings came out of that read:**
  1. The scene bonuses are about **three times larger** than two of the code's own comments claim.
     `SAME_LABEL_BONUS = 0.08` is worth **2.35 points out of 10** after the score stretch, not
     "~0.8 of a point". The comments contradict each other; the "2.4 points" one is correct.
     Nothing was changed — this is a matching constant and needs Mahta's go-ahead.
  2. **`SCORE_FLOOR` / `SCORE_CEIL` *were* calibrated on the live pool** across 42 seeds (commits
     `ee001d2`, `7b18069`). An earlier note in `STATE.md` said this was unverified. That note was
     wrong and has been corrected in both `STATE.md` and `QUEUE.md`.
- **Wrote `handoff/AUDIT.md`** — the brief for a fresh session: what to attack in what order, the
  evidence that already exists, what not to relitigate, and the rules of engagement (audit before
  editing, measure before claiming, never change matching silently).
- **Wrote this `handoff/` folder.**

## 2026-10-10

- **`0d2d95a`** — Added `npm run origin`: traces where every track by a big artist came from, by
  cross-referencing the stored tracks against the searches logged in `usage_events`. Built because
  Mahta asked a question nobody could answer otherwise: *"are those commercials inserted by my
  searches and fetches or user searches? can we know?"*
  **Live result:** 5,341 of 44,385 playable tracks (12%) are by artists over 50k followers.
  939 arrived as a related artist (nobody chose them), 401 from a tester's search, 41 from the seed
  list. A nu-metal wing, Turkish pop and Brazilian pop. Slipknot, Radiohead, Stone Sour and Ice Nine
  Kills were searched by a tester; the rest came in as related artists.
- **`6910ae7`** — Carry Deezer's track id from the picker instead of searching the title again.
  **Fixes the Substaat bug Mahta hit live:** clicking a song in the artist list returned nothing,
  because Crate took the row's title text and asked Deezer to find it — and Deezer cannot find some
  of its own album-page titles by text (`"Substaat - Catch Me (Demo Version)"` → `identify:deezer
  no-data` in the pm2 log). Touched `engine/analyze.ts` (new `analyzeDeezerId`, `deezerId` on
  `TitleCandidate`, adapter loop extracted into a shared `runAdapters`), `server.ts` (the search
  endpoint now accepts a track id), `src/App.tsx`, `src/types.ts`.
  **Not yet confirmed from the app by a human.**
- **`5975e34`** — Added `npm run blocked`: prints 30 random tracks the genre guard is removing, with
  their genre and tags, so the guard can be audited by hand. Mahta ran it and confirmed the removals
  were correct.

## 2026-10-09

- **`2b75da7`** — Reload the artist tags instead of holding them for the life of the server.
  **My bug, found by investigating why Drowning Pool was blocked but Alisia was not.**
  `artistTagMap()` cached the tags forever, so the live server was using 926 tags for two days while
  4,601 existed in the database. Now a 5-minute cache timeout.
- **Pool check** (`npm run shape` + `npm run notmatch`): Mahta reported matching was fine.

## 2026-10-08

- **`a1f9b2d`** — Ask MusicBrainz about people, not about joint credits. **My bug.** The job was
  asking about whole credit strings like "Artist A & Artist B", which MusicBrainz has no entry for.
  1,707 artists became 11,610 names to ask and the tag count flatlined at 926. Added
  `creditedNames()` to split credits into individuals — on a test copy 445 joint credits became 488
  real people. This was about correctness, not speed.
- **`08e615a`** — Ask MusicBrainz what each artist plays, and let the guard use it. New
  `engine/musicbrainz.ts` (`artistTags(name)`, exact normalised-name match only, 503 reported as
  "rate-limiting" rather than "not found"), new `artist_tags` table in `engine/db.ts`, plus
  `artistsNeedingTags()`, `saveArtistTags()`, `artistTagCoverage()`, and `npm run tags` to run the
  fetch. Rate-limited to 1 request per second with a descriptive User-Agent, as MusicBrainz requires.
  **Effect on the guard:** blocking at 106 BPM went from 22% to 30%.

## 2026-10-07

- **`ac60e2e`** — Added the genre guard. `blockedByGenre()` in `engine/match.ts`, behind the
  `CRATE_GENRE_GUARD` environment variable so it can be switched off on the server without a code
  change. Reads Deezer's album genre first, then MusicBrainz artist tags. **Untagged tracks are
  always kept.** A club-version title ("original mix", "remix", "extended", `12" mix`...) overrides
  a non-club genre tag. Any credited artist reading as club music clears the whole track. Also added
  `npm run guard`, which prints A/B lists of exactly what the guard would add and remove.
  **Verified by hand:** all ten tracks it removed from the Ignez test page were correct (Pop,
  Brazilian, Folk, Jazz). **Measured cost:** the worst score on that page went 6.4 → 6.0.
- **`1fa9325`** — Play previews straight through, and stop inventing sections that aren't there.
  **Rafan reported that the intro/drop timings didn't add up. He was right.** Added `structureSpread`
  to `src/lib/audioAnalyzer.ts`: it compares the loudest rolling window against the quietest, and
  below `MIN_STRUCTURE_SPREAD = 0.25` the clip gets one "Full clip" button and `hasStructure: false`
  instead of three invented sections. Intro and outro are capped at `MAX_FLANK_SECONDS = 8` either
  side. Match tracks now default to continuous playback; `FullScreenPlayer` gained `onPlayFullClip`.
- **`6a1ef81`** — Three tester-facing changelog cards for 2026-10-07: previews, the genre guard, and
  the unlocked tracks. The preview card credits Rafan by name (`credit: 'Spotted by Rafan'`) because
  Mahta asked for him to be named specifically.

## 2026-10-06

- **`d92a808`, `6335431`, `06a665e`, `7a6eb54`** — Changelog cards for the day, including crediting
  Himan for the desktop Copy bug. The copy-fix card was dropped and sent as a broadcast instead.
- **`cc1e64b`** — Honour a rate limit instead of throwing the whole grow away.
- **`ccb5175`** — `npm run add --now` works on an artist already in the seed list.
- **`c3a9931`** — `npm run shape` now counts the searches that land without a key.
- **`342ffea`** — Widened what growth takes per artist (`CRATE_EXTRAS_PER_ARTIST`, default 25) and
  let the seed list be edited on the server (`CRATE_SEEDS_PATH`).
- **`666c635`** — `npm run why` reports keyless seeds separately, so their weaker evidence stays
  visible.
- **`f936b74`** — Scene lift only between different artists, and no alternate takes of the seed.
  Without this the label bonus just promoted the seed artist's own back catalogue.
- **`7bff797`** — Back returns to the previous search, and the track screen has a way out.
- **`e8b708b`, `e27b14a`** — `npm run labellift`, to listen to what the scene bonus is doing.
- **`00e9c16`** — Nightly label fill, per album instead of per track, to spend far fewer Deezer calls.
- **`757664a`** — Fixed: Copy on the track screen did nothing with a mouse (Himan's bug).
- **`aff6d01`, `0371a5d`** — Not-a-match review: `npm run notmatch`, with the seed's and the flagged
  track's label and genre side by side.
- **`ad6ad65`** — Save and a flag replaced the two thumbs. The flag asks why, which is the feedback
  that actually drives matching fixes.
- **`42f8083`, `0b14899`, `bc7db6a`, `93e1a25`, `c342208`** — The artist search and picker: the whole
  catalogue, every credited artist, playable clips only, song-first rows, sort and remix filter,
  album and release year on each row, best-followed namesake for ambiguous names, forgiving close
  spellings. Crate never picks between an artist and a song on the user's behalf.
- **`7cffbb9`** — Cards omit missing intro/outro buttons so every card has the same height.

## 2026-10-05

- **`37b1f24`, `e357304`** — Lift matches whose artist Deezer lists as related to the seed's
  (`RELATED_ARTIST_BONUS = 0.04`), and show where a seed's related artists are in the library.
- **`3b9989c`** — Stand in acousticness and loudness when the seed has no key (60/40 split).
- **`1a98652`, `5ae2e2b`, `e37af34`** — `npm run why`, judging a seed's matches against what that
  seed could actually reach, and showing what was measured for a seed next to its score preview.

---

## Artists added to the seed list in this session

24 artists Mahta found on Bandcamp under the labels discussed, added by name through `npm run add`
(which resolves them through Deezer). Plus an earlier batch bringing the seed list to around 175
entries. `seeds.txt` does not shrink as artists are grown — a 7-day re-expand window is what stops
repeats.

## Jobs that were run on the server during this session

- `npm run tags` — the full MusicBrainz fetch, 11,610 credited names at 1 per second, roughly 213
  minutes.
- `npm run previews` — cleared the preview backlog to zero.
- `npm run grow` — plus the nightly cron runs.
