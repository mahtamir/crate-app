# AUDIT RESULTS — what the 2026-10-12 audit actually measured

`AUDIT.md` asked seven questions and told the next session to measure before claiming. This is what
came back. **Every number here is from the live server on 2026-10-12**, with the sample size and how
it was chosen, per the rule added to `CLAUDE.md` that day.

**Read this before re-running anything.** Two matching ideas were built, tested and killed here. The
measurements that killed them cost a day; repeating them costs another.

---

## The library, live 2026-10-12

| | |
|---|---|
| playable tracks | **48,363** |
| tracks with a label | 43,982 of 53,178 stored (**82.7%**) |
| artists over 50k followers | **5,681** (11.7% of playable) |
| no genre tag at all | 5,396 (11.2%) |
| carrying a pop/rock/metal/rap/jazz/folk/latin/reggae/soul tag | **8,498 (17.6%) — an over-count**, a track tagged "Electro\|Pop" is included |
| under 90 seconds (snippets, not tracks) | 628 (1.3%) |
| over 15 minutes (mixes, not tracks) | 97 (0.2%) |
| artists with MusicBrainz tags on file | 4,601 |
| playable tracks with ≥1 tag on a credited artist | **60%** (sample of 3,000 random playable) |

**BPM comes from one source.** 48,140 of 48,229 playable (**99.8%**) are `source = reccobeats` — a
catalog lookup, not a measurement. Only **86** were ever analysed from the preview clip. ReccoBeats'
catalog is keyed to Spotify track ids (every record it returns carries an `open.spotify.com` link),
so Crate's tempo is in practice inherited Spotify-era data.

**No garbage BPM values.** The most-repeated single value holds 74 tracks out of 48,229, at 124/125/
128/130 — which is just where techno and house sit. There is no placeholder number filling in for
"unknown". That worry is settled; don't re-open it.

---

## Question 1 — are four of the six dimensions doing anything? **ANSWERED: no.**

`npm run why -- 30` (30 seeds, ~9,000 comparisons). The gap is the top sixteen's average minus the
tail-of-300's average:

| dimension | weight | top 16 | tail | gap | verdict |
|---|---|---|---|---|---|
| bpm | 0.30 | 0.94 | 0.84 | 0.10 | weak separator |
| **key** | 0.20 | 0.92 | 0.76 | **0.16** | the only one that separates well |
| energy | 0.15 | 0.89 | 0.84 | **0.04** | flat |
| valence | 0.15 | 0.88 | 0.81 | 0.07 | weak |
| danceability | 0.10 | 0.89 | 0.87 | **0.02** | flat |
| instrumentalness | 0.10 | 0.87 | 0.76 | 0.11 | weak |

**Keyless seeds are worse: bpm, energy, valence and danceability carry 70% of the weight and
separate nothing.** Best match reads *higher* (9.4 vs 9.1) on *less* evidence.

**`AUDIT.md` pointed at the wrong command for this.** `npm run scores` only prints before/after
numbers for one seed. **`npm run why` is the tool.**

### The deeper finding: page 1 is ordered by the noise

From `npm run explain -- "GRoost - Plague"`: in the top twelve, **key was 1.00 for ten of twelve and
bpm 0.93–1.00 for all twelve.** The two dimensions that work are 50% of the weight and they are
*constant at the top of the page*. So whatever decides #1 from #9 is the four flat dimensions.

**And it gets worse as the pool grows** — more tracks at a perfect key and an exact tempo means the
good signals saturate sooner and the noise decides more. That is the honest answer to "will this
scale": as built, it degrades.

---

## Question 2 — are the scene bonuses too big? **ANSWERED: the label lift barely fires.**

`npm run labellift` (12 seeds that have a label): **5 of 12 first pages changed, 11 tracks promoted
— 7 by the weak genre tag, 4 by same label.** Only **one seed in twelve** got a same-label
promotion.

So the 2.35-point same-label lift is not too big so much as **almost never used**. 11 of 12 searches
get no scene signal at all.

**Two things seen in that output worth keeping:**
- On the one search where it fired (Bou — Creeper, Critical Music) it promoted 4 Critical Music
  tracks, **3 of them by the same artist**, and pushed off four different artists on four different
  labels. Page 1 went from 4 artists/4 labels to 2 artists/1 label. **That is a diversity loss
  produced by the lift**, and "less diversity" is what Kave reported twice. Not proof of his cause —
  a measured mechanism that produces his symptom.
