# SESSION 2026-10-19/20 — the taste test: built, run, and what it found

Read this first in a new session, then `CLAUDE.md`, `learner.md`, `handoff/README.md`, `STATE.md`,
`AUDIT-RESULTS.md`, and `SESSION-2026-10-19.md` + `NEXT-SESSION-TASTE-TEST.md` (both only on branch
`claude/relaxed-wozniak-bzr6x5`). This file is the only record of what happened after them.

Every number below was printed by a command Mahta ran on the server and pasted, or by a command run
in the cloud container against a database with **planted** answers. Tags: **MEASURED** (a pasted
printout), **VERIFIED-CODE** (read in the source), **INFERRED**, **UNKNOWN**. Nothing here is from the
stale local `data/crate.sqlite` (there is none in the cloud container).

---

## 0. Ten-line summary

1. **Matching code did not change.** `engine/match.ts` last changed 2026-10-08 (`08e615a`). VERIFIED
   (`git log`). Nothing this session touches it; `git diff main claude/retest -- engine/match.ts` is empty.
2. A blind **taste quiz** (`/tastetest`) was built and run by Mahta on her `Test` account. 24 seeds, three
   tracks each from ranks 3 / 23 / 60, pick one or "none".
3. **The ranking does not predict her ear.** Top beat deep **10 of 20 (50%)** on quick picks and
   **6 of 14 (43%)** on careful picks. Pre-set bar 65%. Both NOT A PASS.
4. **Her picks do not repeat reliably:** the same track again in **8 of 19 (42%)**; chance is 33%.
   Bar was 8 of 12. NOT STEADY. This weakens every pick-one result, including the two above.
5. **One lead:** she picks the **smaller artist** — 18 of 23 careful rounds (78%), passing the pre-set
   99% bar for the only time in 21 fields. Same direction in the quick sitting (17 of 27, 63%, not a pass)
   and in testers' saves (0 of 103 by artists over 50k, `eloquent-cray` AUDIT-RESULTS 10-16).
   **A lead, not a finding:** about 1 in 5 chance that one of 21 fields clears the bar by luck.
6. **Label bonus:** untestable at useful size. Only 8 of 24 shared seeds (6 of 30 random) can fill a label
   pair. The 8 answers were 2-2 by the rules. Inconclusive. Do not strengthen it.
7. **Feedback did not rise per search** (flags per distinct search 0.02 before and after 10-12) but tester
   activity collapsed after 10-14. The "worse matching" evidence is Mahta's ears (10-15, 10-19), not flags.
8. **Pool drift is plausible and partly measured:** 5 of 24 seeds had their rank-3/23/60 tracks change
   within about 14 hours (MEASURED). Why is UNKNOWN. The full cause of the 10-12→10-19 slide is still
   **not established**. See §6.
9. **The quiz timing bug (Confirm saved the last clip as 0 s) is fixed and merged to `main` (`272605f`, 2026-10-20).**
   It reaches the live site only when Mahta runs the deploy on the server (§1). Whether she has: UNKNOWN.
10. **2026-10-20, the small-artist boost was built and tested blind and FAILED its pre-set bar:** the boost's
   track won **9 of 22 (41%)**, bar was 10 of 12+ (95% lower bound 0.23). Decision: **matching is left
   exactly as it is; the boost stays off and unmerged** (branch `claude/boost`). See §3.8. After this, every
   idea that could be judged by Mahta's pick-one-of-three ear has been tried and none helped (§10).

---

## 1. Where everything is — branches, server, and what testers see

