# SESSION 2026-10-20/21 — is it the pool, who fills page one, and can audio "ears" see her taste

Branch `claude/stoic-fermi-kel1b4` (not merged to `main`). Read after `SESSION-2026-10-19-TASTE-TEST.md`.
Tags: **MEASURED** (a printout Mahta pasted, or a run in the cloud container), **VERIFIED-CODE**, **INFERRED**,
**UNKNOWN**. Every bar below was fixed before the data was looked at. Nothing here changed what testers see.

---

## 0. Summary

1. **The pool wave of 10-06..10-12 is NOT what made matches general.** Blind test, 8 seeds, bar "older pool wins
   5 of 6 picks": it won 3 of 6 (**FAIL**). Without the one close call, 2 of 5. Separately, 41% of the tracks on
   today's pages arrived after 10-06, against 41% of the pool: **new arrivals are not over-represented at the top.**
2. **78% of the playable pool arrived as fan-out only** (artists nobody searched or added), but it was already 74% before
   10-06. Fan-out is not the same as junk: it includes the neighbours of Mahta's hand-picked artists. Holding it all
   would hide most of the library. The plan to "hold fan-out" was wrong and is withdrawn.
3. **Mahta's own taste is steady at artist level**: 17 of 20 repeated answers identical (85%; bar 16). This is the first
   steady instrument (the pick-one-of-three quiz repeated 42%). 40 yes, 18 no, 2 unsure on the 60 artists that fill page one most.
4. **Page one is very spread out**: 960 slots, 761 distinct artists, 15.1 labels per 16-card page, the 10 most frequent
   artists 6% of slots. The 18 she rejects fill **5.2% of slots** (0.8 card per page); all 60 reviewed artists fill 18.9%.
   A hold list is safe but small; hand-reviewing page one cannot scale (long tail).
5. **Sound-based "ears" see her taste.** Essentia (free, open models) separates her yes from her no at artist level:
   AUC **0.786** (bar 0.75 and above the 99th percentile of shuffled labels, 0.718). It runs at ~1.6 s per 30 s clip and
   ~880 MB. **It cannot run on the live server (957 MB RAM total).**
