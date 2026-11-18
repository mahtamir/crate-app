# NEXT SESSION - scoring and ranking (written 2026-10-22)

**Goal:** make the order and the 0-10 numbers on a match list reflect "same vibe, same scene, same feeling" - what Crate is for
(`GOALS.md`; Mahta, 2026-10-20: "the crate core never was beatmatch"). The first step is already live: since 2026-10-21 the first 80
matches of every search are re-ordered by how the tracks SOUND (Essentia vectors). This session digs into the scoring that sits
under and around that, finds what is still wrong, builds the research helpers to test fixes, and ships only what passes a bar set
BEFORE looking.

Mahta is the owner, **not an engineer, ADHD**: short plain answers, one command per message, "how to check it worked", "how to undo",
end with the next step, say "I haven't checked" when you haven't. Everything runs on the server (`root@srv8359654402:~/Crate`);
her laptop has nothing. Read `../learner.md` before your first reply.

---

## 1. Read, in this order (and say which parts you read in full)

`CLAUDE.md` rule 1 applies: **grep locates, it does not explain.** Read each path end to end before speaking about it; label what you
read in full and what you skimmed, in the same answer.

**Docs (all in `handoff/`, read in full unless noted)**
1. `README.md`, then `STATE.md` (its top note of 2026-10-21 overrides section 1).
2. `SESSION-2026-10-20-POOL-TEST-AND-EARS.md` - **all of it, section 10 first.** What is live, what is unverified, the evidence, the
   open items, the mistakes.
3. `SESSION-2026-10-19-TASTE-TEST.md` - the pick-one-of-three quiz: the ranking did not predict her ear (top beat deep 10 of 20;
   NOT A PASS), her repeats were noisy (42%), the small-artist boost failed blind (9 of 22). Section 10 = what is still untried.
4. `MATCHING.md` (the engine as of 10-11 - verify against the code, it has changed), `AUDIT-RESULTS.md`, `DECISIONS.md` (dead ends:
   do not repeat energy-out-of-score or MusicBrainz scene lift), `FEEDBACK.md`, `GOALS.md`, `QUEUE.md`.

**Code (read in full)**
- `engine/match.ts` - the whole scoring path. Map: `WEIGHT_PRESETS` (balanced = bpm .30, key .20, energy .15, valence .15,
  danceability .10, instrumentalness .10); `tempoWindow` / `tempoMatch` (+-6.5% gate, half/double time x0.55); `camelotCompatibility`;
  `scoreCandidate` (weights, the keyless-seed stand-in, `reach`); `sceneBonus` (same label +0.08 = ~2.35 pts, shared genre +0.02) and
  `RELATED_ARTIST_BONUS` (+0.04); `spreadScore` with `SCORE_FLOOR`/`SCORE_CEIL` = 0.65 / 0.99; `blockedByGenre` (the guard);
  `findMatches` (gate -> guard -> score -> sort by score then bpmDelta -> max 3 per artist -> `rerankBySound` on the first 80);
  `poolCutoff` (test-only replay switch).
- `engine/sound.ts` (vectors, cosine, `SOUND_HEAD` 80, `soundMinCoverage` 0.9, `SOUND_FLOOR`/`SOUND_CEIL` 0.472 / 0.880 **provisional**).
- `engine/db.ts` (`track_sound`, `soundVectors`, `saveSoundVectors`, `soundCoverage`, `findByBpmWindow`), `engine/types.ts`.
- `server.ts` - the search route: `findMatches(seed, sortBy, matchPriority, RANKED_CEILING, alreadyDug)`, what is sent (`match_score` =
  `m.score`, `match_reasoning`, the `sound order:` log line). `src/components/ScoreBadges.tsx` + `TrackCard.tsx`: how the number is shown.
- Context you may need: `engine/discover.ts` (growth; fan-out decides the pool), `engine/adapters.ts` (sources and reliability),
  `engine/analyze.ts`, `engine/normalize.ts`, `engine/filter.ts`, `engine/taste.ts` (the hidden quiz uses `findMatches`).
- Tests/tools you inherit: `scripts/soundtest.ts` (planted-library checks, run it after any change to `findMatches`),
  `soundcompare.ts` (blind today-vs-sound pages, key in /tmp, two controls), `soundimport.ts`, `pageexport.ts`, `poolcompare.ts`,
  `artistreview.ts`, and the older `calibrate`, `explain`, `scores`, `why`, `depth`, `bands`, `notmatch`, `fieldcheck`, `labellift`, `guard`.
  **Caution:** the live `.env` now carries `CRATE_SOUND_RERANK=1`, so any script run with `DOTENV_CONFIG_PATH=/root/Crate/.env` measures the
  NEW order. To diagnose the OLD score put `CRATE_SOUND_RERANK=0` in front of the command (dotenv does not overwrite a value already set,
  and only the exact value `1` switches sound on). Check the first line of any output that says which order it used.
- Data/branches: `claude/pool-vectors-all` (all 51,289 vectors, `checkpoint.py restore`), `claude/pool-worker` (the parallel-machine package),
  `claude/boost` (failed experiment, unmerged). `main` is the home branch.