| thing | state |
|---|---|
| `main` | `272605f` — the taste test, the timing-bug fix, the second sitting and the read-only tools; **no matching code changed**. The follower filter and label quiz are on it too, off unless switched on |
| `claude/taste-test` | older, `64dbf45` (superseded) |
| `claude/curated-test` | `132d794` — adds the server-side follower filter (`CRATE_SERVER_FILTER`, off), the **label quiz** (`?mode=label`), `npm run filtercheck`, `npm run seedcheck -- --label` |
| `claude/fieldcheck` | `e8d4410` — adds `npm run fieldcheck` |
| `claude/retest` | `07f2715` + this file — adds the **timing-bug fix**, the **second sitting** (`?mode=retest`), `npm run retestcheck`, `--careful` on `verdicts` and `fieldcheck`. **Superset of all of the above.** |
| `claude/boost` | `3c16ed2` — adds `CRATE_SMALL_ARTIST_BONUS` (off by default), `?mode=boost`, `boostcheck`, `seedcheck --boost`. **Tested, failed, not merged, kept as a record.** |
| `~/Crate-test` (port 3001) | on 2026-10-20 runs `claude/boost` (was `claude/retest`) with `CRATE_GENRE_GUARD=1 CRATE_SERVER_FILTER=1`. It **shares the live database**, so searches there grow the real library |
| `~/Crate` (live) | on `main`. **Deploy completion was never shown to the cloud session.** Dokatanna's 4 quiz answers at 12:04 on 10-19 imply `/tastetest` was reachable on the live site. Verify: `cd ~/Crate && git log --oneline -1` |

**What `claude/retest` changes versus `main`** (10 files, +762 −28): no matching code. The one change on
the search route is the follower filter; with `CRATE_SERVER_FILTER` unset, `pool = ranked` and the response
is identical to today (VERIFIED-CODE, `server.ts`). Everything else is the quiz page, quiz engine and
read-only scripts. Merging it to `main` is therefore low-risk, and it is the **only way the timing bug gets
fixed for testers**.

**The server had uncommitted edits** (6 files, +569 −11: `engine/db.ts`, `engine/match.ts`,
`scripts/add.ts`, `bpmcheck.ts`, `energytest.ts`, `tagcheck.ts`). They matched branch
`claude/clever-meitner-xzpcb6` to the line count; the `match.ts` part is the `CRATE_NO_ENERGY_SCORE`
switch, which does nothing when unset (VERIFIED-CODE). The `.env` has no such line (checked with a count,
contents never printed). Mahta committed them to a **local-only server branch
`server-edits-2026-10-19`** so a `git pull` could proceed. Back to exactly that state:
`cd ~/Crate && git checkout server-edits-2026-10-19 && npm run build && pm2 restart crate`.
The server also holds stray untracked files from old redirects (`No`, `tsx`, `shape.txt`, …); harmless.

**The server's `git pull` asked for a GitHub username and password** although the notes say the remote
carries a read-only token. UNKNOWN why; fix before relying on unattended pulls.

Server `.env` (from the notes, not re-read): `CRATE_GENRE_GUARD=1`; `CRATE_GROW_MAX_SEEDS` appears as both
`=15` and `=0`, last wins, so **nightly artist growth is off since 10-12**. Growth from tester searches
cannot be switched off.

---

## 2. The quiz — what it is, and the bug

**Pages:** `/tastetest` (rank quiz), `/tastetest?mode=label`, `/tastetest?mode=retest`. Hidden, outside the
access gate, no link from the app. Identity is the device id in browser storage, so a **normal window** is
required (private windows forget it). Visiting from the home-screen icon or an in-app browser (Telegram,
WhatsApp) gives a different or no identity — UNTESTED on real phones.

**Design:** shared list of 24 seeds (`engine/taste.ts: sharedSeeds`): Mahta's hand-picked seeds that exist
in the library (only `100Hz - The Field` and `Bloodtone - Axiom` of her five did), then the four testers'
(Matt, Dokatanna, Rafaan, himan) own past searches round-robin. Two searches were excluded by hand because
the text resolves to the wrong record: `reflex blue` → *Reflex – Blue Suede Shoes*, `jerome hill` →
*Jerome – Silent Hill*. Per seed: the seed plays, then three tracks at **fixed ranks 3 / 23 / 60** from
`findMatches` (balanced, no filters), shuffled, blind; pick one or "None of them"; no reveal ever. One row
per answer in table `taste_verdicts` (device, seed, candidates with rank/score frozen, picked, seconds
played per clip, preset, filters, time, `mode`). The quiz endpoints (`/api/tastetest/*`) log nothing to
`usage_events` and grow nothing — VERIFIED by a planted-database run (event and track counts unchanged).

