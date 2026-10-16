# MATCHING — the whole engine, in plain words

Written 2026-10-12. Everything here was read out of `engine/match.ts` (430 lines) line by line, not
remembered. Where a number is measured, it says where from. Where it has never been checked, it says
so.

**This is the most important file in the handoff.** Matching is the product. Everything else is
plumbing around it.

---

# PART 1 — what actually happens when someone searches

A tester types a track. Crate finds it on Deezer, measures it, then does this, **in this exact
order**:

### Step 1. The tempo gate (a hard yes/no)
`db.findByBpmWindow(seed.bpm, tempoWindow(seed.bpm))`

Only tracks inside a tempo window survive. The window is **±6.5% of the seed's BPM**, with a floor
of 4 BPM so very slow tracks still get a usable window.

Why a percentage and not a fixed number of beats: a DJ's pitch fader moves by a *share* of the
tempo, so ±8 BPM is generous at 90 BPM and far too tight at 175. A flat window used to make fast
tracks nearly unmatchable — a 192 BPM record sat 7.9 BPM from a 199.9 BPM seed and scored almost
nothing, while a 100 BPM track scored full marks for being exactly half speed.

**Half and double time count.** A candidate at half or double the seed's tempo passes the gate,
because mixing at half time is a real DJ technique. It gets labelled and penalised (step 3).

**Anything outside the window is gone — it is never scored at all.** This matters more than anything
below: by the time scoring happens, everything left is already mixable. That is why all the scores
come out high and need stretching (step 5).

### Step 2. Four filters, applied before scoring
In order:
1. **Not the seed itself**, and not a live take or remaster of it (`sameRecording`). A remix *does*
   count as its own record and stays.
2. **Not already dug this session.** Matching works both ways, so without this, following a match
   hands you back the track you just came from as its own best result.
3. **Must have a playable preview clip.** Filtered *before* the per-artist cap and the limit, so "16
   matches" always means 16 you can actually hear.
4. **Not blocked by the genre guard** (Part 3), only when `CRATE_GENRE_GUARD=1`.

### Step 3. Score each survivor on six dimensions
Each dimension gives a 0–1 similarity, multiplied by its weight. **Balanced** (the default):

| dimension | weight | how similarity is calculated |
|---|---|---|
| **BPM** | 0.30 | `1 − (distance ÷ window)`, then **× 0.55 if it's a half/double-time match** |
| **key** | 0.20 | Camelot wheel compatibility (see below) |
| **energy** | 0.15 | `1 − difference` |
| **valence** (mood: 0 dark, 1 bright) | 0.15 | `1 − difference` |
| **danceability** | 0.10 | `1 − difference` |
| **instrumentalness** | 0.10 | `1 − difference` |

The other four presets a tester can pick: **BPM focus** (bpm .55), **Energy focus** (energy .35),
**Vibe focus** (valence .30, instrumentalness .20), **Danceability focus** (danceability .40). Every
preset sums to 1.0.

**Camelot key compatibility** — the DJ's wheel, scored: same key 1.0 · relative major/minor 0.8 ·
neighbour on the wheel 0.8 · energy boost/drop (two steps) 0.5 · diagonal 0.5 · **clash 0.1**.

**Why instrumentalness and valence are in there:** two tracks can be BPM- and key-identical and
still be completely wrong together — one has a vocal over the top, or one is a brooding dark-wave
record and the other is peak-time euphoria. Those two dimensions are what catch that.

### Step 4. A missing measurement scores zero — it never gets filled in
This is one of the most important rules in the engine and it was a bug once.

The total is divided by the **full** weight the preset asks for, not by the weight that could
actually be compared. Dividing by the compared weight used to scale the survivors up to fill the
gap, so a seed with no key (anything measured from a 30-second preview) had its other dimensions
inflated — and since BPM is a perfect 1.0 for every candidate inside the window, **a peak-time
techno track could read 9.5 against a dark-wave seed.**

**Exception — a keyless seed gets stand-ins.** When the *seed* has no key, acousticness (60%) and
loudness (40%) take over the key's 0.20 share rather than adding to it. They were already stored for
every track and never used, and they are exactly what separates a jazz ballad from a downtempo
electronic record — which the other four dimensions could not do, because they score almost every
mellow track at a given tempo 0.85 or higher. Only 85 tracks in the library (0.2%) have no key.