- Mahta judged the GRoost swap by ear: the promoted track was fine, the displaced track was also
  fine, two others were off. **That swap was a wash, not damage.**

---

## Question 3 — is the BPM right? **ANSWERED, carefully.**

**Six tracks against Beatport: three disagreed** (Beatport 69, 74, 127 against a stored 112 for all
three). **That is not a rate.** Those six were taken off the top of a page Mahta had already said
looked wrong, which is exactly where a track with a bad tempo ends up. The mistake is written up in
`CLAUDE.md`.

**101 random tracks against Deezer** (`npm run bpmcheck`): Deezer had a BPM for only **23**. Of
those: **19 agreed within 2%, 3 differed by exactly double, 1 genuinely disagreed.**

- The three doubles are **not errors** — 82 and 164 are the same tempo to a DJ, and the engine
  handles half/double deliberately.
- **So the real disagreement rate on that sample is 1 in 23.**
- **What that sample cannot speak for:** Deezer knows the tempo of commercial releases more often
  than underground ones, so those 23 are the most mainstream quarter of the pool — the part least
  like the music Crate is for.
- **"Use Deezer as a permanent second opinion" is dead:** it only knows a tempo for ~23% of tracks.

**Honest position: BPM is mostly right, with occasional bad values that land where they do most
damage — the top of a page.** Settling it properly needs ~10 hand-checks on a *random* sample.

**Also found:** "Emmanuel Top — Hyper-tension" is stored with a **34-second duration**. Not a track.
628 playable rows are under 90 seconds. Small, real, not the main problem.

---

## Question 4 — score range · 5 — Kave · 6 — growth · 7 — learning

- **4. `npm run calibrate` was never run.** Still open. It only changes the number printed on the
  card — it is monotonic and cannot reorder a list — so it is the lowest-risk item on the board.
- **5. Kave is unexplained**, but the labellift output above is the first measured mechanism that
  produces "less diversity". Still waiting on his detail.
- **6. Growth fires on every search** — confirmed at `server.ts:600`.
- **7. 112 saves is not enough to learn from.** ~4 per person across 25 people; split across tempo,
  key and six dimensions, most combinations hold zero or one example. A per-user weighting would
  learn noise. **Don't build anything adaptive until that number is in the thousands.**

---

## Two ideas built, tested and KILLED. Do not rebuild without new evidence.

### 1. Take energy out of the score — **FAILED a blind listening test, 4–5**

`CRATE_NO_ENERGY_SCORE=1` in `engine/match.ts` zeroes energy's weight and scales the rest back to
1.0. **It is on the branch, off by default, and was never merged to `main`.** `npm run energytest`
prints page 1 both ways, with a `blind` mode.

The case for it was strong: energy measured flat at 0.04, and on the GRoost page it took #1 for a
track Mahta rejected off one she preferred, having lost to it on the other five dimensions.

**30 seeds: all 30 first pages would change, the #1 on 12.** Mahta judged 9 blind pairs on in-scope
seeds. **New order won 4, today's engine won 5.** Pass mark was 7 of 9, set before the run.

**A flawed signal was still better than no signal.** The diagnosis (energy is flat) is correct and
stands. The prescription was wrong.

*Post-hoc pattern, 9 data points, found after seeing the answers — NOT to be built on:* the new
order won on seeds with energy 0.71–0.97 and lost on seeds at 0.07–0.57. Clean split, no overlap. If
anyone ever wants it, it needs its own pre-registered threshold and a fresh sample.

### 2. MusicBrainz tags as a "same scene" lift — **FAILED the separation test, never reached ears**

`npm run tagcheck`. Pre-registered bars: coverage under ~40% kills it, gap under 0.05 kills it, gap
over 0.15 earns a listening test.

| | result |
|---|---|
| coverage (3,000 random playable) | 60% — **fine** |
| **seeds that have tags of their own** | **47% — dead on over half of all searches** |
| shared tags, top 16 vs tail | 0.71 vs 0.58, **gap 0.12 — under the 0.15 bar** |
| share with any shared tag | **38% top vs 33% tail** |