**Early build drew ranks at random** within each band. The first ~4 rows of the `Test` account (11:02–11:04
on 10-19) used ranks like 1/24/67; later rows use the fixed 3/23/60. Those early rows cannot be reproduced.

**THE BUG (live on `main`):** `confirm()` called `stop()` and then read the listening totals from React state
one line later. State only updates on the next render, so the clip playing at Confirm — usually the one
just picked — was saved as **0 s**. VERIFIED-CODE; visible as "PICKED … heard 0s" in the first sitting.
Effects: every `playedMs` in the first sitting and in Dokatanna's rows is undercounted for the last clip;
the "under 5 s listened = too thin" rule dropped rows it should not have (3 of her 27 rank answers, 4 of 8
label answers). **Fixed on `claude/retest`** with a ref updated the instant a clip stops. Confirmed there
by reading the code and a clean build; the real evidence is the second sitting, where **0 of 23** picked
clips show under 1 s (MEASURED). The overlapping-audio bug (a tap during a download left two clips playing)
was fixed earlier by a ticket counter (`64dbf45`); Mahta did not report it again.

---

## 3. Results (all by `Test`, i.e. Mahta's quiz account — INFERRED from her saying she ran the tests; she
told the cloud session "Matt is me", so her normal account is `Matt`)

### 3.1 Rank quiz, first sitting (quick picks, median ~2–3 s per clip, timing bug present)
27 answers: top 10, mid 4, deep 10, none 0; 3 left out by the buggy "too thin" rule.
**Top beat deep 10 of 20 = 50%.** Bar 65%. NOT A PASS. 95% interval for 10/20 is about 30–70%.
Dokatanna (a tester, device `dev-1790584954919-35`): 4 answers (deep, none, deep, none-thin). On the 4
seeds both answered with the same three tracks they disagreed on all 4. **Kave has no rows at all** —
Mahta believed he had done some; the data shows only Dokatanna.

### 3.2 Which stored fact predicts the pick — first sitting (`npm run fieldcheck`)
27 rounds; **no field cleared the bar**; the arbitrary-hash control read 52% (flat, as it must). Closest:
key fit 9 of 12 (75%, only 12 rounds where key differs), rank / fan count / energy gap / acousticness gap
17 of 27 (63%). To clear the 99% bar at n=27 a field needs ≥21 of 27 (78%) — the method only sees strong
effects. The 10-19 hint "she prefers quieter tracks" read 63% (not a pass); **dropped**.

### 3.3 Second sitting — do the picks repeat? (`npm run retestcheck`)
12 then 24 re-answers, listened a median **20 s per clip** (timing fix working). Compared only where the
three tracks were identical: **8 of 19 the same (42%)**; 5 rounds not comparable because the three tracks
changed since the first sitting (Vermillion, Kashpitzky, Funk Assault, Dj Babatr, Gary Beck). Bar: 95%
Wilson lower bound above 1/3 with ≥8 rounds (8 of 12 passes, 7 of 12 does not) — **NOT STEADY**. 95%
interval for 8/19 is about 23–64%, i.e. it neither confirms chance nor clear steadiness.
Post-hoc pattern, **not to be built on** (n=5 and 7): her first-sitting TOP picks repeated 4 of 5; her
mid/deep first picks repeated 1 of 7.

### 3.4 Rank quiz, careful answers (`verdicts --careful`)
24 answers: top 6, mid 9, deep 8, none 1. **Top beat deep 6 of 14 = 43%.** NOT A PASS. Picks spread almost
evenly over the three ranks (26% / 39% / 35%), as if rank did not matter. Never used "none" in the first
sitting (0 of 24); once in the second.