6. **Re-ranking a seed's candidates by sound gave pages she preferred on 7 of 8 seeds (bar 7 of 8: PASS, exactly at the bar).**
   One ear, 8 seeds, blind. Needs a replication (other DJs' ears, fresh seeds) before anything is built into the app. Section 8.
7. The first version of Crate (Sep 26 scaffold) had a scene axis: a hand-typed sub-genre per catalogue track, 25% of the
   score, plus a relevance gate. It was fake (seed values invented from keywords) and the rebuild `d19b81a` deleted it.
   Tempo + key were 50% of the score from the start. Nothing replaced the scene axis.

---

## 1. What exists on the branch (all read-only except the one test-only switch)

| thing | what it does |
|---|---|
| `CRATE_POOL_CUTOFF=YYYY-MM-DD` (`engine/match.ts`) | matching ignores tracks stored on/after that day and blanks label/genre looked up on/after it. Unset = byte-identical (checked against the old code on a planted library). Test copy only. |
| `npm run poolcompare` | seeds as two pages (older pool / today), random order, key in `/tmp/poolcompare-key.txt`. Says whether the genre guard is on (it was off in the first run: the worktree had no `.env`; fixed `f6f78c6`). |
| `npm run artistreview` | the artists that fill page one for 60 real tester searches, shuffled, with a Deezer link; `--round 2` repeats 20; `--score "<r1>" "<r2>"` checks steadiness (bar fixed: 16 of 20 identical, 18 answered twice). Counts go to `/tmp/artistreview-facts.txt`. |
| `npm run pageexport` | one line per seed: Deezer ids of the top 80 candidates with rank, BPM, score. For trying a re-rank elsewhere. |

Server facts (MEASURED 10-21): **957 MB RAM total, ~550 MB available; 25 GB disk, 17 GB free; Python 3.10.12.**
The tools run from a git worktree `~/Crate-pc` (detached at the branch tip, `node_modules` symlinked) against
`~/backups/work-copy.sqlite`, a copy of `~/backups/crate-2026-10-20-07-35.sqlite` (VACUUM INTO snapshot, 58,895 tracks,
integrity ok). Undo: `cd ~/Crate && git worktree remove --force ~/Crate-pc && rm ~/backups/work-copy.sqlite`.
Always pass `DOTENV_CONFIG_PATH=/root/Crate/.env` so the guard is on.

---

## 2. The pool test (poolcompare, cutoff 2026-10-06)

Library 53,280 playable, 31,656 (59%) stored before the cutoff. Seeds: Ignez, Fred again.., Finit, 100Hz, Bloodtone,
Tejada, GRoost, Front 242 (3 of Mahta's picked seeds were not in the library; 8 resolved). She judged 7.

| seed | she picked | older pool was | |
|---|---|---|---|
| 1 Ignez | B | A | today's |
| 2 Fred again.. | B | A | today's |
| 3 Finit (close call) | A | A | older |
| 4 100Hz | A | A | older |
| 5 Bloodtone | B | A | today's |
| 6 Tejada | "so close" = same | | |
| 7 GRoost | A | A | older |
| 8 Front 242 | not judged | | |

Older won 3 of 6 picks (bar 5 of 6). Pages for Ignez and Fred shared 12 of 16 tracks.
Caveats: one ear that repeats imperfectly; the replay is close, not exact (`analyzed_at` is the first-stored date;
artist tags and related links have no dates; today's rules run on the old tracks); older notes (45k stored "~10-05")
do not line up exactly with 31,656 playable before 10-06, so the date split is approximate.
**Date match, not a cause:** `342ffea` (10-06) raised extras per related artist from 8 to 25, the day the wave began
(19,430 playable arrived 10-06..10-12). The test says that wave did not push the bad matches up.

## 3. Where the pool came from (`/tmp/core.js`, MEASURED)

Playable by artist origin: seed list 5% (2,827), searched/added by someone 17% (8,870), fan-out only 78% (41,583).
By period: before 10-06 74% fan-out; 10-06..10-12 83%; 10-13 on 88%. Intake: 31,656 / 19,430 / 2,194 per period.
120 of the 202 seed-list names were found in the library (names are typed by hand, so B undercounts and A too).

## 4. The artist review

Method: searches testers really ran (everyone in turn, 60 distinct seeds), real matching, top 60 artists by page-one
slots, shuffled, one playable link each, one question: *would I want this artist in my crate?* (y/n/u; taste, not genre).
Round 1 (10-20) and round 2 (10-21, 20 artists repeated): **17 of 20 identical (85%), STEADY**. #20 written "not sure,
n probably" was scored as `u`; scored as `n` it also passes (same 17).

- **YES (40):** Reflex Blue; Cabaret Nocturne; COMPUTER DATA; Adam Pits; Reptant; Setaoc Mass; 1tbsp; Derrick May;
  OFFL1NX; Kobosil; 3Phaz; Floxytek; Abdul Raeva; Warmduscher/Kai Tracid/Der Verfall; D.Dan; Len Faki; Andy Stott;
  Call Me Sleeper; Acidus; Phil Berg; Cousin; Demuja; Cirkle; Amadeezy; Dj Babatr; Autarkic; 6EJOU; Beau Didier;
  You Man; Chlär; SHDW/Obscure Shape; Camion Bazar; Sera J; Atrice; Jon Hopkins; Alignment; Altinbas; I Hate Models;
  Laurent Garnier; Barker.
- **NO (18):** Electric Universe; Venom Hardtek; Angelo Ferreri; Mark Broom; Lemtom; QZB; Borrowed Identity; ATOEM;
  AIROD; BAUGRUPPE90; Synapson; Adrianwave; Delgres; Bon Entendeur; Amelie Lens; AC13; Beborn Beton; Andain.
- **UNSURE (2):** X-COAST; 999999999.

First look at the rejects (58 artists, **not a finding**): 11 of 18 have under 5k fans; 3 have over 100k; Laurent Garnier
(108k) is a yes and Amelie Lens (103k) a no, so fame is not the rule; two no's carry drum & bass tags and two trance
tags, but Alignment and Jon Hopkins have trance tags and are yes. Metadata does not read her taste.
Facts file: 960 slots, 761 artists, top-10 = 6%, 15.1 labels per page. Interpretation (INFERRED): "less diversity"
is not repeated artists or labels; it is more likely too many different styles on one page.

## 5. Half/double time, and Spotify (answered while reading)

- Half-time candidate with otherwise identical numbers scores 6.3 against 10.0; with a same-label lift 8.7; with label and
  related-artist lift 9.9 (real function, synthetic tracks). A DnB track stored at half tempo would get full credit
  against an 87 BPM seed; nothing can detect that. The Fred again.. page (`explain`, 10-20, MEASURED) was all 140 BPM,
  same key, 12 ties at 10.0, related-artist lift fired on 0 of the top 30: half-time was not the cause there.
- Spotify (read 10-20): since Nov 2024 new apps lose audio features, audio analysis, related artists, recommendations;
  Feb 2026 dev mode needs a Premium owner, 5 users, search max 10, no artist followers/popularity. ReccoBeats already
  carries Spotify-era numbers, so adding Spotify adds no new numbers. Artist genres are not listed as removed (unconfirmed).
  Sources: developer.spotify.com blog 2024-11-27, 2026-02-06 and the February 2026 migration guide.

## 6. Essentia ("ears")

Install (cloud container, x86_64, 4 cores, 16 GB, Python 3.13): `pip install --pre essentia-tensorflow` (698 MB venv);
models Discogs-EffNet embedding (18 MB) + genre_discogs400 head (2 MB). 1.57 s per clip, peak 883 MB (MEASURED).
- **16-clip probe (hand-picked, NOT a rate):** styles were sensible: QZB/AC13 drum & bass, Electric Universe psy-trance,
  AIROD goa trance, Angelo Ferreri house, Beborn Beton synth-pop, Kobosil and Laurent Garnier techno, Derrick May acid house.
- **Pre-registered test on all 58 y/n artists** (one clip each, leave-one-out: mean cosine similarity to the other yes
  minus to the other no; AUC; pass = AUC ≥ 0.75 AND above the 99th percentile of 5,000 label shuffles):
  **AUC 0.786 vs 0.718 — PASS.** The 400-style vector (information only, not pre-registered) read 0.844.
  Limits: 58 artists, one ear, one clip each, artist-vs-artist (not seed-vs-candidate); I had seen the top styles of 16 of
  these clips before computing.
- **Licence (essentia.upf.edu/licensing_information.html, read 10-21):** library "Affero GPLv3, for non-commercial
  applications"; models "CC BY-NC-ND 4.0 for non-commercial use", proprietary licence on request. "Non-commercial" is not
  defined. Mahta's decision: the app is free and unpaid, **no email for now**; revisit before charging, sponsorship, ads
  or going public. Practical limits kept: no copying/sharing the models, batch job only, credit Essentia (MTG-UPF).
  Not legal advice.
- **Deezer:** clips are analysed and deleted at once; only numbers are kept (the helper's reading of Deezer's guidelines,
  "local/offline storage of audio strictly forbidden", is unconfirmed).
- **The live server cannot host it** (957 MB RAM). Heavy analysis must run elsewhere; the server keeps only the vectors.
  Whole pool by arithmetic: 53k clips × ~1.6 s ≈ 24 core-hours plus download time (~31 h one core, ~8 h on four).
  Fresh preview URLs cost one Deezer API call each, which shares the live quota: a batch job must stop on
  `deezer.isQuotaExhausted()`.

## 7. Mistakes made this session (read before trusting anything above)

1. `poolcompare` was first run without the live `.env`, so the genre guard was off and the first printed pages were not what
   testers see. Cause: I copied the command from tools that were run from `~/Crate` and did not carry the env over. Caught
   from the other session's habit of setting `DOTENV_CONFIG_PATH`; the tool now prints the guard's state (`f6f78c6`).
2. I proposed holding all fan-out arrivals. Mahta's `core.js` output showed fan-out is 78% of the pool and includes the
   neighbours of her curated artists. Withdrawn.
3. I dropped one entry (rank 65) when copying the Front 242 export line by hand; a rank-sequence check caught it, then my
   first repair searched for the wrong text. Lesson: validate anything transcribed, and look at the file before patching.
4. I first described the Essentia result to Mahta as "passed" for a question it had not tested (seed-to-candidate pages).
   Corrected in the same conversation: the artist-level test says the numbers hold her taste, not that pages improve.

## 8. The seed-level sound re-rank test, and what is next

Cloud run: 8 seeds, top-80 candidates from `pageexport` (645 unique clips, 633 analysed in 628 s on 4 workers, 13 had no
Deezer preview). Page A = today's top 16, Page B = the same 80 re-ranked by cosine similarity of the 1280-number Essentia
embedding to the seed's embedding (tempo gate kept, at most 3 per artist). Embedding, not the style vector, fixed before
computing. Shown blind on a private page with A/B randomised per seed; the key was not opened until she answered.
**Bar (fixed first): the sound page wins 7 of 8 chosen seeds (6 of 7, 5 of 6; at least 6 judged).**

| seed | she picked | sound page was | tracks shared by both pages |
|---|---|---|---|
| 1 Ignez - Euphoria | A | A | 2 of 16 |
| 2 Fred again.. - I Luv U | B | B | 2 |
| 3 Finit (Andy Bros remix) | B | B | 8 |
| 4 100Hz - The Field | A | A | 2 |
| 5 Bloodtone - Axiom | A | A | 4 |
| 6 John Tejada - Feel It | B | B | 3 |
| 7 GRoost - Plague | B | B | 3 |
| 8 Front 242 - Matrix MegaHertz | A | **B (today's page won)** | 5 |

**Sound page chosen on 7 of 8 = PASS, exactly at the bar (about 1 in 28 by luck).**
What it costs (from the export, MEASURED): the sound page averages 8.4/10 on the old tempo+key+mood score against 9.2 for
today's page, reaching an average of rank 30 to 48 in today's list; mean tempo distance to the seed stays under 1 BPM
on 6 seeds and is 1.2 and 1.7 BPM on GRoost and Front 242. All candidates had already passed the ±6.5% tempo gate. Key
was not in the export, so the key cost is not measured. The one miss is the EBM seed at 166 BPM.
Limits: one ear (hers repeats imperfectly), 8 seeds, a pass exactly at the bar, candidate set limited to today's top 80.

Next, in this order (step 3 is now BUILT on branch `claude/stoic-fermi-kel1b4`, switch default OFF - see section 9):
1. **Replicate with other ears:** the same page shown to 2 to 3 DJ testers, each answering alone, never merged. Bar fixed now:
   at least 2 of 3 pick the sound page on 6 or more of the 8 seeds. Optionally also fresh seeds (testers' real searches).
2. **Pool-wide analysis off the server:** about 53k clips; ~9 h on four cores; resumable; only vectors kept (1280 floats, or a
   smaller reduction checked against the full vectors first). The server's 957 MB RAM rules out running it there.
   The cloud machine can fetch an id list from the live site over http (checked), so no new code is needed on the server to hand
   it over; run in chunks and bring results back as a file.
3. **A new additive table of vectors and a switch, default off:** re-rank only the top ~80 candidates that already passed the
   tempo gate; seeds or candidates with no vector keep today's behaviour. Test on the copy, then a few DJs, then decide.
4. A seed searched for the first time has no vector until the next batch: it gets today's ranking that first time.

If it fails the replication: drop Essentia; nothing changed for testers.
Other: hold list of the 18 rejects (5.2% of slots) is safe but small and not shipped; open items from earlier sessions
(label/genre jump on 10-12, Kave's report, tester activity collapse after 10-14) are unchanged.

How to work with Mahta: unchanged. Plain words, one screen, one command per message, say how to check and how to undo.

## 9. The engine feature (built 2026-10-21, switch OFF by default, not on the live server)

What was added, and what it does NOT touch:
- `engine/sound.ts` - decode a stored float16 vector (lookup table), length-1 scaling, cosine, and the display score
  (`SOUND_FLOOR` 0.472 / `SOUND_CEIL` 0.880: **provisional, set from 8 seeds**, recalibrate on the live pool).
- `engine/db.ts` - new table `track_sound (track_id PK, dim, vec BLOB)` (created empty at startup, nothing else changes),
  `soundVectors(ids)`, `saveSoundVectors(rows)`, `soundCoverage()`. Reads 81 rows per search, never the whole table.
- `engine/match.ts` - `CRATE_SOUND_RERANK=1` re-orders the first 80 of today's list (after the tempo gate, the genre guard
  and the 3-per-artist cap) by cosine to the seed. Seed with no vector => today's list untouched. Candidate with no vector =>
  goes after those with one, in its old order. Past 80 => old order. The shown score follows the new order and never rises
  down the page. Unset (or anything but "1") => the old code path; the planted-library fingerprint of the switch-off pages is
  identical to commit 87e9952 (sha1 e8aa4b2e...).
- `server.ts` - one sentence added to `match_reasoning` when a match was ordered by sound. Nothing else.
- `scripts/soundtest.ts` (`npm run soundtest`): throwaway library with three planted "scenes" (vectors in scenes, tempo/key/mood
  random). Known answers: old order cannot see scenes (10 of top 30 = chance); sound order gives 29 of 30; switch-off and
  empty-table pages identical; partial vectors, seed without vector, malformed row. All pass.
- `scripts/soundimport.ts` (`npm run soundimport -- index.tsv vectors.f16 [--write]`): dry run by default; checks each vector's
  track id exists AND its Deezer id matches; refuses a small DB. Tested on a planted DB with real vectors (bad rows counted, not written).
- `scripts/soundcompare.ts` (`npm run soundcompare`): blind today-vs-sound pages from the real engine, key in /tmp, two controls
  (sound page is a re-ordering of today's 80; similarities never rise). Bar fixed first: all but one of the chosen seeds.
- Decoder cross-checked against numpy on 939 real vectors: six cosines equal to six decimals.
- `analyze_pool.py` (off-repo) now trims torn files on restart.

Limits to remember: tracks stored after the last import have no vector (fall back to today's order) - a periodic top-up run
is needed if this ships. The score range is provisional. Licence: Essentia AGPL-3.0, models CC BY-NC-ND 4.0 non-commercial;
ask MTG-UPF before any paid/ad/public use. Nothing here has been shown to a tester.

Order of work from here: (1) whole-pool analysis finishes (off-server, resumable, pushes chunks to `claude/pool-vectors`);
(2) `soundimport` into a COPY of the live DB; (3) `soundcompare` with her, with `DOTENV_CONFIG_PATH=/root/Crate/.env`; (4) DJ pages
(`handoff/tests/sound-page-test.html`) for 2-3 DJs, each alone; (5) only then a test copy of the app with the switch on.

## 10. It went live (2026-10-21) - read this first, then the open items

**State at the end of the session.** `main` = `ae9b93c`. Mahta ran, on the server, in this order: (1) `soundimport --write` into the LIVE
database (51,289 vectors written, 0 skipped, **51,289 of 53,983 playable = 95.0%**), (2) `git pull origin main && npm run build &&`
append `CRATE_SOUND_RERANK=1` to `/root/Crate/.env` `&& pm2 restart crate` (at `94fecc6`). Backup taken first:
`~/backups/live-before-sound.sqlite` (59,546 tracks). She then said, in her words, that a few searches were "so much better now".
**VERIFIED 2026-10-22 on the live server (Mahta pasted it): three searches (Paradox Obscur - Mantras, Sestrica - Sudden Epiphany,
The Field - Is This Power) each logged `sound order: 64 of 64 sent ordered by sound`, and `grep -c '^CRATE_SOUND_RERANK=1' .env` = 1. So the
switch is read and the re-rank is running; point (b) below no longer matters. (c) also checked: the server's `~/Crate` is at `ae9b93c` (sign-out + What's New pulled); that the build and pm2 restart ran after the pull
was not shown - open the app and look for the arrow icon top right and the green star.**
(Original note, kept:) (a) the `sound order: N of M sent ordered by sound` log line was never pasted back -
run one search, then `pm2 logs crate --lines 40 --nostream | grep -E "seed:|sound order"` and `grep -c '^CRATE_SOUND_RERANK=1' ~/Crate/.env`;
(b) pm2 printed `injected env (4)` after the restart, one fewer than the 5 settings expected, which is unexplained; (c) the last deploy
(`ae9b93c`: sign-out + What's New) was handed to her but **not confirmed run** - `cd ~/Crate && git log --oneline -1`.

**What testers got.** (1) Sound ordering: the first 80 matches (after the tempo gate, the genre guard and the 3-per-artist cap) are
re-ordered by cosine of Essentia Discogs-EffNet vectors (`engine/sound.ts`, `findMatches` in `engine/match.ts`). A list is left exactly as
before when the seed has no vector, or fewer than 90% of its head have one (`CRATE_SOUND_MIN_COVERAGE`, default 0.9). Shown score =
cosine stretched over **0.472 / 0.880, PROVISIONAL, set from 8 seeds** (pooled seed-to-candidate cosine: p1 0.375, p5 0.472, median 0.694,
p95 0.846, p99 0.880). Each search logs `sound order: N of M ...` when the switch is on. (2) **Sign out**: arrow icon top right
(`src/components/SignOutDialog.tsx`, `signOut()` in `src/lib/access.ts`); the dialog shows the beta pass first; clears the phone's local
copy only (no delete is sent to the server); offline unsynced saves need a second tap. Tested in headless Chromium against a mocked
server; "log back in with the pass and the saves return" was read in the code, not tested. (3) What's New: one entry, "Matching got
better" (`src/content/changelog.ts`). Her call: nothing else listed.

**Evidence, and the bar that was NOT met.** The DJ bar fixed beforehand was: at least 2 of 3 DJs pick the sound page on 6 of 8 seeds.
Readings: Mahta 7 of 8 (external experiment, 16 per page); Dokatanna 6 of 8 (meets); Sahar joon 5 sound / 1 today's / 2 "same" (below 6 of 8,
5 of the 6 chosen); Mahta again on the real app's pages 6 of 7 with 1 "same" - **provisional: the key file on the server was never pasted
back; I mapped pages to the experiment's key by track content** (the engine's top 6 matched the experiment's top 6 on all 8 seeds, so the
engine reproduces the experiment). A third DJ never took it, so the pre-set bar was not met. Mahta decided to go live anyway. These were
the same 8 seeds every time, so the engine run was a repeat, not an independent test. Where the sound page lost: Front 242 (EBM, 166 BPM)
for Mahta (first run) and Dokatanna; John Tejada for Mahta (engine run); Bloodtone for Dokatanna; Finit for Sahar. Not investigated.

**How the fingerprints were made (reproducible).** 53,258 tracks, 5 machines x ~1.6 clips/s; every track accounted for once; 51,289 vectors;
1,969 without (1,961 no preview, 7 too short, 1 broken 10-byte clip). Merged set = branch `claude/pool-vectors-all` (27 chunks, `checkpoint.py
restore`). Worker package = branch `claude/pool-worker` (`worker/setup.sh`, `control.sh` known-answer check, `analyze_pool.py`, `saver.sh`,
`merge_all.py`); the setup is `pip install --pre essentia-tensorflow` plus one 18 MB model file. 51 tracks done by two machines gave cosine
1.000000 across machines. Server copies: `~/sound-data` (git worktree of that branch), `~/sound-run` (restored 131 MB). Licence unchanged:
Essentia AGPL-3.0, models CC BY-NC-ND 4.0 non-commercial; **ask MTG-UPF before charging, ads or going public.**

**Open items, in the order they matter**
1. **Scoring and ranking is what Mahta wants next.** Facts a new session needs: the old score (tempo 0.30, key 0.20, energy, valence,
   danceability, instrumentalness) still chooses WHICH 80 enter the head and orders everything past rank 80; sound only reorders inside
   that head. Key is ignored inside the head now. Untried ideas: choose candidates by sound from a wider pool than 80; blend sound with
   key/tempo instead of replacing them; recalibrate the shown 0-10 (provisional range, not measured on live); how ties and the 10.0
   pile-up read under the new score. Method that worked: pre-register the bar, blind A/B, a control with a known answer, never merge
   people's answers. The 10-12 rules in CLAUDE.md still apply (read the whole path before speaking, measure after one wrong theory).
2. **New tracks have no vector.** Fan-out growth adds songs daily; they are ranked the old way, and a search whose neighbours are mostly new
   silently falls back (the `sound order:` line shows it). No top-up tool exists yet: build `soundmissing` (export playable tracks with no
   `track_sound` row) and a coverage number; fingerprinting must run OFF the server (957 MB RAM) - one cloud machine does ~1,000 songs in ~10 min.
3. **Measuring from now on:** `.env` on the server now carries the sound switch, so any script run with `DOTENV_CONFIG_PATH=/root/Crate/.env`
   (poolcompare, artistreview, pageexport, the hidden taste quiz) now runs WITH sound ordering. Answers collected before 10-21 (taste quiz,
   artist review) were about the old ranking - do not mix them with new ones.
4. **Clean-up on the server (Mahta's call):** public test pages `~/Crate/dist/ab-7k3q9x.html` and `eng-4k8w2q.html` (obscure but public over
   http); the `crate-test` pm2 process (port 3001, shares the live database); `~/Crate-pc`, `~/sound-data`, `~/sound-run`. Cloud scratch
   (venv, models) is gone at session end and rebuilt by `worker/setup.sh`.

**Mistakes this session (so they are not repeated).** I said the analysis "runs by itself" while background jobs started without tracking had
died (about an hour lost) - use tracked background tasks and say what cannot be seen. The first worker launch failed because the cloud
environment's setup script runs `npm` in the project and the data branch had no `package.json`. I scored the engine test provisionally by
track content before the real key existed (disclosed). I estimated 8 hours for the fingerprints; five machines did it in about 100 minutes.
The copy button on the DJ page failed over plain http (fixed with a textarea copy).

**Update 2026-10-22:** the two public test pages (`ab-7k3q9x.html`, `eng-4k8w2q.html`) were deleted from `~/Crate/dist` (`test pages left: 0`). First fallback count on live: 6 of 16 `sound order:` log lines fell back (not a rate; see `NEXT-SESSION-SCORING.md` section 3, item 3).