**That last row is what killed it.** A scene signal has to be *selective*. The label lift works
because it is rare and precise. Tag overlap happens on a third of everything, good and bad alike — a
lift on it would promote a third of the list and call the noise a scene.

**The bar was 0.15 and it came in at 0.12. The line was not moved.**

---

## What is still genuinely unknown

- **The real BPM error rate** on a random, underground-weighted sample. ~10 hand-checks settles it.
- **Whether `npm run calibrate` would change the floor/ceiling** at 48k tracks.
- **Whether anyone uses the Danceability or Energy presets.** One query over `usage_events`. Worth
  knowing before touching either — Danceability Focus puts **0.40** on the flattest dimension
  measured (gap 0.02).
- **Kave's actual cause.**
- **How energy is distributed across the pool.** Claimed in conversation as "full of loud records"
  and never measured. One query.

---

## Labels: the front-page idea is blocked by inventory, not code

Read-only counts of playable tracks, live 2026-10-12. **`npm run labels` is NOT a listing tool — it
is the backfill job that writes and spends Deezer quota.** `STATE.md` describes it wrongly as "what
labels exist in the library". There is no read-only label list in the project.

| label Mahta and Kave named | playable tracks | distinct artists |
|---|---|---|
| Drumcode | 108 | 42 |
| Dirtybird | 23 | 22 |
| Pets Recordings | 19 | 19 |
| Limousine Dream | 10 | **3** |
| **Trommel** | **0** | 0 |
| **Soundbots** | **0** | 0 |
| **TSOL** | **0** | 0 |

**Only Drumcode is deep enough to be a front-page entry point.** Shipping the other six would put
dead ends on the landing page.

**The quality test for any label string: tracks vs distinct artists.** Many tracks from many artists
is a real imprint. Many tracks from one artist is a self-release. Deezer's label field is free text
and holds things like "OurVinyl TV, Inc." — a session video channel, not a label.

**The biggest labels in the pool are not Crate's scene.** Hospital 323, RAM 199, Shogun 181,
Critical 152 — **855 tracks of drum & bass.** Then Armada (twice), Anjunadeep, Toolroom, Defected;
EMI, Columbia, XL; **Planeta Payner at 200 (Bulgarian chalga)** and **GameChops at 128 (video-game
remixes)**. Kompakt, Mute, Warp, Ninja Tune, !K7 and Drumcode are real and in scope, and outnumbered.

**A random 30-seed sample also produced doom metal, metalcore, Turkish pop, Brazilian funk, K-pop and
a Zelda track as seeds.** That is the 12% commercial problem seen in a random sample rather than a
cherry-picked page.

---

## The decision at the end of the day

**Stop changing matching. Work on the pool.**

Not because matching is finished — because two scoring changes were tested and both failed, the one
scene signal that works (the label) is limited by **inventory rather than code**, and pool work is
**additive**: it cannot make an existing page worse, so it carries none of the retention risk that
makes Mahta's "no silent changes to matching" rule necessary.

**Mahta's own framing, which is right:** we now know how matching works, what data exists, and what
it can and cannot do. What is not yet done is **layering those signals properly and making each one
solid** — rather than continuously tweaking weights.

**One correction to "we know fully":** the five items under *still genuinely unknown* above are
real gaps, and `npm run calibrate` has still never been run.

---

## Tools added 2026-10-12 (all read-only, all on the branch)

| command | what it does |
|---|---|
| `npm run bpmcheck` | compares stored BPM against Deezer's on a random sample. Paces its calls, stops on `deezer.isQuotaExhausted()` |
| `npm run energytest` | page 1 with and without energy in the score, side by side or `blind` |
| `npm run tagcheck` | MusicBrainz tag coverage, seed coverage, and whether tags separate matches. `pairs` for a blind listening set |

**The method that made the day worth it:** set the pass mark before looking, judge by ear not by
argument, and let the measurement kill the idea. Both of the day's ideas would have shipped on
reasoning alone and both were wrong.

---

# EVERY MISTAKE MADE ON 2026-10-12, AND WHAT CAUSED IT

Written at Mahta's instruction so no future session repeats them. **Read this list before trusting
anything in this file** - it is the honest other half of the measurements above.

