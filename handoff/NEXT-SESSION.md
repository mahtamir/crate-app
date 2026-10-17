# NEXT SESSION — matching, continued

Written 2026-10-17, at the end of the 2026-10-16 matching session. **Read all of it before saying
anything.** The 2026-10-15 brief that started the investigation is in git history (`git show
ec7081f:handoff/NEXT-SESSION.md`); everything it asked for has been answered below or in the files named.

Confidence marks used here: **[live]** measured on the live server 2026-10-16 · **[tested]** proven on
synthetic test libraries, not on live · **[ear]** Mahta's listening · **[check]** not verified - check
before repeating · **(unsure)** a guess.

---

## 0. Before anything - the branch

**All of the 2026-10-16 work is on `claude/eloquent-cray-qv33za`, 11 commits ahead of `main`, NOT
merged.** `main` does not have these docs, the switches or the tools. Start with:

```
git fetch origin claude/eloquent-cray-qv33za && git checkout claude/eloquent-cray-qv33za
```

- **Do not merge to `main` or push to it without Mahta's yes** - she has not answered that question yet.
- The **live app runs `main`** (checkout `31437a4` or later per QUEUE PART 0 - confirm with
  `cd ~/Crate && git log --oneline -1` on the server). Nothing from the branch is live.
- Every matching change on the branch is **behind a switch that is off by default**. Unset = today's
  behaviour, checked row for row against the original code.

## 1. Read, in full (not grep), in this order

1. `CLAUDE.md`, `learner.md` - hard rules; how Mahta wants to be talked to.
2. This file.
3. `handoff/MATCHING.md` - Parts 1-6 are the engine; **Parts 7, 8, 9 are 2026-10-16** (switches,
   recipes, score scale).
4. `handoff/AUDIT-RESULTS.md` - the sections dated 2026-10-16 at the end, including the corrections.
5. `handoff/STATE.md` - the switch table (search `CRATE_`) and the command table.
6. `handoff/FEEDBACK.md`, `handoff/QUEUE.md` PART 0, `handoff/CHANGELOG.md` top section.
7. Then the code the next task touches, end to end: `engine/match.ts` (the whole scorer, ~560 lines),
   `scripts/calibrate.ts`, and `server.ts` around the `/api/search` route and `app.listen`.

## 2. The problem, in one screen

Matching passes by numbers and fails by ear. Seeds that started it: **Ignez - Euphoria**, **Fred
again.. - iluv u**, **Finit (Andy Bros remix)** - page one full of 10.0s that sound unrelated; Fred
again.. got drum & bass. Testers: "no diversity", "unrelated matches".

What was established:

- **Nothing in the matching code changed recently** - unchanged since 2026-10-08 [live, git log]. What
  changed is the data around it: label coverage 78% -> 93%, genre 76% -> 91%, so the bonuses fire far
  more often [live, `npm run shape`].
- **Crate hears with six catalogue numbers** (tempo, key, energy, mood, danceability, instrumental -
  ReccoBeats, Spotify-era, not measured from audio). After the tempo gate almost everything scores high,
  and these numbers cannot tell genre, scene or sound design apart. A 10 means "identical on every number
  Crate has", not "sounds alike".
- **The top of page one piles up at 10.0.** Every strength from 0.988 up is cut to the same 10.0; ties
  are settled by tempo decimals. Ignez - Euphoria opened on five 10.0s [live, one search - **not a
  rate**; `calibrate` will measure the rate]. Consequence: any change to ranking moves tracks among
  identical-looking 10s or at #14-16, where nobody sees it.
- **The genre tag is noise** as a scene signal [live, `scenecheck`], yet it made **31 of 38** page-one
  promotions [live, `labellift -- 30`; 7 of 11 on 10-12].
- **Mahta's ear prefers the track the engine ranked lower** - 3 of 3 pairs [ear; three pairs, picked
  from tracks a recipe removed - **not a rate**].