## 2. What we accomplished in matching (so it is not redone)

- **Found:** the old score cannot hear scene. `npm run explain` readings (10-15) showed key (and weakly tempo) separating candidates while energy/
  valence/danceability/instrumentalness scored 0.8-1.0 for almost any pair that passed the tempo gate (INFERRED from those printouts, see
  `MATCHING.md`). Page one is spread (960 slots, 761 artists).
- **Ruled out:** the 10-06 pool wave (older pool won 3 of 6, FAIL); "hold all fan-out arrivals" (78% of the pool, includes neighbours of
  her curated artists); small-artist boost (FAIL); label bonus untestable at useful size; Mahta's pick-one-of-three ear is too noisy to judge
  ideas (42% repeat) - **use blind page-vs-page and artist-level taste instead.**
- **Built and live:** fingerprints for 51,289 of 53,983 playable tracks; sound re-rank of the first 80; sign-out; one What's New line.
  Evidence (honest): Mahta 7 of 8 (experiment), Dokatanna 6 of 8, Sahar joon 5 sound / 1 today's / 2 same, Mahta on the real app 6 of 7
  (provisional key). The pre-set DJ bar (2 of 3 DJs at 6 of 8) was NOT met; she went live anyway. All runs used the same 8 seeds.
- **Where sound lost:** Front 242 (EBM, 166 BPM), John Tejada, Bloodtone, Finit - never investigated.
- **Measured on the old score:** every candidate has already passed the tempo gate, so the order is decided mostly by key and the small
  bonuses; the displayed range `SCORE_FLOOR`/`CEIL` 0.65 / 0.99 was set with `npm run calibrate` on 42 live seeds (code comment in `match.ts`).

## 3. What is still wrong or unknown (your starting list - verify each, do not trust it)

1. **The old score still chooses the 80 that sound may re-order**, and everything past rank 80 keeps the old order. A great
   sound-match at old rank 150 is invisible. Key is ignored inside the head.
2. **The shown 0-10 for sound lists is provisional** (floor/ceil set from 8 seeds). Never measured on live: ties, how many read 10.0 or 0.0,
   the gap between rank 1 and rank 16, whether the number tells a DJ which to try first.
3. **How often does a search fall back?** (seed without a vector, or fewer than 90% of its head fingerprinted). Count from `pm2 logs crate`:
   lines `sound order: N of M` vs `(fell back ...)`. New tracks have no vector; no top-up tool exists yet.
   **First reading, 2026-10-22 (Mahta pasted it): 16 `sound order:` lines, 6 of them `fell back` (~1 in 3).** NOT A RATE: 16 lines, some searches
   log twice, seeds unknown. **Untested hypothesis:** the main cause is a SEED that was not in the library when the vectors were made (a new
   song someone types in is analysed at search time and has no vector - the server cannot fingerprint it, 957 MB RAM). The log does not say
   which cause it was: add the reason to the log line first (no seed vector / head coverage x%), then count again over a few days.
   **Ideas to test if seed-less fallbacks are common:** a stand-in seed vector from the same artist's other fingerprinted tracks (artist
   centroid); fingerprinting a new seed's 30 s clip off-server on demand (a small cloud service; costs money and needs the licence question
   settled); a lower coverage guard. Check each against blind pages before shipping.
4. The head is capped at 3 tracks per artist **before** the re-rank, so sound cannot bring back a 4th track by the same artist - intended, unverified.
5. Whether tempo, key, scene (label/related) bonuses should still count at all once sound is in. Untested.
6. "Too many different styles on one page" (her words, INFERRED) - is a page's coherence measurable on the vectors (mean pairwise cosine)?
7. Cause of the 10-12..10-19 "slide" is still not established (taste-test doc section 4).

**Log line now says why (built 2026-10-22 on branch `claude/focused-euler-2z55fy`, NOT yet on the server):** each search prints ONE line
`sound order: N of M sent ordered by sound [(fell back ...)] | why: <ordered | no seed vector | head too thin (x of y have a vector) | no candidates> | seed: Artist - Title (id, source, key)`.
Lines logged before the deploy have no `why:`. Count over a few days with `pm2 logs crate --lines 2000 --nostream | grep "sound order:" | grep -o "why: [a-z ]*" | sort | uniq -c`.
Known-answer checks for every reason are in `npm run soundtest`; the switch-off fingerprint is unchanged (e8aa4b2e...).

## 3b. CASE 1 (measured 2026-10-22): Dokatanna, "still the same, anything but related"

Dokatanna (the DJ who picked the sound page on 6 of 8 in the test) told Mahta directly, the night of 10-21, that matches were "still the same"
and unrelated. His searches were looked up (usage_events + `pm2 logs crate` + the database), all read-only, pasted by Mahta:
- **An Avrin - Partying** and **Sterium - Mareca**: both added to the library 2026-10-21 22:05 / 22:01 UTC (AFTER the vectors were exported and
  after the switch went on ~16:30), source `reccobeats-audio` (analysed from the 30 s clip, **key unknown**), **no `track_sound` row**; the log
  shows `sound order: 0 of 64 sent ordered by sound (fell back to the usual order)` for both. So they got the OLD list, and the old score is at
  its weakest for a keyless seed (see the keyless stand-in in `scoreCandidate`).