### Step 5. Stretch the score so the numbers mean something
`SCORE_FLOOR = 0.65`, `SCORE_CEIL = 0.99`.

Measured on the live pool: **the best match for a seed averages 0.90 similarity and the 300th still
averages 0.79.** Printed raw that is a 9.0 above a 7.9 — across all sixteen cards a tester sees,
half a point in total. The number then cannot say which to try first, which is the only job it has.

So: at or below 0.65 → 0, at or above 0.99 → 10, everything between spreads out in proportion. It is
**monotonic — the list order cannot change**, only how far apart the numbers look.

**These two numbers came from `npm run calibrate` on the live pool across 42 seeds.** The weakest
typical tail (5th percentile of the 300th match) was 0.68, the best top matches reached 0.98. An
earlier 0.45 / 0.95 set from the dev copy clipped badly — seven matches read 10.0 and the whole first
page piled against the ceiling. **(I previously wrote in STATE.md that I hadn't verified this. I was
wrong — it is documented in the code and in commits `ee001d2` and `7b18069`. Corrected.)**

The floor sits *under* the medians deliberately: set to the median tail similarity, one seed whose
deeper matches fell further than most had everything past rank 80 reading 0.0 — and a zero on a
track that "dig deeper" will happily serve is a worse lie than the inflated number it replaced.

### Step 6. "Reach" — judge a seed against what that seed could score
A dimension the *seed* lacks can't be scored for any candidate, so it caps the entire list. "Ignez —
I met you" tops out at 7.4 however good its matches are. Read against a range calibrated on
fully-measured seeds, its best match would read **2.6 out of 10** and the 300th would read 0.

So the similarity is divided by `reach` (the share of full weight this seed could ever score) before
stretching. It is a constant per seed, so **it cannot reorder a list**. A candidate missing a
dimension the seed *has* still loses those points, as it should.

### Step 7. Scene bonuses, added on top
Three lifts, added to the similarity *after* the reach division. **They are lifts only, never
penalties** — almost every pair of tracks is on different labels, and scoring that as a miss would
drag the whole list down instead of lifting the few that belong together.

| bonus | value | when |
|---|---|---|
| same label | 0.08 | both have a label and they match |
| shared genre | 0.02 | only if the label check didn't fire |
| related artist | 0.04 | Deezer lists the candidate's artist as related to the seed's |

**Never between a track and the seed's own artist.** An artist who self-releases has their own
*name* in the label field, so "same label" quietly became "same artist" and spent its whole lift
pushing the searched artist back up the page.

**Since 2026-10-16** the genre lift alone can be switched off with `CRATE_NO_GENRE_BONUS` (off by default) -
see Part 7.

### Step 8. Cap, sort, cut
Sort by score (ties broken by smaller BPM distance), then **at most 3 tracks per artist**, then take
the first 16. The per-artist cap stops one deep-catalogue artist filling the page.

A `confidence` figure (0–10: how much of the comparison was actually measured, times the least
reliable data source) is calculated and returned but **deliberately not shown** in the UI.

---

# PART 2 — the finding that needs attention first

**The scene bonuses are about three times larger than the code's own comments claim.**

The comment next to `SAME_LABEL_BONUS = 0.08` says *"~0.8 of a point out of 10"*. That is wrong, and
a different comment 20 lines below it says *"A label earns its 2.4 points"* — the two contradict each
other. Here is the arithmetic:

The stretch divides by `CEIL − FLOOR = 0.99 − 0.65 = 0.34`, then multiplies by 10. So **every 0.01
of bonus is worth 0.29 points on the card**:

| bonus | raw | **actual points out of 10** | what the comment claims |
|---|---|---|---|
| same label | 0.08 | **2.35** | "~0.8 of a point" ❌ |
| related artist | 0.04 | **1.18** | — |
| shared genre | 0.02 | **0.59** | "~0.2" ❌ |

**Why this matters:** the same-label bonus is worth **nearly a quarter of the entire visible scale**,
and it was never deliberately chosen — it was a first guess that stayed. It can outrank a genuinely
better sonic match by a wide margin. Label coverage is 78% and label strings are unreliable Deezer
free text.