### 3.5 Which stored fact predicts the pick — careful answers
23 picks. **`artist's fan count (log)`: picked track had fewer fans than the average of the other two in
18 of 23 (78%), 99% lower bound 0.51 — SIGNAL.** The only one of 21. Next: danceability gap 17/23 (74%,
bound 0.47, not a pass), rank 15/23 (65%), key 8/13. Control 52%.
Honest weight: P(≥18 of 23 by chance) ≈ 0.5% per direction, ≈1% two-sided, over 21 fields ≈ 1 in 5 that
*some* field clears the bar by luck (fields are correlated, so slightly less). Supporting, independent of
this quiz: 0 of 103 usable saved tracks by artists over 50k fans against about 1.0 such track per
16-track page on random searches (`eloquent-cray` AUDIT-RESULTS, 10-16; caveat there: preset at save time
not recorded). Context from `GOALS.md`: "emerging and underground first". VERIFIED-CODE: **nothing in
`engine/match.ts` rewards a smaller artist**; the follower filter is the only thing and it ran only in
the browser.

### 3.6 Label experiment (`?mode=label`)
Pair = highest-ranked same-label track by a *different* artist (inside the first 100 ranks) vs the
different-label track nearest in rank. **Feasibility (MEASURED, `seedcheck -- --label`): 8 of 24 shared
seeds can fill a pair; 6 of 30 random playable seeds (20%); 23 had a label but no same-label peer; 1 had
no label.** By the rules: 4 answers kept, same-label 2 / different-label 2, 50%. Counting all 8 (not
allowed — chosen after seeing it) would be 5 of 8. Pass mark 65%; at n=8 even a pass would happen ~1 time
in 7 by chance. **Inconclusive by construction.** Parked. Post-hoc hint, not to be built on: where the
same-label track sat deep (ranks 46, 52, 75) it won 3 of 4.

### 3.7 Follower filter (`CRATE_SERVER_FILTER`)
**No result.** `npm run filtercheck` output was never pasted and no listening verdict was given. Mahta
was told in advance that no pass mark had been fixed, so any verdict would have been a first impression.
Code and planted tests exist (§5). Rules she set: keep ranking order, never re-sort or promote by
popularity, never pad ("curated better than lots of not-matched ones"), look no deeper than
`CRATE_FILTER_DEPTH` (default 200, my choice, tunable).