- Aderal - MCH and Gary Beck - Jump: added 10-18 from the catalogue, both HAVE a vector; what they returned was not shown (the log lookup
  mixed neighbouring searches - the `sound order:` line is printed BEFORE the `seed:` line of the same search).
- n = 2 confirmed fallbacks, both new songs. **Not a rate**, but it matches the hypothesis in section 3 item 3: the songs a DJ digs for are often
  new to Crate, so they never get the sound order, whatever the sound order is worth.
- **Questions this opens (test, do not assume):** how many searches are seeds with no vector (log the reason first); a first search of an unseen
  song always misses - fingerprint it on demand off-server (a small always-on machine with ~2 GB RAM; ~2-6 s per clip; non-commercial licence
  only) vs a stand-in vector (artist centroid, or the mean of the old top-N candidates) vs fast top-ups; and the keyless-seed old score, which
  now decides what these DJs see.

## 3c. Two switches built 2026-11-05 (branch `claude/focused-euler-2z55fy`, default OFF, NOT on the live server)
- `CRATE_SOUND_FLOOR` / `CRATE_SOUND_CEIL` (engine/sound.ts `soundRange()`): re-set the displayed 0-10 without a code change. Unset = the old 0.472 / 0.88.
  Invalid or floor >= ceil = the old numbers. Never changes an order. Value to try comes from `npm run soundcalibrate -- 120`.
- `CRATE_HIDE_LABELS="Label A|Label B"` (engine/match.ts `hiddenLabels()`): tracks on those labels are left out of match lists. Nothing deleted; unset = nothing hidden.
Both have known-answer checks in `npm run soundtest`; the switch-off fingerprint is still e8aa4b2e...

## 3d. Findings and a switch from 2026-11-10 (branch `claude/switches-clean`, default OFF, NOT on the live server)

Measured on the live library with `npm run soundcase` (6 songs picked by hand, 3 re-run after fixes; indicative, NOT a rate):
- The card number is the cosine of two sound vectors on a fixed ruler (0.472 / 0.88, fitted to the best 80 of random seeds). The
  test range 0.29 / 0.89 made non-matches read higher and was dropped: leave the live ruler alone. Live already separates a song
  with no real neighbours (Ignez - A Love Dream, closest in the whole pool 0.844, nothing at 0.85+, rank 1 reads 7.8) from songs
  with real twins (rank 1 reads 9.4-10).