Also worth checking in the same pass: **the half/double-time penalty.** `tempoFit` is multiplied by
0.55, and BPM carries 0.30 weight in balanced, so a half-time match loses up to `0.45 × 0.30 ÷ 0.34 ×
10 ≈ **4 points**` against an otherwise identical straight beatmatch. That may be right — it asks
more of the DJ — but it has never been sized against the live pool either.

**I have not changed any of these.** Matching changes need Mahta's go-ahead.

---

# PART 3 — the genre guard

On when `CRATE_GENRE_GUARD=1`. It is set on the server.

**Order:** Deezer's album genre first (it sits on the record, so it's closer to the music), and only
if that is blank, MusicBrainz's tags on the credited people.

**Verdict logic:**
- Matches a dance word (`electro|dance|techno|house|disco|trance|dubstep|drum & bass|garage|
  breakbeat|jungle|ambient|idm|electronic|ebm|industrial|synth-pop|synthwave|darkwave|bass music|
  grime|dub|downtempo|trip-hop|acid`) → **keep**.
- Matches a not-club word (`pop|rock|metal|jazz|blues|folk|country|rap|hip hop|r&b|soul|reggae|latin|
  african|asian|indian|brazilian|classical|kids|children|sports|comedy|spoken|film scores|games|
  chalga|singer-songwriter|emo|grunge|ska|gospel|opera|musical`) → **block**, unless the title says
  club version.
- **Anything else — including no tag at all — keep.** An unfamiliar word is not a reason to drop a
  record.

**Two deliberate holes, both to avoid throwing out real records:**
1. **Untagged is never blocked.** 39% of the thin 100–115 band has no genre at all, and on one real
   search the single best match (Mønic / Burial) was one of them. No evidence is not evidence against.
2. **A club-version title beats the tag.** `original mix|club mix|remix|rework|re-edit|extended|dub
   mix|vip mix|12" mix|dancefloor`. A distributor can file a record under Pop; nobody writes "Club
   Mix" on a folk song. In one sample this rescued Damon Jee's "Gauntlet - Original Mix" (filed as
   Disco) and "İstersen (Kougan Ray Club Mix)" (filed as Pop).

**On a joint credit, any one credited artist reading as club music clears the whole track** — on a
collaboration between a techno producer and a singer, the techno producer is why it's in the crate.

**Measured on the live pool:** of *tagged* playable tracks, **38% at 100–115 BPM and 51% under 100
BPM carry a genre that is not club music at all.** A 30-track sample of what the guard blocks held
Slipknot, Alter Bridge, Koffi Olomide, three Turkish pop records on Sony Music Turkey, one tagged
"Kids" and one tagged "Sports" — all of them reachable as matches for a techno seed before the guard.

**Why Deezer's genre is unreliable in both directions:** it sits on the album and is set by whoever
uploaded it to the distributor — not by the label, and not by anyone who listened to it. The guard
only acts on the direction that can be verified.

**Measured cost:** blocks ~30% of candidates at 106 BPM (was 22% before MusicBrainz tags arrived),
~9% at 126 and 130. On one page the worst score went **6.4 → 6.0**. Mahta audited the removals by
hand and kept it.

---

# PART 4 — how the engine got here, and what each change answered

Oldest first. Each line is a real commit.

