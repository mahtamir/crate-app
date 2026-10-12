# CHANGELOG — what we did in this session

Written 2026-10-11. This is the **engineering** record: every commit, what it was for, and what we
measured. It is not the tester-facing changelog — that is `CHANGELOG.md` at the project root, mirrored
by `src/content/changelog.ts`, written in Mahta's voice for the What's New feed in the app.

All commits listed below were made on branch `claude/amazing-cerf-hwd13y`. On **2026-10-12** that
branch was pushed to **`main`**, which had until then held only the initial scaffold commit. `main`
is now the home branch and the branch is a mirror. Nothing was rewritten or lost — it was a
fast-forward, so every commit hash below is unchanged.

---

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