| # | the mistake | the cause |
|---|---|---|
| 1 | Checked 6 tracks against Beatport, 3 disagreed, reported it as the library's BPM error rate. | **The 6 were taken off the top of a page Mahta had already called bad** - exactly where a track with a wrong tempo ends up. Never asked whether the sample could only come back one way. A random 101 found 1 real disagreement in 23. |
| 2 | Called the tempo gate "the solid part", then "built on a bad number", then neither. | **Flip-flopping on thin evidence.** Each verdict was delivered as settled. The honest position all along was "mostly right, occasional bad values, sample too small to say more". |
| 3 | Said the pool is "full of loud records". | **Invented a supporting fact for a story.** The energy distribution of the pool has never been measured. It is still not measured. |
| 4 | Handed over ~60 record labels from memory with confidence labels attached. | **Web search was available the whole time and went unused.** Hedging a guess instead of spending two minutes removing it. Checking found that **Trommel is a magazine, not a label**, and **TSOL is a compilation series on Limousine Dream**, not a separate imprint. |
| 5 | Recommended `npm run grow` to grow specific artists. | **Did not read the script before recommending it.** It walks the whole ~175-entry seed list in order, so it would have grown old entries instead. `npm run add -- --now "Name"` is the targeted one. |
| 6 | Explained four failed imports three different ways in one hour: ReccoBeats has no underground artists · the brake is eating the seed's tracks · Crate matches through too narrow a window. **All three wrong.** | **`engine/discover.ts` was never read - only grepped.** Three theories were built on one fragment of one function read without its surrounding lines. The actual answer (`318 seen · 225 already stored · 91 held back · 2 added`) was computed on every run and never printed. |
| 7 | Built an external reproduction of `catalogFor` that returned "0" for all 21 artists, and nearly reported it. | **The script's ReccoBeats calls were silently failing** (no User-Agent). It was caught **only** because one of the 21 had demonstrably imported 46 tracks an hour earlier and contradicted the output. **A check without a known-good control inside it is not a check.** |

## The pattern underneath all seven

**An explanation that fits and an explanation that has been verified are indistinguishable from the
inside while being produced.** Explaining is instant; checking costs a step. Under time pressure -
Mahta waiting, each run taking minutes - the cheap path was taken every time.

**Second pattern: reasoning from this session's own earlier conclusions instead of from the source.**
"ReccoBeats is a Spotify-derived catalogue" was established correctly in the morning. Hours later
*"so ReccoBeats doesn't have your underground music"* was built on that sentence rather than on the
code - and the code said something else. `CLAUDE.md` already forbids reusing a remembered number
without re-checking it. **The same rule applies to reusing your own conclusions.**

## What actually caught the errors - none of it was self-correction

- **Mahta's ears.** Killed the energy change 4-5 after it looked obviously right on 30 seeds.
- **A pass mark set before looking.** Killed the tag idea at 0.12 against a 0.15 bar.
- **Mahta saying "I guess this approach is broken."** Produced the full read that ended the guessing.
- **Mahta asking "why are you guessing when you have web search."** Produced the label corrections.
- **A known-good control inside a test.** Caught mistake 7 before it was reported.

**So: do not trust a session's judgement, including this note's. Trust the gates.** Two bad ideas
died at them in one day and neither died because anyone spotted it coming.

## What shipped despite all of this

**Nothing that changes what a tester sees.** Both matching ideas were tested and rejected. Every code
change is a read-only script, a read-only query, extra printing, or a switch that defaults to
current behaviour and was never turned on. Nothing reached `main`. Nothing was deployed. The one live
change was made by Mahta: `CRATE_GROW_MAX_SEEDS=0`.

---

# 2026-10-16 — the matching session's live measurements

All from the server, run by Mahta. Sample, how chosen, and confidence with each.

## `npm run why -- 30` — the six dimensions, re-measured

30 random seeds with a key, across three tempo bands. **Gaps identical to 10-12:** bpm 0.10, key 0.16,
energy 0.05, valence 0.06, danceability 0.03 (FLAT), instrumentalness 0.10. Weighted, all six separate
page one from the tail by **0.0915 raw = 2.69 points** - the same figure to three decimals as the 10-12
sample. **Confidence: high** - two independent random samples, four days and ~4,200 tracks apart, agree.