| commit | change | what prompted it |
|---|---|---|
| `d19b81a` | Rebuilt matching on measured audio data with a local library | the original had no real measurements |
| `56cd271` | Show only measured values — real scores, fan counts, sections | placeholder numbers were on screen |
| `e2ce548` | Added the match-priority presets (Balanced / BPM / Energy / Vibe) | one fixed weighting didn't suit every dig |
| `09c3ac4` | Added Danceability as a fifth preset | — |
| `5c0a348` | **Weighted instrumentalness in** | vocals were outranking vibe: BPM/key-perfect matches felt wrong because one had a vocal |
| `6db9642` | **Added valence (mood)** | a brooding seed was surfacing hype, upbeat matches purely on tempo and key |
| `15eea0c` | **An unmeasured dimension no longer inflates the score** | a keyless seed had its other dimensions scaled up — peak-time techno read 9.5 against a dark-wave seed |
| `327dd5e` | Only show matches with a playable preview | unplayable matches read as broken |
| `8f6a169` | **Added the record label as a scene signal** | tempo/key/mood can't tell dark wave from peak-time techno; the label can |
| `148dbb9` | **Half/double time ranked below a straight beatmatch** | a 199.9 BPM seed returned ten 100 BPM tracks before the one real match at 192 |
| `a7f8898` | Keep digging forward instead of circling back | following a match handed back the track you came from |
| `8a8d501` | Built a tool to find which dimensions actually separate matches | suspicion that some dimensions were doing nothing |
| `761d2a2` | **Stretched the score over its real range** | best match 0.90, 300th 0.79 — the number couldn't say which to try first |
| `ee001d2` → `7b18069` | **Re-calibrated the range on the live pool** (0.45/0.95 → 0.65/0.99) | set from the dev copy, it clipped: seven matches read 10.0 |
| `5ae2e2b` | **Judge a seed against what that seed could reach** | a keyless seed's best match read 2.6/10 |
| `3b9989c` | **Acousticness + loudness stand in when the seed has no key** | key was the dimension that best separated good from bad, and preview-measured seeds have none |
| `37b1f24` | **Related-artist lift** | the only signal that knows what the music *is* — tempo can't tell mantra music from downtempo |
| `e8b708b` | `npm run labellift` — hear the scene lift on/off | no way to judge the bonus by ear |
| `f936b74` | **Scene lift only between different artists** | "same label" had become "same artist" and was pushing the searched artist back up the page |
| `ac60e2e` | **The genre guard** | searching techno returned Slipknot, jazz and Turkish pop |
| `08e615a` | MusicBrainz artist tags feed the guard | 24% of the library has no Deezer genre |

**Feedback that drove changes, by phase:**
- **Himan** — Copy did nothing with a mouse on desktop → fixed `757664a`.
- **Rafan** — the intro/drop timings didn't add up → the whole section-detection rewrite, `1fa9325`.
- **Kave (1)** — wants labels as entry points on the first page; digs by label and artist, not songs
  → queued, not built.
- **Kave (2)** — "a few days ago there were more diversity and matching, past days less." Said
  **twice**. **Never explained.** The honest candidates are the guard going live (10-07) and
  tightening (10-08), and the tag-cache bug that made the guard behave differently night to night
  until 10-09.
- **Mahta's own testing** — the Substaat picker bug (fixed `6910ae7`, not yet re-tested by a human)
  and the 100Hz bad-match case (still open; my instrumentalness theory was measured and **wrong**).
- **Flags from testers** (`npm run notmatch`) — the review tool exists and shows the seed's and the
  flagged track's label and genre side by side. **Nothing systematic has been built from what the
  flags say.**

---

# PART 5 — where matching actually stands, honestly

**What is solid:**
- The tempo gate. It is a percentage, it handles half/double time, and the reasoning is sound.
- The "missing data scores zero" rule. This was a real bug and the fix is correct.
- The score stretch, and the fact that it is monotonic so it can never reorder a list.
- The reach division, for the same reason.
- The guard's two holes (untagged kept, club titles win) are the right calls.

**What is weak, and known:**
1. **The bonuses are unsized.** 2.35 points for a shared label on 78%-coverage free-text strings,
   never deliberately chosen. (Part 2.)
2. **Four of the six dimensions may be nearly flat.** The code's own comment says energy,
   danceability, instrumentalness and valence "score almost every mellow track at a given tempo 0.85
   or higher." If that holds across the pool, 0.50 of the weight is buying very little and the real
   ranking is tempo + key + bonuses. `npm run scores` and the `parts` array exist to measure this.
   **Never measured.** This is the single biggest open question in the engine.
3. **Everything is measured from a 30-second clip.** BPM included. Whether that BPM agrees with
   Beatport has **never been checked** — I told Mahta it was "a different measurement, not wrong",
   and I cannot prove that. If ReccoBeats is wrong, the tempo gate is built on a bad number.
4. **The pool is the real limit, not the maths.** 12% of playable tracks are by artists over 50k
   followers, mostly arriving unasked through Deezer's related-artist graph. No weighting fixes a
   shelf full of famous records.
5. **100–115 BPM is 8.6% of playable and hasn't moved in nine days.** Seeds landing there get thin
   results, and the guard removes 30% of what little there is.
6. **Nothing learns.** Every save, flag and dislike reason is being recorded in `usage_events` and
   `npm run notmatch` can show them — but **no weight, threshold or bonus has ever been changed
   because of what a tester did.** The feedback loop is open at both ends.

