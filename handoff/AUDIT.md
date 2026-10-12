# AUDIT — the brief for a fresh pair of eyes

Written 2026-10-12, at Mahta's request. She wants the next session to **read everything, then tear it
apart** — devil's advocate first, practical senior second.

---

## The rules of engagement (these are not negotiable)

1. **Read before judging.** `handoff/README.md`, then `MATCHING.md`, `STATE.md`, `DECISIONS.md`,
   `GOALS.md`, `FEEDBACK.md`, `QUEUE.md`, `IDEAS.md`. An audit that contradicts a decision without
   knowing why it was made is noise.
2. **Audit before editing. No code changes in the first pass.** Measure, read, run the read-only
   scripts. Then report.
3. **Never change anything without telling her first** — what you're changing, what it affects, and
   what she should expect to see afterwards. Her standing rule: no silent changes to matching.
   Matching changes ship behind a visible control that defaults to current behaviour.
4. **Run the query before making the claim.** Every wrong call in this project's history was a
   hypothesis stated as a finding. Say "I checked" or "I haven't checked", explicitly, every time.
5. **Never quote a library number from the local `data/crate.sqlite`.** It is stale. Live numbers come
   from the server.
6. **Be brutal about the work, not performatively harsh.** "This is weak and here is the measurement
   that shows it" is useful. "This is all wrong" without a number is not. If something is genuinely
   good, say so once and move on — she is not looking for reassurance, but a fake problem wastes her
   day as surely as a missed one.
7. **Protect the idea while attacking the execution.** Crate is for finding records nobody else is
   playing, across acid / funk / dark wave / minimal — not techno only, not a genre browser. An
   "improvement" that makes it return more famous or more generic records is a regression, however
   good the maths.

---

## What to attack first — ranked, with the evidence that already exists

### 1. Are four of the six scoring dimensions doing anything at all?
The code's own comment says energy, danceability, instrumentalness and valence "score almost every
mellow track at a given tempo 0.85 or higher." If that is true across the pool, **half the weight is
buying nothing** and the real ranking is tempo + key + bonuses.

**Never measured.** The tooling already exists: `ScoredMatch.parts` carries every dimension's weight
and similarity, and `npm run scores` reads the distribution. **This is the highest-value read-only
measurement in the project.** Do it first.

### 2. Are the scene bonuses far too big?
`SAME_LABEL_BONUS = 0.08` is worth **2.35 points out of 10** after the stretch — nearly a quarter of
the visible scale — on label strings that are unreliable Deezer free text with 78% coverage. It was
never deliberately chosen. The code's own comments contradict each other about its size (one says
"~0.8 of a point", another says "2.4 points"; the second is correct). Full arithmetic in
`MATCHING.md` Part 2. `npm run labellift` lets you hear it on and off.

### 3. Is the BPM right?
Everything — the tempo gate, the biggest weight — rests on a BPM measured from a 30-second Deezer
clip by ReccoBeats. **Whether it agrees with Beatport has never been checked.** The previous session
told Mahta it was "a different measurement, not wrong" and could not prove it. Six tracks and twenty
minutes settles it. If it's wrong, nothing else in the engine matters.

### 4. Is the score range still calibrated?
0.65 / 0.99 came from `npm run calibrate` on 42 seeds when the pool was roughly 31k tracks. It is now
52k. A bigger pool shifts the score distribution. Re-run it and compare — read-only.

### 5. Why does one power user say matching got worse?
Kave has said it twice. Unexplained. Candidates: the guard going live 10-07, tightening 10-08, and
the tag-cache bug that made it behave differently night to night until 10-09. The diagnostic path is
the kill switches (`CRATE_GENRE_GUARD`, `CRATE_NO_SCENE`, `CRATE_NO_RELATED`) — they turn behaviour
off in `.env` with a `pm2 restart` and no code change. **Mahta is waiting on his detail; don't start
changing weights to chase a feeling.**

### 6. Is the growth mechanism importing the wrong library?
12% of playable tracks are by artists over 50k followers. Traced with `npm run origin`: 939 arrived
as related artists **nobody chose**, 401 from testers' searches, 41 from the seed list. Growth fires
on *every* search and pulls 10 related artists × 25 tracks. One off-topic test search can import a
whole genre. The agreed next step is a **read-only backtest** over logged searches before any rule
changes.

### 7. Does anything learn?
112 saves, flagged not-matches and dislike reasons are in `usage_events`. **No weight, threshold or
bonus has ever changed because of any of it.** The loop is open at both ends. But see the warning
below.

---

## The trap in "make it learn"

Mahta wants a brain that improves as the app grows. That is the right goal. **A learning loop built
on top of unmeasured foundations will learn the wrong thing faster than a fixed one.** Items 1, 3 and
4 above are all read-only and all answer "is the thing we'd be learning from even measuring what we
think it measures?" Do them before proposing anything adaptive.

Also: 25 users and 112 saves is a very small amount of signal. Be honest with her about what can and
cannot be concluded from it — a per-user adaptive weighting on 112 data points would mostly learn
noise.

---

## What NOT to relitigate

These are settled, with reasoning in `DECISIONS.md`. Challenge them only with a measurement:

- **Untagged tracks are never blocked by the genre guard.** 39% of the thin band has no genre, and
  that's where the underground lives. This is deliberate and it is right.
- **Bonuses lift, they never penalise.** Almost every pair of tracks is on different labels; scoring
  that as a miss would drag the whole list down.
- **Missing measurements score zero, never get filled in or scaled up.** This was a real bug, fixed.
- **The scene lift never applies between a track and the seed's own artist.**
- **A track with no preview clip is never shown.** It can't be auditioned, so it reads as broken.
- **Confidence is calculated but not displayed.** Deliberate.
- The dead ends in `DECISIONS.md` — instrumentalness as the cause of the 100Hz case (measured, wrong),
  MusicBrainz on joint credits, caching tags forever, Playwright's ffmpeg. Don't retry them.

---

## Read-only commands for the audit (all on the server, `~/Crate`)

```
npm run shape        # the library: size, playable, tempo spread, coverage, users
npm run scores       # score distribution - start here for question 1
npm run bands        # the tempo shelves
npm run why          # why a seed's matches matched
npm run explain      # one seed, explained end to end
npm run calibrate    # what the floor/ceiling should be now - question 4
npm run labellift    # the scene bonus, on and off, seed by seed
npm run guard        # A/B: exactly what the genre guard adds and removes
npm run blocked      # 30 random blocked tracks, for auditing by hand
npm run notmatch     # every track a tester flagged, with labels and genres
npm run origin       # where the big-artist tracks came from
npm run engagement   # what testers actually do
npm run depth        # how deep the pool is around a seed
npm run labels       # what labels exist
```

None of these write anything. `npm run lint` (`tsc --noEmit`) type-checks without building.

**Independent testing:** there is no automated test suite in this project. QA so far has been
hand-checking live output. If the audit wants real regression safety, that is a gap worth naming —
but write it as a proposal, not a surprise.

---

## What Mahta wants out of the first reply

In her words: chew everything, then look at it fresh, be a killer, then brief her as a practical
senior. So:

1. **What's wrong**, with the measurement or the code line that shows it. Ranked by what it costs.
2. **Why it isn't the way it should be** — the mechanism, not the vibe.
3. **What to do today**, and what to stop, cut or refresh — and what each one buys.
4. **What she should expect to see** if she says yes to each.

Plain language. No jargon. One screen at a time, then ask. She has ADHD and will lose the thread on a
wall of text — a brutal audit delivered as ten pages is a failed audit. `learner.md` has the rest.