### 3.8 Small-artist boost (`?mode=boost`, branch `claude/boost`) — FAILED
**What it was.** `CRATE_SMALL_ARTIST_BONUS` (engine/match.ts): artists under 5,000 fans get the full lift,
none from 50,000 up or when the fan count is unknown, log-scale between, never for the seed's own artist,
capped at 0.1; unset = identical ranking (tested). The quiz showed, per shared seed, the best-ranked
track the boost brings onto page one (16) against the best-ranked track it pushes off, order shuffled, no
scores. Size fixed before listening at 0.04 (= 1.18 points, the related-artist lift); a bigger size is NOT to be
tried on the same ears.
**Feasibility (MEASURED, `seedcheck -- --boost`):** controls right; 24 of 24 shared seeds changed page one.
~14 were a clear small-for-big swap; ~8 were small vs small.
**A mechanism seen on one seed (MEASURED, `boostcheck -- "Dj Babatr - No Stop"`):** the boosted page was 16 of 16
at 10.0, and a track already at 10.0 (plain #2) fell off page one. Many tracks tie at the ceiling and the
tie goes to tempo distance (`match.ts`, read earlier), so the boost reshuffles the top rather than nudging it
(8 of 16 tracks changed on that seed).
**Result (MEASURED, `verdicts`, account `Test`, 24 seeds):** boost's track **9**, the one it pushed off **13**,
none **2**. 9 of 22 decided = 41%, 95% lower bound 0.23. Pre-set bar: ≥12 decided and lower bound above 0.50
(10 of 12). **NOT A PASS.** 13 of 22 for the old order is itself not distinguishable from a coin flip
(lower bound about 0.39), so the honest reading is "her ear sees no strong difference", with a slight lean
away from the boost.
**By-hand check from the pasted output (not a tool, 10 songs, not a rate):** where the pushed-off track was a
big artist (≳40k fans) against a small one, she picked the big one 6 times, the small one 4. So the lead in
§0 item 5 ("she picks smaller artists") did **not** carry over into a direct test.
**Gaps:** the boost section of `verdicts` does not print seconds heard and does not drop thin listens (the
first sitting had many 1–3 s clips), so it is unknown whether these 22 answers were properly listened to.
Adding a listening-time column is a print-only change and was offered; Mahta said stop here.
**Nobody else answered this quiz;** it is one ear.

---

## 4. Why did live matching get worse? — what is and is not known

**Not established.** A fair statement of the evidence:

* **Code:** no ranking code changed after 10-08. The 10-05→10-08 batch (score stretch/clamp/`reach`,
  keyless-seed stand-ins, related-artist +0.04, scene bonus not for the seed's own artist, genre guard
  live 10-07 and widened 10-08, MusicBrainz tags, tag-cache fix 10-09) all landed *before* Mahta said
  "matching is fine" on 10-09. Deployed engine code did not change after `0d2d95a` (10-10); the only later
  live code is the waveform UI `31437a4` (rebuild date unconfirmed, 10-15/16).
* **Data that did change (all from handoff docs, mixed denominators):** playable 48,363 (10-12) → 51,379
  (10-15) → 53,244 (10-19); stored 58,725 → 58,762 between two printouts ~14 h apart (**+37 overnight**);
  label coverage 78% (10-11, of stored) → 93% (10-16) → "99.6%" on 10-19 which divides by **playable**, so
  it is not comparable (`shape.cjs:17` divides by all stored). Genre coverage 76% → 91%.
  **Nightly artist growth off since 10-12; the pool now grows only from tester searches** (≈ up to 450
  songs per search: the artist's first 50 + 10 Deezer related artists × up to 40; skipped for 7 days
  per artist). The `Test` account's 57 searches after 10-12 (C3 table) and any other search on `crate-test` also grow it.
* **Measured on 10-16 (`eloquent-cray`, 30 random seeds):** the shared-genre bonus now changes 22 of 30
  first pages (5 of 12 on 10-12), 31 of 38 promotions by genre tag; scenecheck: genre-lift gap **0.00**,
  fires on 60% of the list. 58 of 103 saved tracks are no longer in the 64 the app sends for the same
  search (preset at save time not recorded). Removing the genre lift did **not** sound better to Mahta
  (≤1 of 4, not blind).
* **This session (MEASURED):** 5 of 24 quiz seeds had their rank-3/23/60 tracks change inside ~14 hours.
  Flags per distinct search: before 10-12 **0.02** (net 19 of 857, **19 of the 25 flags are Matt's**),
  after **0.02** (net 2 of 118). People active per day fell from 4–7 (early Oct) to 1–2 after 10-14;
  plays fell from hundreds a day to tens. 92 saves on 10-04 in one day, unexplained. **The "not related"
  complaints Mahta received are not visible as flags**; they probably came by message (no tester name or
  date recorded, `FEEDBACK.md` 10-15).
* **Mechanisms verified in code, size unmeasured:**
  1. Only tempo and key separate anything (`why -- 30`, key 0.16, bpm 0.10, others 0.02–0.07).
     More tracks sharing tempo and key → the top is decided by the flat dimensions and by fractions of a BPM
     among the 10.0 ties (`match.ts:131-134, 413`; live tempos have decimals). Worse as the pool grows.
  2. Score stretch 0.65–0.99 over 0–10: every 0.01 of bonus = 0.29 points; same-label 2.35, related
     artist 1.18, shared genre 0.59. The card number is overconfident; changing the stretch **cannot
     reorder** (monotonic).
  3. Dig-deeper / priority change / "follow match" re-send only the typed text, not the picked
     `deezerId`/`artistId` (`App.tsx` ≈179, 417, 762), so they can quietly resolve a different recording.
  4. A search's growth overwrites an artist's 25 nightly related links with 10 (`discover.ts:393-398`
     vs `scripts/grow.ts:54,242`). INFERRED effect.
  5. Follower filter ran only in the browser on the 64 sent (`DiggingRadar.tsx:83-91`); the server read
     `filters.followers` and never used it (`server.ts` ≈586, echoed ≈772).
  6. The genre guard cannot remove EBM, psytrance, trance, d&b (they read as club); untagged tracks are
     always kept.
* **Ideas already tested and killed (do not repeat):** energy out of the score (4–5), MusicBrainz tags as
  a scene lift (0.12 < 0.15), genre-bonus off + label cap (≤1 of 4, not blind), clip start (9 v 7),
  scene lifts as cause of the psytrance on the Ignez page, d&b leakage, commercial artists on that page
  (identical pages), label-as-scene (2/4, 0/3). Several were tested on **one seed** (Ignez - Euphoria).
* **One more honest possibility:** it may never have been much better; a smaller, hand-curated pool hid
  that the ranking cannot hear. Mahta's own words 10-20: "crate wasn't able to hear from the beginning
  but it was matching more related" — consistent with the pool, not the ranking, having done the work.

**The decisive, cheap, read-only experiment not yet built — the "time machine":** a switch that makes
matching ignore tracks with `analyzed_at` after a chosen date (e.g. 2026-10-09, the day she said it was
fine), and treat label/genre as unknown if `release_checked_at` is after it; then blind-compare old-pool
vs now-pool pages on her seeds with a pre-set bar. Reversible (no deletion). Caveat:
`saveTrack` rewrites `analyzed_at` when a better source replaces the analysis. **Do not delete tracks.**

**Five read-only measurement scripts exist, tested on planted databases, saved in
`handoff/measurements/` (`m_a.sh`…`m_e.sh`, planted answers in `EXPECTED.txt`, test builder
`build_test_db.cjs`, readable sources in `src/`).** Only **C** has been run live (the table above).
Run from `~/Crate`, paste the file's single line:
A = what arrived per day and its shape, before/after a cut date; B = when label/genre/preview/related
coverage jumped; **D = what each flagged seed/match pair had in common vs saves (most direct evidence)**;
E = share of searches from keyless / BPM-only seeds. Each takes an optional cut date (default 2026-10-12).
They open the database read-only, refuse a missing file, and never print `.env`.

---

## 5. Tools added this session (all read-only except the quiz page itself)

| command (run from `~/Crate-test`, with `CRATE_DB_PATH=/root/Crate/data/crate.sqlite DOTENV_CONFIG_PATH=/root/Crate/.env`) | what it does |
|---|---|
| `npm run seedcheck -- Name1 Name2` | a tester's past searches → resolves? playable? enough matches? (the seed-list gate; matches name by substring — use the **stored** spelling) |
| `npm run seedcheck -- --picked` / `-- --label` | Mahta's hand-picked seeds / how many seeds can fill a label pair |
| `npm run verdicts` / `-- --careful` | each person's quiz answers; top-vs-deep vs the 65% bar; label experiment; who picked what on shared seeds |
| `npm run fieldcheck` / `-- --careful` | 21 stored fields vs the picks; 99% Wilson bar; hash control; self-test first |
| `npm run retestcheck` | do the two sittings agree; bar 8 of 12 |
| `npm run filtercheck` / `-- "Artist - Title"` | old filtered page vs server-filtered page |
| `npm run boostcheck` / `-- "Artist - Title"` (branch `claude/boost` only) | plain vs boosted page one: 20 random seeds with the cost line, or one seed in full |
| `npm run seedcheck -- --boost` (branch `claude/boost` only) | how many shared seeds the boost changes on page one |

All refuse a missing or small (<10,000 playable/tracks) database — `engine/db.ts` creates an empty one at
import otherwise (§9.4 of the previous session). Each runs a known-answer control or self-test first.
`fieldcheck`/`retestcheck` import `engine/taste.ts`, which runs `CREATE TABLE IF NOT EXISTS` /
`ALTER … ADD COLUMN mode` (idempotent; the test copy already has the column).

---

## 6. Essentia (free "ears") — researched, not built (Mahta said "forget Essentia for now")

* Free open audio models from MTG-UPF; Discogs-EffNet gives a 1280-number "sound fingerprint" and 400
  Discogs style scores for a 30 s clip. VERIFIED by running it in the cloud container.
* **Measured (4-core x86 container, synthetic audio, 1 thread):** ≈ **1.96 s per clip**, peak RAM
  ≈ 811 MB, venv 698 MB (re-run and confirmed by the coordinator). 53,000 clips ≈ **29 h on one core**
  (my arithmetic). Real server speed UNKNOWN; accuracy on real club music UNKNOWN (the synthetic test
  only returned "Noise/Experimental").
* **Licences (read on `essentia.upf.edu/licensing_information.html`):** library AGPL-3.0 "for
  non-commercial applications"; models **CC BY-NC-ND 4.0** "for non-commercial use", proprietary licence
  "upon request" (another page says NC-SA; a commit titled "Fix model licensing information" is dated
  2026-10-10). A private 25-DJ beta is the likeliest fit; any paid/public Crate needs a licence from MTG.
  **Email MTG before relying on it.**
* Deezer guidelines (helper's reading, NOT confirmed by the coordinator): "Local Storage/Offline Storage
  of audio data is strictly forbidden." A batch job would have to delete each clip right after use.
  Crate already uploads previews to ReccoBeats, so the question exists today.
* Latest wheels are `cp314`, Linux x86_64/macOS only, `--pre` needed; no Linux aarch64 wheel found.
* Design if ever built: separate Python batch, new table `track_style`, never altering `tracks`; per
  search cosine over only the ~400 tempo-window candidates is cheap (arithmetic only). Off by default;
  tested first on ~200 clips of tracks in `taste_verdicts` with a pre-set bar and a shuffled control.
* Alternatives (unverified): Last.fm similar artists/tags (free key; one third-party summary says
  non-commercial by default, 5 requests/s from a client library); Discogs API (free token, 60/min
  authenticated per the OpenAPI spec; style fields unconfirmed).

---

## 7. Mistakes made in the cloud session, and their causes (read before trusting any claim above)

1. **Gave Mahta a link to a page that did not exist yet** (`/tastetest`, before it was built). Cause:
   answered "how do I share" before building. It fell through to the app's access gate.
2. **`seedcheck` printed only one of three testers** — I matched on her spellings (`dakot`, `rafan`) not
   the stored names (`Dokatanna`, `Rafaan`). Cause: took spellings from the user without listing the
   real ones first. The tool now lists every stored name before filtering.
3. **Device-id column cut to 8 characters made 28 devices look like one** (all `dev-1790…`). Cause: did
   not read `src/lib/access.ts` for the id format. Now 20 characters.
4. **Shipped the listening-time bug to `main`** (§2). Cause: `confirm()` read state right after `stop()`;
   no test could exercise real audio in the container, and I said so only after the fact. It then
   contaminated three analyses (any "too thin" rule, first-sitting times, the first rank-quiz verdict).
5. **Analysed the first sitting before checking its reliability.** Cause: the ear's repeatability is the
   first thing to test and I tested it second. The retest then downgraded results 3.1 and 3.2.
6. **A test of mine was wrong, not the code** (label quiz: a planted "rank 120" peer jumped to rank 1
   because of the very 2.35-point lift under study), and an assertion in the shared-list test assumed the
   wrong end of a newest-first list. Both caught by the known-answer rule.
7. **Local `main` was stale** when I fast-forwarded (it printed `create mode … StartTest.tsx`); the remote
   result was verified separately and was correct.
8. **Kave:** Mahta thought Kave had done part of the quiz; the data shows only Dokatanna. Recorded so it
   is not repeated as fact.
9. **The 10-12 audit docs' "live code = main" claim was true by commit but not by working tree**: the
   server had six uncommitted files. Found only when `git pull` refused.

---

## 8. Decisions, pre-set bars, and the proposed next step

**Decisions taken this session (Mahta and the session, in conversation):** do not change weights or bonuses on the evidence so far;
do not strengthen the label bonus; do not delete tracks; do not turn nightly growth back on without
evidence; keep pick-one data but treat it as noisy.

**Bars fixed before the data (do not move):** rank quiz — top beats deep ≥65% of picks; label quiz — same
label wins ≥65%; stored field — 99% Wilson lower bound above 50% with ≥10 informative rounds, both
directions; steadiness — 95% Wilson lower bound of "same track again" above 1/3 with ≥8 compared rounds
(8 of 12 passes, 7 of 12 does not).

**Decision 2026-10-20 (Mahta): stop testing knobs. Matching stays exactly as it is.** Small-artist boost
failed its bar (§3.8) and is not merged. Bars fixed for that test, kept for the record: ≥12 decided seeds and a
95% Wilson lower bound above 50% on "picked the boost's track". Nothing is built and waiting. The follower
filter has no result (no pasted `filtercheck`, no verdict) and stays off.

**Open questions:** is `main` on `64dbf45` on the server? Why did the server's pull ask for a password?
Who is "Test" (assumed Mahta)? Why 92 saves on 10-04? What changed the rank-3/23/60 tracks of five seeds
inside 14 hours? Does the `Test` account's heavy searching on the test copy distort the pool?

---

## 9. How to work with Mahta (unchanged, repeated because it matters)

Plain words, one screen, one command per message, end with the next step, say how to check it and how to
undo it. She is not an engineer and has ADHD. Brief her **before** touching matching. Commands run on the
server (`root@srv8359654402:~/Crate-test` for tools, `~/Crate` for live). Never print a `.env`. Set the
pass mark before listening and never move it. After one wrong explanation, measure — do not theorise.

---

## 10. Where this leaves the real problem (mismatches, vibe, style, genre) — written 2026-10-20

Mahta's closing words: "after all still have no idea what to do about mismatches and several vibe and
style and genres?" Nothing in this session answers that, and the document should not pretend it does.

**What was tried and what it taught.**
* Does the ranking predict her ear? No (50% / 43%; bar 65%). Does a shared label? Untestable at this size.
  Does any stored field? One lead (smaller artists, 18 of 23), and the direct test of it (§3.8) did not
  confirm it. Does a small-artist boost? No (41%).
* Her pick-one-of-three answers repeat only 42% of the time (chance 33%). **The instrument is too noisy to
  judge small changes**, so more weight/bonus tweaking judged this way will keep returning "no". That is
  the main reason to stop this line, not that the ideas were all bad.
* The code did not change after 10-08. What changed after is the **pool** (more tracks, more labels and
  genres filled in, growth only from tester searches). §4 lists the evidence; the cause is not established.

**Untried, in the order a fresh session should consider them (each needs Mahta's yes; brief her first):**
1. **Time machine (§4).** The only experiment that tests the one candidate cause that is not her ears: does
   an older pool (tracks first stored before 10-09) rank better than today's? Read-only, reversible, no
   deletion. Needs a pre-set bar and a blind comparison.
2. **Measurement D** (`handoff/measurements/m_d.sh`): what flagged seed/match pairs have in common versus
   saved ones. The most direct evidence about *which* matches are called wrong; run it before anything else
   that needs listening. A, B, E are cheaper still and have never been run.
3. **A steadier instrument:** a per-track "belongs / doesn't belong" quiz instead of pick one of three. UNTESTED
   idea; a steadiness test (same track judged twice) must pass before its results are used for anything.
4. **Tell users less than the system knows:** the 0–10 score is a monotonic stretch (cannot reorder) and
   is overconfident; Mahta asked about hiding it and making sort/filter do real work. A UI change, not a
   matching change; judge by whether testers' flags move, not by one ear.
5. **Outside ears for genre/vibe** (Essentia, shelved: licence is non-commercial/AGPL, ~29 core-hours for
   53k clips by arithmetic, no aarch64 wheels). Only after the licence question is answered.

**Not to repeat:** a bigger boost on the same ears; choosing weights from `data/crate.sqlite` (stale);
explaining matching from a grep; counting a post-hoc subgroup as a result.