**Keyless seeds** (30 of the 92 `reccobeats-audio` tracks - a third of that whole population): **six of
seven dimensions FLAT**, 92% of the weight separating nothing; real separation **1.06 points**. Best match
averages **9.6 / 10** against **9.2** for keyed seeds - the less Crate knows, the higher it scores.
**Size:** 92 tracks, 0.2% of the library. A real defect on a small population, not the main event.

## `npm run shape`

56,609 stored, **51,388 playable**, 2,027 artists. Label **93.2%**, genre **91.0%** (78.0% / 76.1% on
10-11). 115-135 BPM **48.5%** (24,946 tracks) and rising; **100-115 stuck at 8.5% for 11 days**.
**Growth nearly stopped:** +9 playable from 10-15 to 10-16, against ~1,061/day over 10-11 -> 10-15; saved
tracks still exactly 120. Cause not checked (`npm run engagement`, `tail -n 50 ~/grow.log`). One candidate:
2,044 artists asked against 2,025 with playable tracks, and anything grown in the last 7 days is skipped.

## `npm run labellift -- 30` — the theory "coverage rose, so the lifts fire more" PASSED

Pass mark set before the run: clearly more than the 5 of 12 (42%) seen on 10-12. **Result: 22 of 30
(73%).** 30 random playable seeds with a label - not chosen where a problem was expected, so a rate.
**38 promotions: 31 by genre tag (7 on 10-12), 6 by same label (4 on 10-12).**

- **The tool only shows tracks that cross the page-one boundary.** Re-ordering inside page one, and
  anywhere in the top 100, is invisible to it. The clustering of genre promotions at #11-16 is what it can
  see, not evidence of mild damage. (Claimed otherwise in conversation first; Mahta pushed back; she was right.)
- Genre lift: `Unwound - Murder Movies` promoted **Radiohead - My Iron Lung** (XL) and dropped **Mr.
  Fingers - Empty** (Alleviated). On a Bulgarian pop seed (`Alisia`) it dropped **S Y Z Y G Y X -
  Misbehavior** on Cold Transmission.
- Label lift: `Phil Gonzo, Indigovox - Haunting Me` pulled three Moretin tracks from #35/#79/#88 to
  #3/#10/#11, two by Unholy. **The "less diversity" mechanism, reproduced on a second seed.**