---

# PART 6 — the scaling problem Mahta named

Her words: *"we are still struggling on having a solid math and logic for matching as we get bigger
we need to come up with a brain that works and gets better and expands as the app expands and gets
more used."*

**That is the right diagnosis, and it is worth being precise about why the current engine does not do
it.** Every number in it is a **fixed constant**, set once by a human:

- the tempo window (±6.5%)
- the six weights per preset
- the Camelot compatibility table
- the floor and ceiling (calibrated once, on 42 seeds, on a pool that was ~31k tracks and is now 52k)
- the three bonuses
- the per-artist cap and the 16-track page

**None of them move as the pool grows.** Two consequences, both already visible:

1. **The calibration goes stale.** The floor/ceiling were measured when the pool was much smaller.
   A bigger pool means more candidates inside every tempo window, which means the top of the list
   gets better and the score distribution shifts — so the stretch slowly stops matching reality.
   `npm run calibrate` should be a routine, not a one-off.
2. **Nothing gets better from use.** 112 saves, flagged not-matches and dislike reasons are sitting
   in the database, unused by the engine.

**The honest framing for the next session:** the engine is a well-reasoned hand-tuned scorer whose
every constant is defensible in isolation, and which has no mechanism for improving. Before anyone
builds a learning loop, the measurements in Part 5 (items 1, 2 and 3) have to be done — **a loop
built on dimensions that turn out to be flat, or on a BPM that turns out to be wrong, would learn the
wrong thing faster.**

Order to attack it, recommended:
1. Measure which dimensions actually separate matches (Part 5 item 2). Read-only.
2. Hand-check BPM against Beatport on 6 tracks (item 3). Read-only, costs 20 minutes.
3. Re-run `npm run calibrate` and compare to 0.65 / 0.99 (item 1 in Part 6). Read-only.
4. Size the bonuses from the live pool (Part 2). **Matching change — Mahta's go-ahead first.**
5. Only then: anything that learns from saves and flags.

**Steps 1–3 change nothing and answer the three questions everything else depends on.**

---

# PART 7 — 2026-10-16: two switches for the scene lift, both OFF by default

> **RESULT, same day: both FAILED the listening test (at most 1 of 4 pages better, pass mark 3).**
> They stay off and stay on branch `claude/eloquent-cray-qv33za`. Detail at the end of `AUDIT-RESULTS.md`.
> Do not turn them on, and do not rebuild them, without new evidence and a blind reference-set test.

**Nothing changed for testers.** Both switches are unset on the server, and unset means exactly the
engine described above - verified on a synthetic library: every ranked row of 20 random seeds came out
byte-identical before and after the change.

## Why, in measurements (all live, 2026-10-16 - full detail in `AUDIT-RESULTS.md`)

- All six sound dimensions together separate page one from the tail by **2.69 points** (`npm run why --
  30`, identical to 10-12 to three decimals). One shared label is worth **2.35**; label + related artist
  **3.53**. On keyless seeds the sound separates by only **1.06**.
- Label coverage rose to **93.2%** and genre to **91.0%** (from 78% / 76% on 10-11), so both lifts became
  ~43% more likely to fire. **The matching code itself had not changed since 2026-10-08.**