- **Testers' saves are drifting out of reach:** 58 of 103 saved tracks are no longer among the 64 a
  search sends; 0 of 103 are by artists over 50k followers [live, `recipecheck`, every save with a
  recorded search]. Cause not measured: pool growth, or the bonuses (see section 6).

**The lesson of the day:** taking a signal *out* does not make Crate hear better - what fills the gap
is chosen by the same six numbers. The two real levers are (1) an **honest score scale**, built, and
(2) a **sound fingerprint** (audio embedding), not started.

## 3. What is on the branch - works / does not

| thing | what it is | status | evidence |
|---|---|---|---|
| `CRATE_SCORE_TOP` | re-spreads only 9.0-10 so 10.0 is rare; below 9.0 numbers, colours, order untouched; order changes only among tracks showing the same number today | **built, tested, OFF, not yet tried on live data** | [tested] 10 hand-worked predictions pass and fail when the tie-break is removed; default = original code row for row. MATCHING Part 9 |
| `npm run calibrate` (rewritten) | real (unclamped) strength on testers' recent searches; suggests the `CRATE_SCORE_TOP` value; today vs soft side by side; **"WHERE TO LISTEN"** list | **built, tested, never run on the server** | [tested] three controls, stops on failure; a deliberately wrong simulation was rejected; 52k-track pool 40 s, 364 MB (heap capped 512 MB) |
| recipes `CRATE_RECIPE` = `today` / `tidy` / `underground` | tidy: snippets <90 s and mixes >15 min out, exact ties smaller artist first; underground: + no artists over 50k followers | built, OFF on live. **underground SHELVED** - its changes land at #14-16, invisible | [live] recipecheck; [ear] tabs looked identical at the top |
| `npm run recipecheck` | each recipe against testers' saves and flags; `-- "artist - title"` shows page one per recipe | **works** on the server | memory fixed 1,239 -> 411 MB |
| `CRATE_NO_GENRE_BONUS` | drops the shared-genre lift | built, OFF, **FAILED by ear** (1 of 4) - keep off | [ear] |
| `CRATE_MAX_PER_LABEL` | per-label cap like the 3-per-artist cap | built, OFF, **FAILED by ear**; does not fix diversity (pages already show 15.3 labels on average) | [ear] [live] |
| `npm run scenecheck` | does a signal pick out a scene, with two known-answer controls | **works** | [live] |
| startup log | server prints `Matching recipe: ...` and `Score scale: ...` | works | [tested] on a built server, three cases |

Mahta's working doc (plan, results, corrections): https://claude.ai/code/artifact/b42adf7b-67f1-4bbb-9be6-54774e492e46
- **it stops before the score fix**; this file is newer.

## 4. Where everything stands right now