- **Alias hole:** `Against All Logic` (Nicolas Jaar's alias, label Other People - his own) got a Nicolas
  Jaar remix lifted #86 -> #11. `artistsOverlap` only compares names.
- **Bonuses beat the double-time penalty:** `DjRUM - Ode` (67 BPM) got 133 BPM tracks promoted and Andy
  Stott - Dove stone (66 BPM, Modern Love) pushed off; `Levela - Nightmare` (87) lifted a 174 BPM track #56 -> #13.
- The random seed sample itself held The Wombats, Unwound, and two Bulgarian chalga records -
  the 12% commercial problem seen again in an unbiased draw.

## Two of Mahta's three bad seeds are not in the library

A read-only search for `fred`/`iluv`/`finit`/`andy bros`: **no `Fred again.. - iluv u`** - the only "iluv"
stored is `Effy, Mall Grab - iluv` (138 BPM). **No Finit / Andy Bros remix** - `%finit%` only matched
`Mfinity` (the query did not look for an *artist* called Andy Bros, so that one gap remains). Every
analysed search is stored, so what Crate identified when she searched these is **unknown**. Next time:
search them again and note which track Crate shows as the seed.

## What shipped from this

Two switches in `engine/match.ts`, both **off** - see `MATCHING.md` Part 7 - and `npm run scenecheck`.
Nothing changed for testers.

## `npm run scenecheck` — first live run, 2026-10-16

21 random playable seeds with a label, across three tempo bands; run on `~/Crate-test` against the live
database with `CRATE_GENRE_GUARD=1`. Not chosen where a problem was expected - a rate. Controls passed:
same key 71% top vs 39% tail (must separate); even id -0.03 (must be flat).

- **Shared genre: 60% of the top 16 and 60% of the tail. Gap 0.00, fires on 60% of the list.** By the bar
  that killed MusicBrainz tags (0.15, which they missed at 0.12) it is dead as a scene signal - a coin
  flip handed to most of the list. Confidence: high, ±3 points on the top-16 share.
- **Same label: fires on ~0% of a 300-deep list.** The run first printed "FLAT"; that verdict was wrong -
  with almost no matches sharing a label there is nothing to measure. `scenecheck` now says "too rare to
  measure" below 20 matches (checked on a library where every label was unique). The label lift is
  rare-and-violent, as `labellift` showed; its selectivity is still **unmeasured**.
- **Page one is already diverse by label and artist on average:** 15.3 different labels and 15.5
  artists of 16. The label cap (2) changed **2 of 21** pages; the worst page went from 4 tracks on one
  label to 2. So the cap fixes the stacked page, not the average one. "No diversity" from testers is more
  likely sameness of sound/scene - **not checked**; these were random seeds, not testers' searches.
- Without the genre lift **13 of 21** pages take different tracks, **15 of 21** reorder - but labels and
  artists per page barely move. Removing a meaningless lift does not add a meaningful one: what fills the
  gap is chosen by the same six numbers that cannot hear genre (one example brought in a mantra record,
  Sacred Earth, for a Skee Mask seed). **Mahta's ears decide; pass mark 3 of 4 pages, set before listening.**

### Listening test on those four pages — FAILED, 2026-10-16

Pass mark set before listening: ENTERS (both switches on) better on at least 3 of 4. **Mahta: 1 LEAVES,
2 LEAVES, 3 "not sure, maybe ENTERS", 4 "LEAVES I guess" - at most 1 of 4.** Switches stay off.

- **Same lesson as the energy test on 10-12:** the genre lift measures as noise (gap 0.00), yet removing it
  did not sound better - because what replaces it is chosen by the same six numbers, which cannot hear
  genre. Removing a meaningless signal does not add a meaningful one. (Said before the listen, not after.)
- Page 2 was the label-cap page: she preferred the two 1985 Music tracks the cap removed (Monty - Cargo,
  Alix Perez - Acid Jam). The cap fails its one test too.
- **Limits:** 4 pages, and not blind - she could see which list was today's. Enough to stop, not enough to
  prove the genre lift helps. **Do not rebuild either switch without new evidence and a blind test on the
  reference set.**

### `npm run recipecheck` died silently on its first live run — fixed, 2026-10-16

It printed the pool, then "Scoring the searches..." and stopped with no error, twice. **Cause, reproduced
here, not yet confirmed in the server's own log:** to judge each saved track it kept every search's full
ranked list (~20,000 scored candidates) in memory at once - **1,239 MB on 40 searches** on a synthetic
library the live pool's size (52,000 tracks, 25,731 at 115-135). Now one search at a time: **411 MB, same
answers cell for cell.** The tool was tested for correct answers on small libraries but never at full size
- that gap is what let it ship. **Test new tools at the live pool's size before handing them over.**

## `npm run recipecheck` — first full live run, 2026-10-16

Run on `~/Crate-test` against the live database (`CRATE_GENRE_GUARD=1`). Testers' judgements: **121 saved
tracks, 21 live flags; usable 103 saves and 15 flags** (4 searches no longer found, 20 tracks no longer in
their search's list). Ranks are recomputed on today's pool - not the list the tester saw.

| recipe | saved: page 1 | first 64 | higher | lower | gone | flagged: page 1 | first 64 | higher | lower | gone |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| today | 19 | 45 | - | - | - | 10 | 14 | - | - | - |
| tidy | 19 | 45 | 46 | 0 | 0 | 10 | 14 | 0 | 0 | 0 |
| underground | 19 | **49** | **85** | 0 | **0** | 9 | 13 | 6 | 0 | **1** |

- **Step-1 pass mark** (set before the run: fewer saved tracks removed than flagged ones, no page short):
  **underground passes** - 0 saved removed, 1 flagged removed (Matt's flag on Modeselektor - This, 95,459
  followers), no page short. Passes by a single track; read it as thin. **tidy does not pass by the letter**
  (0 removed on each side - not "fewer"), but every part of tidy is inside underground, so it is heard anyway.
- **No usable saved track is by an artist over 50k followers - 0 of 103.** On 21 random searches about 1 in
  16 page-one tracks is (1.0 per page). Testers' own searches may hold fewer, so no exact expectation - but a
  strong hint that testers do not keep famous records.
- **Only 45 of the 103 saved tracks are still in the 64 the app sends for that same search today; 19 on
  page one.** Each was in the first 64 when it was saved (the app sends no more), so **58 tracks testers
  wanted are now out of view.** Caveats: a non-Balanced preset or a filter at save time is not recorded, so
  some of the drift may be that. Still the strongest measured sign yet of "the pool grew, the matches got
  worse": good matches are being buried. **Not yet measured: how much of it is the scene lift** - one
  read-only run with `CRATE_NO_SCENE=1` answers it.
- 21 random searches: `underground` changes 11 of 21 first pages, famous tracks per page 1.0 -> 0.0, no page
  short; `tidy` changes 4 of 21, snippets/mixes 0.2 -> 0.0. **Half/double-time tracks on page one: 0.0** -
  the DjRUM case is rare; that idea is dropped.
- The memory fix held: the run completed on the live pool. `dmesg` showed no OOM line, so the cause of the
  earlier silent stops is reproduced here but **not confirmed** on the server.

### Correction: ties at 10.0 are NOT settled by database order on the live pool

Claimed earlier this session (and in the working doc) that tracks tied at 10.0 fall back to database row
order, and offered that as a mechanism for Kave's "less diversity". **Wrong for live data.** On `Ignez -
Euphoria` five tracks read 10.0 and the `tidy`/`underground` smaller-artist-first rule did not reorder
them - so they were never exact ties. Stored tempos are not whole numbers (138.02 vs 137.97), so the
tie-break on tempo distance settles them first; row order is reached only on an exact match to the last
decimal. The test library used whole-number tempos, which is why it showed row order. **So: the order of
the 10.0s is decided by fractions of a BPM** - not music, but stable as the pool grows, and **not** an
explanation for Kave. The smaller-artist tie rule in `tidy` will rarely fire on real pages.

### `underground` on ten known seeds, 2026-10-16

Tracks on page one that differ from today: Ignez - Euphoria 0 · 100Hz - The Field 1 · GRoost - Plague 2 ·
Ignez - I met you 2 · Anetha - Watch us glow 1 · Bou - Creeper 0 · Skee Mask - Calimance (Delay Mix) 3 ·
Solee - Years Gone By 2 · Against All Logic - Now U Got Me Hooked 1 · Phil Gonzo, Indigovox - Haunting Me 0.
A removed famous track leaves a gap; everything shifts up and the newcomer enters at the bottom (#14-16),
so the tabs can look identical at a glance - Mahta first read 100Hz and GRoost as identical.

### Listening test: `underground` - VERDICT PENDING, re-asked, 2026-10-16

Mahta's notes: "Emmanuel Top - Hyper-tension was better. Jon Hopkins - Contact Note is better. In Solee
Maceo Plex - Get Enough is better, almost all of them the second one is better" - then "I tried in test
environment". **This can be read two opposite ways:** the removed tracks (on live) were the better matches
-> test worse -> fail; or "the second one" is the second tab, the test copy -> test better -> pass. It was
first recorded here as FAILED; **that was a misreading risk, corrected before anything was built on it.**
Re-asked as one word per song (live / test / same). Pass mark unchanged: test better on at least 4 of 7,
worse on at most 1.

**Clarified the same day:** "the second one" meant the second song of each pair in the *removed - listen to
these* table - she was comparing the listed tracks with each other, and preferred the one the engine had
ranked lower. That is not a verdict on `underground` itself. **`underground` is shelved, not failed:** what
it changes lands at #14-16 and the top of page one looks identical in both apps, because page one opens on
a run of 10.0s the card cannot tell apart. Her pairwise preference (3 of 3 for the lower-ranked track) is
recorded as a signal against the current ordering near the top, not as a measured rate - three pairs, picked
from a list of tracks a recipe removed.

### Score scale: the 10.0 pile-up, 2026-10-16 - LIVE NUMBERS PENDING

`CRATE_SCORE_TOP` built and tested off-server (`MATCHING.md` Part 9). No live figure yet: the next step is
`npm run calibrate` on the server, which reports how many 10.0s page one carries today on testers' own
searches and what the suggested top would leave.