- Of the 24 closest-sounding tracks to three songs, 23 were not in the 400 the engine sends: 13 ranked 1,832-16,770 by the OLD score,
  9 cut by the 3-per-artist cap (which keeps each artist's best 3 BY THE OLD SCORE, before the sound order), 1 blocked by the genre guard.
- Mahta's ears on 10 of the hidden tracks: for John Tejada - Feel It 4 of 6 were tracks she would play (2 yes, 2 yes-kinda); for
  Ignez 1 maybe of 4. One listener, 10 tracks: a signal, not a result.

Switch built: `CRATE_SOUND_CAP_BY_SOUND=1` (needs `CRATE_SOUND_RERANK=1`). Inside the sound-ordered head, each artist keeps the SAME number of
places but they go to the tracks that sound closest (drawn from all of that artist's eligible tracks); the closest take the artist's
earliest places; two versions of one recording never take two places; a track with no vector is never swapped in. Artists with no
track in the head, and the whole tail, are untouched. Falls back exactly as the re-rank does. Checks: `npx tsx scripts/captest.ts`
(known answers + 40-seed properties); the switch-OFF fingerprint from `npm run soundtest -- --hash` must stay e8aa4b2e53c6f3cd1da9cd88a99c0f26d3876482.
Limit to know: an artist whose places are ALL in the tail is not helped (places are fixed by the old order). `npm run soundcase` prints,
per song, which of the 8 closest tracks the switch brings in, how many places it changed and how long it took.
NOT built, NOT decided: widening SOUND_HEAD (the Feel It tracks she liked sit at old-score ranks 1,832 and 4,081, so a modest widening
would not reach them) and a pool-wide sound ranking (reading + scoring ~33k fingerprints took 3-6 s per song; in-memory cost unmeasured).
Also built: `soundscale`, `soundcase`, `votetest`, `admintest`; save + flag now work together; admin Total / Last 7 days switch.

## 3e. Two more things built 2026-11-10 (branch `claude/switches-clean`, default OFF / admin-only, NOT on the live server)

- **Hide the match score: `CRATE_HIDE_SCORES=1`.** The score is still worked out, stored and sent with every match (`match_score`); the app
  just does not draw it. The server tells the app via `GET /api/ui-config` (public, no secrets; the app reads it once at start and shows
  everything if it cannot). With it on, the save and flag buttons take the score's place at the top right of a card, and in the full-screen
  view a "Your call" box replaces the score; the "why this matched" text stays as the hover title. Order is unaffected (the app keeps the
  server's ranking). Checked in a real browser against a fake backend, 390 px and 1000 px wide: 0 score boxes, 12 vote buttons for 6 cards,
  no sideways scroll, no page errors, the reasons panel still opens from the top-right flag.
- **Listening lab: admin page `/admin`, tab Lab** (`engine/lab.ts`, `src/components/LabPanel.tsx`, `scripts/labtest.ts`). For a library song it
  builds two pages - today's, and the same search with `CRATE_SOUND_CAP_BY_SOUND` on - left/right at random. You listen (the app's own audio
  proxy), tick each track would-play / no, pick the better list; only then does it say which was which. Tracks in both lists are left out of
  the tallies. It never calls Deezer or ReccoBeats and writes only `lab_rounds`, `lab_marks`, `lab_picks` (created on first use). Routes
  `/api/admin/lab/*` need the admin password. The two environment variables it toggles are put back exactly as they were (tested).
- Decision pending (Mahta): whether the cap-by-sound switch goes live depends on the Lab verdicts; whether scores stay hidden depends on how the
  power users take it. One change at a time. The 0.29/0.89 score range is dropped; the live ruler stays.

## 3f. Growth and Outreach tabs built 2026-11-11 (branch `claude/switches-clean`, admin-only, reads existing tables, NOT on the live server)

- **What it is:** `engine/insights.ts` (the numbers), admin tabs **Growth** (`src/components/GrowthPanel.tsx`) and **Outreach**
  (`src/components/OutreachPanel.tsx`), `npm run weekly` (`scripts/weekly.ts`, read-only, prints one page), `GET /api/admin/numbers.csv`
  (no names, no query text), test `scripts/insightstest.ts` (planted history with known answers; run `npx tsx scripts/insightstest.ts`).
- **Definitions (read from the code, not assumed):** "active" always means the device ran a `search` event; opening the app is not logged
  and does not count. Retention is per person from their own join day (`devices.created_at`), finished weeks only. "Search led to
  something" = a play, save, copy_link or spotify_exit within 15 minutes of a search on the same device (an estimate, labelled as one).
  A search event is also logged for load-more, so searches are counted distinct by query text per day.
- **Writes:** only two new tables, created on the first write (not on read): internal-device marks and outreach notes. No existing table is
  altered, no existing tile changed. Nothing is sent to anyone; no email or phone is collected or stored.
- **Not built on purpose (need Mahta's yes):** time-spent ping, an optional email field in the app, storing phone numbers, auto-messaging.
- **Not verified:** the numbers on the LIVE data (the data check must be run on the server: `npm run weekly`). Check the "check before you
  quote" lines at the bottom of the weekly output first - devices that joined long before the first recorded event make early weeks read low.

## 4. Research helpers to build first (small, read-only, each with a known-answer control)

1. **`scripts/labcopy.ts`** - on the server, write a RESEARCH COPY with only public music data (tracks, `track_sound`, `artist_related`,
   `artist_tags`; **no** `usage_events`, devices, feedback, saved) via `VACUUM INTO` + dropping user tables; serve it once from `dist/` under a
   random name so the cloud session can fetch it over http (done before with the id list); Mahta deletes it after. Label every number from it
   "research copy of <date>". This lets scoring variants run offline at cloud speed (the server has 957 MB and cannot run experiments).
2. **(BUILT 2026-10-22, branch `claude/focused-euler-2z55fy`, not yet run live: `npm run soundcalibrate`, `-- --selftest` for the made-up library; tolerance of its 8-seed control fixed at 0.03 before any live run)** **`scripts/soundcalibrate.ts`** - over >= 40 random live seeds: distribution of the shown score at ranks 1, 5, 16, 64; share reading 10.0
   or 0.0; ties; head coverage per seed; recommended floor/ceil. Control: the 8 known seeds must reproduce the p5/p99 in `engine/sound.ts`.
3. **`scripts/ranklab.ts`** - run N named ranking variants (env or flag, default = today's behaviour byte for byte) on a seed list and print
   per variant: page one, overlap with today's, mean pairwise cosine of page one, artist/label spread, share of rank-1..16 from outside the old
   top 80. Test with a planted library as `soundtest.ts` does.
4. **`soundcompare --html`** - generate the phone A/B page (see `handoff/tests/sound-engine-test.html`: in-page Deezer player, answers string,
   per-person, key never in the file) straight from engine output, so nobody hand-builds pages again. Seeds: pull FRESH ones from tester searches
   (`artistreview.ts` already reads `usage_events`) plus the four seeds where sound lost.
5. **(BUILT 2026-10-22 on branch `claude/focused-euler-2z55fy`: `npm run soundmissing -- --hours 24`, read-only, `--selftest` has known answers; shows what came in per day (added / playable / fingerprinted / playable without), who brought it in (the artist grown from vs its saved Deezer neighbours, by artist id, from expanded_artists + artist_related), what a fan limit on neighbours would have removed, last searches with NEW SONG / no-fingerprint / artist-only markers, and the missing-fingerprint split by day/tempo/source/artist. First live run 2026-10-23 (24 h): 174 added, all within 10 min after searches by one tester; its artist labels were wrong (joint credits) and were fixed on 10-25. Still to do from this helper: the coverage line in the admin pool view.)** **`scripts/soundmissing.ts`** + a coverage line for the admin pool view: playable tracks with no `track_sound` row, by tempo band and by age;
   the top-up job runs OFF the server (`claude/pool-worker` package, `worker/setup.sh`, ~1,000 tracks per 10 min per machine).
6. **Offline label check:** her artist-review labels (40 yes / 18 no / 2 unsure, `SESSION-2026-10-20...` section 4) against a variant's page one:
   share of yes-artists. **Selection bias:** only artists that old page one showed were labelled - say so every time.

## 5. Action plan (each step: pre-register the bar, measure, then decide; never change matching silently)

- **Phase 0 - orient (no changes).** Read section 1. Verify the live state with Mahta's pasted output (do not assume): app at `ae9b93c`+,
  `sound order:` lines present, `track_sound` count. Report back in 10 lines what you read in full and what you did not.
- **Phase 1 - measure the live score as it is now.** Helpers 2 and the fallback rate from the logs. Output: one short table and a plain-words
  verdict on the 0-10 numbers. Fix `SOUND_FLOOR`/`CEIL` only from this (provisional today).
- **Phase 2 - research lab.** Helpers 1, 3, 4, 5. Then test variants offline, one change at a time:
  A. candidate pool wider than 80 for the sound re-rank (200 / 400);
  B. sound as the main term with key and tempo as soft terms (grid of weights), vs sound-only;
  C. dropping energy/valence/danceability/instrumentalness from the ordering inside the head;
  D. whether label/related-artist bonuses still help or hurt next to sound;
  E. page coherence / diversity on vectors (e.g. avoid near-duplicate versions of one track such as "Foreign Whispers" twice on a page);
  F. what the displayed 0-10 should mean (sound similarity, or rank within the page).
  Offline numbers only SELECT candidates for a blind test; they are never the verdict.
- **Phase 3 - blind human test.** For the best one or two variants: blind page-vs-page on the phone page, Mahta + at least 3 DJs (each scored
  alone, never merged), >= 12 FRESH seeds (not the original 8), bar fixed first (e.g. wins on at least 75% of chosen seeds with a lower
  bound above 50%), a known-answer control (a page vs itself, and a deliberately bad page that must lose). Say how many, how chosen, how sure.
- **Phase 4 - ship behind a switch, default off,** same pattern as `CRATE_SOUND_RERANK` (planted-library test, byte-identical when unset,
  log line, one-line undo, handoff update). Deploy only on Mahta's yes; the deploy recipe is in `STATE.md` and section 10 of the pool-test doc.

## 6. Rules that cost the most to learn (full text in `CLAUDE.md`)

- Never quote a library number from a local/stale copy; get it from the live server (`npm run shape`, `/api/admin/pool`) or label it stale.
- After ONE wrong explanation the next move is a measurement or a full read, never a second theory.
- A tool you build must contain a case whose answer you already know.
- Say how many, how they were chosen, and how confident, in the same breath; a sample drawn from where a problem is expected is "not a rate".
- Background jobs: use tracked background tasks and say what you cannot see (untracked ones died silently on 10-21).
- Deezer quota is shared with live searches; any background job stops on `deezer.isQuotaExhausted()`.
- Licence: Essentia AGPL-3.0, models CC BY-NC-ND 4.0, non-commercial. **Ask MTG-UPF before charging, ads or going public.**
- Do not push to `main` or deploy without Mahta's explicit yes; develop on the branch the session gives you, then ask.

## 3g. Lab: second comparison "Fingerprints on / off" (2026-11-12, branch `claude/switches-clean`, admin only)

- The Lab now has a toggle. **Cap switch** (as before): today's list vs the same search with `CRATE_SOUND_CAP_BY_SOUND` on. **Fingerprints on / off**:
  today's list (sound order ON, as live is) vs the same search with the sound order OFF (old score order; also what a seed with no fingerprint gets).
  Side is random and hidden until a pick, as before. The totals never mix the two comparisons (`lab_rounds.mode`).
- One column added to the Lab's own table `lab_rounds` (`mode`, default `cap`), added on first use if the table is older. No other table touched.
- Tested in `scripts/labtest.ts`: each side equals the engine's page called directly with the switch set, in the same order, with a control that the
  two pages differ on the test library; switches restored; old-schema table migrated; totals separate. Also browsed at 390 and 1100 px.
- Not measured: how often live falls back to the old order (seed without a fingerprint, or under 90% coverage in the head).

## 3h. Label and artist pages (2026-11-12, branch `claude/switches-clean`, both OFF by default)

- `CRATE_LABEL_PAGES=1`: label names (cards, Your Search box, full-screen view) open a page of the ARTISTS with playable tracks on that label in
  Crate's library, with fan count and newest release date on that label; sort Newest / Most fans / A-Z. `CRATE_ARTIST_PAGES=1`: artist names
  open an artist page: their playable tracks (play button on each, tap = full-screen), the labels they appear on, BPM/key/year, sort Newest / BPM /
  A-Z. Either off: nothing tappable, its route answers 404. `/api/ui-config` reports `labelPages` and `artistPages`.
- Data: `engine/db.ts` `labelArtists` and `artistPage` (read-only; no Deezer or ReccoBeats calls). Artists are grouped by `deezer_artist_id` (a track
  credited to someone as a secondary name under another artist's id is not on their page); a track with no id falls back to the artist name.
  Capped at 600 artists / 300 tracks (totals still true). Tests: `scripts/labeltest.ts`, `scripts/artisttest.ts` (planted answers).
- App: `src/lib/browse.ts` is a stack of open pages (label -> artist -> label ...); Back and the close button peel one at a time; any search closes
  them all; a page opened from inside the full-screen view closes it; a track opened from a page sits ABOVE the pages (`elevated`).
- Events: `label_open` and `artist_open` are written server-side for known devices (detail = the name). They are not in the admin tiles yet.
- Not verified: a tap on an artist on the label page when artist pages are OFF runs a normal search (no internet in the test setup, so the
  results were not seen); real audio on the play buttons; how many live artists have only 1-3 stored tracks (run a read-only count first).

## 3h-2. One list of an artist's songs on both screens (2026-11-18, branch `claude/switches-clean`, OFF by default)

- **The problem it fixes:** the search screen's "N tracks by <artist>" list came live from Deezer (up to 40 songs, newest 10 albums), while the artist profile
  showed only what Crate had stored with a play clip - so a tester saw 31 on one screen and 4 on the other. They were never the same list by design.
- **`CRATE_ARTIST_CATALOGUE=1`** (only exactly "1"; read at server start, so `pm2 restart crate` after changing `.env`). Off: neither screen changes at all.
  On: both screens are built from `engine/artistList.ts` - Deezer's list + any song Crate holds by that artist that Deezer's list lacks. Songs Crate has
  analysed are the profile's rows; the rest are "Not in Crate yet" below them (reworded from "Not analysed yet" 2026-11-18: a tap analyses AND saves the song) (play Deezer's own clip; a tap digs from the song, and Crate analyses it then).
  "Show older releases" asks for the next ten albums. The profile header and the search banner come out as the SAME number (tested, see below).
- **Deezer cost:** a first open of an artist = about 12 Deezer calls (top tracks + album list + up to 10 albums) - measured from the build sandbox: 0.6-0.9 s;
  the answer is kept in memory for 12 hours (play links expire after about a day), so the second open costs none. Kept per server process (a restart
  empties it). NOT kept when empty or incomplete (a quota refusal halfway), never asked for while `deezer.isQuotaExhausted()`; then the profile shows a
  note and only the analysed songs, the search screen falls back to the old live call. Older pages drop anything an earlier page already showed (id or title).
- **The artist's Deezer id** for the profile comes from tracks where that artist is the FIRST credit (`engine/db.ts` `artistPage().deezerArtistId`); a guest
  credit never owns a profile, or someone else's catalogue would land on their page. No profile id of their own = the profile stays as it was.
- **Cap is still 40 songs / 10 albums per page** (page 2 = next ten albums). Not "all songs" for a big artist.
- **Log lines:** `[CATALOGUE] artist <id> page <n>: <songs> songs, asked Deezer, <ms> ms, kept|not kept (...)` for every real Deezer ask;
  `[CATALOGUE] <name>: profile without Deezer's list (busy|unavailable ...)` when it fell back.
- **Check on the server:** `npx tsx scripts/artistlistlive.ts "Artist Name"` (real Deezer + the real library: calls, time, kept-list proof, and whether
  search = profile). Tests with planted answers: `scripts/artistlisttest.ts`; the old `scripts/artisttest.ts` still passes.
- **Not verified:** a real phone; live Deezer quota under real traffic; how many "not analysed" songs fail to analyse (no data) when tapped.

## 3i. Artist size titles, label bios, simpler pages (2026-11-12, branch `claude/switches-clean`)

- **No raw fan counts shown anywhere in the app.** Artists get a size title from their Deezer fans, in the same bands the follower filter uses
  (`engine/filter.ts` `artistSize`, mirrored in `src/lib/artistSize.ts`): under 5,000 = Hidden gem, 5,000-50,000 = Rising, over 50,000 = Established,
  no title when unknown. Shown on the label page rows, the artist page header and the artist picker. `/api/label` and `/api/artist` send the title,
  never the number. The filter dropdown now reads "Artist size: Any / Hidden gems · under 5K fans / Rising · 5K to 50K fans" (values unchanged, so
  the server filter is untouched). There is no "Established" filter option (it never existed); adding one changes what the filter returns.
- **Label and artist pages are plainer:** no dates, no sort buttons, no per-label track counts, no years on track rows. The label page lists artists
  A to Z; the artist page lists tracks newest release first.
- **Label bios:** `engine/labelBios.ts`, hand-written for the 15 biggest labels in the live library (Hospital, Warp, Ninja Tune, Critical, Defected,
  Mute, Armada, Shogun Audio, Kompakt, Columbia, RAM, Out of Line, !K7, Shall Not Fade, XL), from sources checked 2026-11. A label with no entry
  shows no bio; nothing is generated. Facts the sources disagreed on were left out. To add one: more than one source, keep it short, set `checked`.
  Re-check old ones. Tests in `scripts/labeltest.ts` (names match however spelled, no two bios share a name, length and date format).

## 3j. Name-based artists, label facts, Popularity / Order controls (2026-11-12, branch `claude/switches-clean`)

- **An artist on the label and artist pages is a NAME** (the first-named artist of a credit, case/accents/punctuation ignored; `engine/db.ts`
  `artistKey`), not a Deezer id. A live label page listed "Fadi Mohem" twice because Deezer held two profiles for the artist (and a track can
  have no profile). Now one entry, fans = the highest seen, the artist page holds every playable track by that name. Cost: two different artists
  who share a name are merged. Cause on live not yet confirmed from live rows (read-only command given to Mahta); the planted test reproduces it.
- **Label facts for every label** (computed, never written by hand): Deezer genre tags on at least a fifth of the tagged tracks (max 3), the
  tempo the middle half of its tracks sit in (min-max when fewer than 8), first and last release year. Shown as one line on the label page;
  the hand-written bios (`engine/labelBios.ts`) stay for the 15 big labels only.
- **Filter bar:** tabs are now Popularity (was Size; says "how many fans the artist has on Deezer"), Match, and an Order icon that opens chips:
  Best match / Closest tempo / Best key. The old sort (BPM low-high, high-low) was removed: it was an icon with no label and it ordered the
  loaded matches by BPM, and the server applied it to the whole top 400 on the next search. Order is applied in the browser to the loaded
  matches; the server always gets "match".
- **Key dot only when the key is risky or clashes.** `npm run keyfit` on the live library: page one is 92% green, the first 64 92%, the
  first 400 81%. Caveat: the "first 400" are already the top 400 by score, so this understates how much the ranking favours good keys.
- Label and artist pages: rows are plain divider rows aligned with the header's left edge (no boxes, no indent).

## 3k. Artist identity corrected again, from live rows (2026-11-12)

- Live rows of label WSNWG (pasted by Mahta) showed the real cause of repeats: every track credits the label owner (Rødhåd) and carries HIS Deezer profile
  (id 4704247, ~16K fans). So (a) keying on the Deezer id folded Alex.Do, Fadi Mohem, Lucy, Peryl... into one entry named after the commonest first
  credit, and (b) "Fadi Mohem: Rising" was Rødhåd's fan count. A track's `deezer_artist_id` / `artist_fans` belong to the track's MAIN artist, which is
  often a co-credit.
- Now (`engine/db.ts`): an artist = any credited NAME (case/accent-blind); a track counts for everyone credited on it, so Rødhåd's page lists every track
  that credits him. Fan counts are used for an artist only from a profile he OWNS (`profileOwners`: the name credited on >= 80% of the tracks carrying
  that id, library-wide); otherwise fans are "not known" and no size title shows. Tested from the pasted rows (`scripts/artisttest.ts`).
- NOT changed: the Popularity FILTER and the cards still use the per-track `artist_fans` (the main artist's), so a track by a small artist on a big
  artist's profile can be filtered as that big artist. Worth a decision.
- Library-wide: by Deezer id there are ~3,073 artists (`shape.cjs`); by first-credited name there are ~11,177 with labelled playable tracks (Mahta's
  query). Quote artist counts carefully. 67% of those artists are on one label, 15% on 2-3, 18% on 4+.
- Order chips are now Best match / Closest tempo / Most energy / Least energy (Best key dropped: page one is ~92% green keys).

## 3l. Label facts from MusicBrainz (2026-11-12, branch `claude/switches-clean`)

What the label page shows for ALL labels, not just the 15 hand-written bios: where it is, since when, style - "Berlin, Germany · since 2018 / techno, minimal / From MusicBrainz". Shown only when the label has no hand-written bio and a lookup passed every check.

- **Nothing runs by itself.** `npm run labelinfo` (an outside call to musicbrainz.org, one request a second, generic User-Agent `CrateApp/1.0`; a contact is added only if `CRATE_MB_CONTACT` is set). Writes only the new `label_info` table. Resumable: answered labels are skipped, `error` ones retried, `--refresh` asks again. `--probe` writes nothing and checks 6 labels with known answers first.
- **Rules (engine/labelinfo.ts, each from something seen when probing the live service):** exactly ONE real entry whose name equals ours (punctuation kept - "!K7" is not "K7"; a trailing Records/Music/Ltd... is ignored, so "Warp Records" finds "Warp"); bootleg entries dropped; empty shells (no place, no year) dropped; two or more real namesakes -> `ambiguous`, show nothing (Columbia, and "Hospital Records" has a London and a New York entry); a start year later than the first release Crate holds (+1 year) -> `conflict`, show nothing. Style tags: top 3, nationality/housekeeping tags dropped.
- **The probe corrected two of my own expectations**: "!K7 Records" DOES exist exactly (Berlin) so it is found, not none; Warp comes back as a country (United Kingdom), not Sheffield. The unit test still pins the trap (a different "K7 Records" must not match). Test fixtures are shaped like the real answers, not recorded verbatim.
- **Known limit:** famous names shared with another label show nothing. That is the safe answer; the hand-written bios cover the biggest ones.
- Tests: `npx tsx scripts/labelinfotest.ts` (known answers, fake clock/network). Switch-off fingerprint unchanged (e8aa4b2e...).

## 3m. Home and inner-page edits (2026-11-15, branch `claude/switches-clean`, committed locally, NOT pushed until Mahta confirms)

- **Mahta's pick on home** is now the same card as every track (`TodaysPick` renders `TrackCard`): the play button plays in place, Copy and Save are on it, and her note shows in full above it. It was a bar whose play icon was decoration and whose note was hidden on phones (`hidden sm:inline`, cut at 100px).
- **Home blocks share one column** (`DiggingRadar`): pick, search, Surprise Me, artists, labels start and end at the same pixel (measured 15 to 375 at 390 wide). The glow ring around the search field was dropped (it stuck out 4px).
- **Every track's own page (`FullScreenPlayer`) is the same from every entry point**: song, then artist right under it (whole name, wraps; the old cut was `ArtistLink`'s side padding inside a shrink-to-fit row, from the 2026-11-12 tap-target change), then the label as a badge, then Copy / Spotify / Save in one row (a match also gets the flag), then the waveform. Removed: "TAP ANYWHERE TO PLAY", the "No active search to compare" box, the "Your call" / "You" boxes (save and flag are in the row), the Spotify link in the top bar, the copy icon beside the artist. Everything is the same component; the only difference left by design is the comparison panel when the track is a match for the searched track.
- **Saved tracks keep their label** (`label` on the snapshot; `engine/saved.ts` whitelist) and the server fills it in for older snapshots from the library when the list is sent (`fillLabels`, `db.labelsByTrackIds`; applied in `GET /api/saved` and `POST /api/saved/merge`). **Needs a server deploy (build + pm2 restart), not only a new page.**
- Test: `npx tsx scripts/savedlabeltest.ts` (known answers). The browser checks were run in a real browser against a demo library at 390, 320 and 1000 px (audio served as a generated tone through the app's own audio engine; real Deezer audio was not testable).
- **Known, not changed:** the sentence-picker rows ("which song did you mean", artist catalogue) have no track page - they start a search; the artist link's tap area overlaps the lower part of the searched-track title in the Your Search header (a tap low on the title opens the artist); cards show the pause icon while a track is paused; the admin Pick tab does not show the note.
- **Follow-up edits the same day (committed locally, not pushed):** the track page's buttons are slim now: the word Spotify, a Copy icon and a Save icon in one row (36px), and the "not a match" flag (matches only) sits beside the close button at the top. The label badge reads "Label: name" and, with the label pages on, the whole badge is the button to the label's page (an arrow shows it). New accent colour `lemon` (#E6C84A, `src/index.css` `@theme`; a tenth of the design or less): Mahta's pick label and her note, which moved from above the card to a small tinted box under it. `MatchVote` takes `part="save" | "flag"` so the two can sit apart (they share state); `BookmarkButton` and `MatchVote` have a 36px `icon` size. NOT looked at in a browser yet - Mahta decides when to spend tokens on that (rule in `CLAUDE.md`).
- **Home redesign from Mahta's wireframe (2026-11-16, committed locally, NOT pushed until she confirms):** Mahta's pick is a banner above the search (`TodaysPick`): her peeking cat (`public/kit/cat-peek.svg`), "Mahta's pick" in grey, a thin line, then cover (plays in place), the kit's heart with a small count (`src/components/KitIcons.tsx`, shapes copied from her `crate-kit.svg`), and "Artist - Title" with her note. No BPM/key/label on it. The heart is the Save. The small count under the heart is `engine/pickLikes.ts`; the route `GET /api/daily-pick?deviceId=` returns it as `likes`. **Needs a server restart.** Test: `npx tsx scripts/picklikestest.ts`. Artists on home have 4px corners (one line in `ArtistsFoundRow.tsx`). New colour `crate-pink` #F992DD and `lemon` #E6C84A in `src/index.css`. NOT done (needs the other session's files): square "Artists in Rotation" cards and the "Label Hunting" rows; the search placeholder still says "Artist and track title" because search cannot find labels. Another session ("artists, labels", branch `claude/trusting-keller-e7j3rn`) owns `ArtistsFoundRow`, `LabelsDoor`, `TodaysPick`, `SurpriseMe`; expect a merge conflict there. Rule added to `CLAUDE.md`: attach a preview of every screen change without being asked; ask first only for big checks.