- **Live** (`~/Crate`, pm2 `crate`, http://crate-ai.duckdns.org): runs `main`, no new switch set.
  `.env` has `CRATE_GENRE_GUARD=1` and `CRATE_GROW_MAX_SEEDS` **twice** (`=15` then `=0`; the last wins,
  so nightly seed growth is effectively off) [check - from STATE.md].
- **Test copy** (`~/Crate-test`, pm2 `crate-test`, port 3001, http://crate-ai.duckdns.org:3001):
  **shares the live database** (`CRATE_DB_PATH` in its pm2 env); its own `.env` mirrors live's CRATE lines
  **plus `CRATE_RECIPE=underground`, still set**. Its code is a branch commit from **before** the score fix
  (unsure which - `cd ~/Crate-test && git log --oneline -1`). `git pull` there **asks for a GitHub login** -
  never paste a password or token into chat.
- **Branch**: everything in section 3, pushed. Last code commit `f97fe90`.

## 5. Next steps, in order (one server command per message)

1. **Measure** (read-only, ~1 min):
   `cd ~/Crate-test && git pull origin claude/eloquent-cray-qv33za && CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run calibrate`
   Worked if three `Control:` lines show full counts. Read: 10.0s per page today, the suggested value,
   the WHERE TO LISTEN list. If it suggests nothing ("No pile-up"), say so - the fix is then not needed.
2. **Clean the test copy** so only one thing changes: `cd ~/Crate-test && sed -i '/^CRATE_RECIPE=/d' .env`
3. **Rebuild it with the score fix and switch it on**:
   `cd ~/Crate-test && npm run build && echo 'CRATE_SCORE_TOP=<value from step 1>' >> .env && pm2 restart crate-test`
   Check: `pm2 logs crate-test --lines 30 --nostream | grep -E "Matching recipe|Score scale"` must say
   `Matching recipe: today` and `Score scale: soft top at <value>`.
4. **Ear test**: Mahta searches each WHERE TO LISTEN seed on :3001 and on live, compares the top five.
   **Pass mark, set before listening: test same or better on at least two-thirds, worse on at most one.**
   Do not move it afterwards.
5. **Only with her yes - deploy.** Needs the branch's code on live: merging to `main` is her call (the
   branch also carries the off-by-default switches and tools). Then `cd ~/Crate && git pull origin main &&
   npm run build`, add the same `CRATE_SCORE_TOP=` line to `~/Crate/.env`, `pm2 restart crate`, check the
   log line. **Undo:** delete the line, `pm2 restart crate`.

Flags to tell her before step 4 (she has heard them once):
- numbers between 9.0 and 10 come down - a former 10.0 may read 9.3; nothing ever reads higher than today;
- among former 10.0s, same-label and related-artist tracks now come first (real strength includes the lifts);
- between 9.0 and 10 the scale is coarser (today's 9.4 and 9.5 can both read 9.1; their order is kept).

## 6. After the score fix - the bigger work

1. **`CRATE_NO_SCENE=1 npm run recipecheck`** on the server: do the lifts explain the 58 lost saves? S, read-only.
2. **Sound-fingerprint research before any code**: audio embeddings from the 30 s previews - cost, speed,
   quality on underground techno / leftfield, and the **rights** to analyse Deezer previews. L.
3. **A 20-song blind reference set** from Mahta, each with her verdicts, to test every future change against. M.
4. Phase 0 leftovers never run: `npm run notmatch`, `npm run engagement`, `tail -n 50 ~/grow.log`.

## 7. Mistakes made 2026-10-16 - do not repeat

Each was stated, then corrected the same day (AUDIT-RESULTS has detail):
- "Ties at 10.0 fall back to database order" - wrong on live: stored tempos have decimals.
- "73% sounds worse than it is" - softened a number that only counts boundary crossings.
- "A label cap fixes diversity" - pages already average 15.3 labels.
- "Keyless tracks are a big problem" - 92 tracks, 0.2%.
- underground recorded as FAILED before her ambiguous notes were clarified.
- Recipe differences claimed visible when they sat at #14-16 - **she had to say it twice.** Before
  proposing any ranking change, show *where on the page* it lands.
- recipecheck died silently on the server (memory). Any new script that scores many searches: one search
  at a time, cap the heap, print progress.

## 8. Working with Mahta (short - learner.md is the full version)

- Not an engineer. Plain words, one screen, end with the next step. Commands copy-paste ready, for the
  **server**, one per message, with how to check it worked and how to undo it.
- **Her ears are the test.** Set the pass mark before listening; never move it.
- When she says something looks wrong: stop explaining, go and measure. After one wrong explanation the
  next move is a measurement or a full read, never a second theory.
- With every number: how many, how chosen, how confident; "not a rate" when picked from a problem area.
- Never run `npm run schedule` or the writing scripts (`labels`, `grow`, `previews`, `related`, `tags`,
  `add`) "to look". When showing `.env`, only `grep '^CRATE'` lines - it holds passwords and API keys.

## 9. Loose ends (not urgent)

- Alias hole: Against All Logic = Nicolas Jaar are treated as different artists.
- Fred again.. and Finit are not in the library [live, query 2026-10-16].
- What's New still promises a "Full clip" button (`src/content/changelog.ts`).
- Duplicate `CRATE_GROW_MAX_SEEDS` lines in live `.env`.
- QUEUE PART 0 items 2-5 are still open.