- `npm run labellift -- 30`: the scene lift changed **22 of 30** first pages (5 of 12 on 10-12). **31 of
  its 38 promotions were the genre tag**, 6 the label. The genre lift churns most pages a little; the
  label lift wrecks a few badly - one page took three tracks from one label (#35, #79, #88 -> #3, #10, #11),
  two of them by the same artist.

## The two switches

| switch | what it does | where |
| --- | --- | --- |
| `CRATE_NO_GENRE_BONUS` | skips the shared-genre lift (0.59 pts); the label and related-artist lifts stay | `sceneBonus` in `engine/match.ts` |
| `CRATE_MAX_PER_LABEL=<n>` | at most `n` tracks from one label in a list, like the 3-per-artist cap; applies to the whole ranked list, as the artist cap does | `labelCap` + the cap loop in `findMatches` |

Rules worth knowing:
- **A track with no label is never capped.** Two unknown labels are not evidence of the same one.
- A self-release carries the artist's own name as its label, so for those the tighter of the two caps wins.
- `CRATE_NO_GENRE_BONUS` follows the old trap: **any value counts as set**, `=0` included. To turn it off,
  delete the line. `CRATE_MAX_PER_LABEL` reads a number: unset, `0` or anything not a whole number = no cap.
- Both are read on every search, so `npm run scenecheck` can compare all four combinations in one run.

## How they were checked before shipping

A throwaway SQLite library with known answers, run against the old code and the new code:
- a genre-sharing track read **8.2**, an identical-sounding stranger **7.6** - predicted by hand before
  the run. With the switch: both **7.6**, nothing else moved, label tracks still lifted.
- five tracks on one label: cap 2 leaves exactly the **best two**; cap 1 leaves one; two no-label tracks
  survive cap 1; the artist cap still holds at 3; `abc` and `0` behave as unset.
- 20 random seeds over 900 random tracks: **default output identical row for row**.
- `npm run lint` clean.

## How to test them by ear before any tester sees them

1. `npm run scenecheck` on the server (read-only). Part 1 says whether genre and label are selective at
   all, on a sound-only ranking with two known-answer controls. Part 2 says what each switch changes on
   page one, and lists tracks to listen to.
2. Turn them on **only on `crate-test`** (port 3001), search the same seeds on both copies, listen.
   `crate-test` shares the live database, so its searches still grow the library.
3. Only then, and only with Mahta's yes, on the live app - and say so in What's New.

**Undo:** delete the line from `.env`, `pm2 restart` - no deploy, no code.

## What this does NOT fix (still open, in order)

- **The 10.0 ceiling and the tie-break.** Above 0.988 everything prints 10.0, and ties fall back to tempo
  distance, then database row order. Untouched.
- **The alias hole.** `artistsOverlap` compares name strings, so `Against All Logic` and `Nicolas Jaar`
  (one person) count as strangers and the label lift promoted his own remix #86 -> #11 on his own label.
  No data in Crate links the two names; the label cap limits the damage but does not close the hole.
- **The size of the label bonus.** The cap stops it stacking; whether 0.08 is right is a later question.
- **The related-artist lift** (+1.18 pts) - fed by the same Deezer graph that imported the commercial
  tracks. Not measured yet.
- **`npm run calibrate`'s ceiling is an artifact:** `rawScore` is capped at 10 before calibrate divides
  by reach, so whenever the top clips it suggests a ceiling of ~1.00 by construction. Do not set the score
  range from it until that is fixed.

---

# PART 8 — 2026-10-16: matching recipes, for the test copy only

> **`underground` is shelved, not failed** (clarified 2026-10-16, end of `AUDIT-RESULTS.md`): what it changes
> sits at #14-16, so the two apps look identical at the top of the page. The 10.0 pile-up is why - Part 9.

**Nothing changed for testers.** `CRATE_RECIPE` is not set on the live server, and unset means exactly the
engine above - checked against the original code, row for row, on a synthetic library.

## Why recipes, after the switches failed

The 10-16 listening test showed that taking a signal **out** does not make Crate hear better: what fills
the gap is chosen by the same six numbers. So these do not try to hear better. They remove what measurably
does not belong, and settle what the scoring **cannot** settle by Crate's own principles.

| recipe | what it does | evidence | risk |
| --- | --- | --- | --- |
| `today` | nothing | the control | none |
| `tidy` | (1) ties on shown score **and** tempo distance go **smaller artist first** instead of database row order; (2) drops tracks under 90 s and over 15 min, when the length is known | ties at the top are common (five 10.0s on Ignez; on a test library ties came out in insertion order); 628 snippets + 97 mixes (10-12) | very low: reorders exact ties, removes junk |
| `underground` | `tidy` + leaves out artists over **50k followers** (unknown kept) | 12% of the pool; the genre lift put Radiohead on page one; Mahta's first principle | medium: also removes famous records that are genuinely club music |

A smaller artist **never jumps a better match** - the follower count only settles exact ties. **Correction, same day:**
exact ties are rare on the live pool - stored tempos have decimals, so tempo distance settles the 10.0s
first. The smaller-artist rule seldom fires; `tidy` is in practice the snippet/mix filter. An unknown
follower count or length is always kept. Recipes live in `RECIPES` in `engine/match.ts`; adding one is a line.

## How they are judged

1. `npm run recipecheck` - the ground truth: each **saved** track keeps the search it was saved from
   (`saved_tracks.data.savedFromQuery`), each **flag** keeps the search and the track. A recipe should keep
   saves up and move flags down or out. It names every saved track a recipe would remove.
2. Mahta on `crate-test` with `CRATE_RECIPE=<name>`, the live app open beside it, same searches.
3. Pass mark set **before** listening. Only then, and only with her yes, anywhere near live.

`findMatches` is now two halves - `scoreCandidates` (slow: gate, filters, guard, score) and `pickMatches`
(fast: recipe, order, caps) - so a diagnostic scores a seed once and tries every recipe. Verified identical
to fresh searches over 38,480 rows. `npm run scenecheck` also measures the related-artist lift now.

---

# PART 9 — 2026-10-16: an honest top for the score (`CRATE_SCORE_TOP`), off unless set

**Nothing changed for testers.** Unset means exactly today's scale - checked against the original code, row
for row (hand-built page + 20 random searches).

## The problem

A track's real strength (`value` in `scoreCandidate`) is the sound similarity as a share of what the seed
could reach, **plus** the lifts: same label +0.08, shared genre +0.02, related artist +0.04. So it runs up to
about 1.1, but the card cuts everything from **0.988** up to the same **10.0**. Ignez - Euphoria's page one
opened on five 10.0s the card could not tell apart, settled by fractional tempo distance (one search, not a
rate - calibrate measures the rate) - so any change
(a recipe, a switch) moved tracks among identical-looking 10s or at the bottom, where nobody sees it.

The 2026-10-15 calibrate run suggested a ceiling of **1.00**. That was an artifact: it read `rawScore`, which
is clamped at 10, so it could never see past 1.00. Fixed - calibrate now reads `value`, unclamped.

## What the switch does

`CRATE_SCORE_TOP=<n>` (n above 0.99) keeps the scale **below 9.0 exactly as it is** - numbers, colours
(green from 8), order - and re-spreads only 9.0-10 over `SCORE_KNEE` (0.956) to n:

- **10.0 becomes rare**: it needs a strength near n.
- **Numbers from 9.0 to 10 come down** - a former 10.0 may read 9.3. It never reads *higher* than today.
- **The order changes only among tracks that show the same number today** - in practice the 10.0s - and
  they go in order of real strength instead of by tempo decimals. Everywhere else today's order is kept
  (`baseScore` is the tie-break that guarantees it).
- **Flag:** real strength includes the lifts, so among former 10.0s a same-label or related-artist track
  now comes first. Whether that sounds better is what the ear test is for.
- **Flag:** between 9.0 and 10 the scale is coarser than today (two tracks at 9.4 and 9.5 today can both
  read 9.1); their order is still today's.

## How it was checked

- 10 predictions written by hand before the run (`scoretop.mts`): unset = today; 1.10 splits three 10.0s
  into 9.9 / 9.8 / 9.3; a tie keeps today's order; past the top reads 10.0; unusable values (0.99, 0.98,
  text, empty, negative, Infinity) fall back to today; the curve never rises above today or goes down. All
  passed; removing the tie-break made two of them fail, so the test can fail.
- `npm run calibrate` carries three controls and **stops without printing numbers if one fails**: its
  "today" equals the engine's on every track; its kept shortlist rebuilds today's first 64 exactly; and the
  engine run with the switch really set gives its simulated lists (two reordered searches, one not). A
  deliberately wrong simulation was rejected. 52k-track pool: 40 s, 364 MB peak (heap capped at 512 MB in
  `package.json` - without the cap Node held 757 MB of garbage).
- The server prints `Score scale: today` / `soft top at <n>` / `today (CRATE_SCORE_TOP="x" is not above 0.99)`.

## How it goes live

1. `npm run calibrate` on the server - testers' own recent searches - prints the suggested n (10.0 starts at
   page one's 95th percentile, about one 10.0 per page), today vs soft side by side, and **where to listen**:
   the searches whose top five would change.
2. Set it on `crate-test` only, Mahta compares the top five against live on those searches.
3. Pass mark: on those searches the test top five is the same or better on at least two-thirds, worse on at
   most one. Then, with her yes, the same line in live `.env` and a restart. Undo = delete the line, restart.

