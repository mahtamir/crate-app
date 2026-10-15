# NEXT SESSION — the matching investigation

Written 2026-10-15 at Mahta's request. This is the brief for a **dedicated session on matching**.
Read all of it before saying anything.

---

## Why this session exists

Matching is the product, and right now it is failing **by ear** while passing **by numbers**:

- Mahta searched **Ignez - Euphoria**, **Fred again.. - iluv u** and **Finit (Andy Bros remix)**.
  Page 1 was full of 10.0 and 9.8 scores. She listened: *"key and bpm match but songs vibes not
  match at all ... they not the same or related for me."* Fred again.. returned **drum & bass**.
- Testers have reported **no diversity** and **unrelated matches** over the past few days. Kave
  reported "less diversity" twice before that (QUEUE item 14, still unexplained).
- Live `npm run explain -- "Ignez - Euphoria"` (2026-10-15): 10 of the top 12 are exactly 138 BPM,
  same key (bpm 1.00, key 1.00); every other measurement 0.80-1.00; five read 10.0. A related-artist
  bonus pushed a track that was weakest on tempo and key (0.78 / 0.80) to 10.0. A psytrance label
  (Iboga) sits at #2 for a techno seed. **A 10 means "identical on every number Crate has", and
  none of those numbers hear vibe, genre or scene.**

Mahta's own guesses, **not checked**: library growth, or a genre bias coming from what testers search.

## What she wants back

1. **What is not working now**, with the measurement or code line that shows it, ranked by cost.
2. **Why** - the mechanism, not the vibe. Including whether something changed in the past few days
   (growth, the jump in genre/label coverage, the guard, the pool's make-up).
3. **A plan and a map** for updating and **maintaining** the matching "brain" over time: what feeds
   it, every gate, score, bonus, filter and guard in order, what each is worth, which signals exist
   but are unused, and how a change gets tested and kept honest as the pool grows.

**No code changes in this session's first pass.** Read, measure, report. Any change to matching is
briefed to her first and ships behind a visible control that defaults to current behaviour.

---

## Step 1 — read, in this order, in full (not grep)

1. `CLAUDE.md` — the hard rules. It changed on 2026-10-15 (new rules at the top: read before you
   speak about code; say how many, how chosen, how confident).
2. `learner.md` — how Mahta wants to be talked to. Applies to every reply.
3. `handoff/README.md`, then `handoff/STATE.md` (section 1 is updated 2026-10-15).
4. `handoff/AUDIT-RESULTS.md` — **including the last section, the seven mistakes of 2026-10-12 and
   what caused each.** Do not repeat them. Two matching ideas were built, blind-tested and killed
   there (energy out of the score; MusicBrainz tags as a scene lift). Don't rebuild them without new
   evidence.
5. `handoff/MATCHING.md` — the engine, step by step, every weight and constant, change history.
6. `handoff/DECISIONS.md` (incl. the dead ends), `handoff/GOALS.md`, `handoff/FEEDBACK.md` (read the
   2026-10-15 entry), `handoff/QUEUE.md` (PART 0 first, then C — the open investigations),
   `handoff/AUDIT.md`, `handoff/POOL-TARGETS.md`, `handoff/IDEAS.md`, `handoff/CHANGELOG.md`.

**Docs are dated; the code is the truth.** Where a doc and the code disagree, the code wins, and
say so. Any number in a doc is a past reading - re-check it live before repeating it.

## Step 2 — read the matching path end to end

Every file, top to bottom, plus what calls it and what it calls. If you have not read a file, say
"I have not read X" instead of explaining it.

| file | lines | what it is |
|---|---|---|
| `engine/match.ts` | 430 | the whole scorer: tempo gate, filters, six dimensions, stretch, reach, scene bonuses, genre guard, per-artist cap |
| `server.ts` lines ~524-700 | | the `/api/search` route: how a search runs, and **line ~600, growth fires on every search** |
| `engine/discover.ts` | 477 | library growth: what a search pulls in (seed catalogue + related artists, up to ~450 tracks) |
| `engine/analyze.ts` | 318 | how a searched track is identified and measured |
| `engine/adapters.ts`, `engine/reccobeats.ts`, `engine/deezer.ts` | | where every number comes from (BPM, key, energy... are ReccoBeats catalogue values, Spotify-era, not measured from audio) |
| `engine/db.ts` | 640 | the queries matching runs on |
| `engine/musicbrainz.ts`, `engine/normalize.ts`, `engine/types.ts` | | artist tags; name matching; the shapes |
| `scripts/why.ts`, `explain.ts`, `guard.ts`, `labellift.ts`, `notmatch.ts`, `origin.ts`, `engagement.cjs`, `calibrate.ts`, `depth.ts`, `bands.ts` | | the read-only tools - read each before recommending it |

**Not read-only, never run "to look":** `npm run labels` (writes), `npm run schedule` (rewrites
cron), `npm run grow` / `previews` / `related` / `tags` / `add` (write). See STATE.md section 7.

## Step 3 — gather live evidence (Mahta runs them; one command per message)

Everything runs on the server, `root@srv8359654402:~/Crate`. Never on her laptop, never from the
local `data/` copy. Suggested order - re-check each is still read-only by reading it first:

- `git log --oneline -1` — which version is live (see QUEUE PART 0 item 1).
- `npm run shape` — the pool today.
- `npm run explain -- "<seed>"` for her three seeds - Ignez - Euphoria is already in FEEDBACK.md;
  Fred again.. and Finit are not yet run.
- `npm run why` — which dimensions separate anything, on today's pool.
- `npm run notmatch` — every match a tester flagged as wrong. **This is the closest thing to ground
  truth Crate has.**
- `npm run engagement` — what testers actually search, play, save, flag.
- `npm run origin`, `npm run guard`, `npm run labellift` — where the pool came from; what the guard
  and the label lift change.
- `crontab -l` and `tail -50 ~/grow.log` — what the nightly job does now.

With every figure: **how many were looked at, how they were chosen, and how confident.** A sample
picked from where a problem was expected is not a rate - say so in the same sentence.

## Questions the report must answer

1. **Why do near-identical numbers produce different-sounding music?** What can ReccoBeats' six
   values actually tell apart, and what can't they (genre, scene, sound design, era)?
2. **What signals does Crate already hold but barely use?** Label 92%, genre 90% (2026-10-15),
   MusicBrainz artist tags, related-artist links, tester saves and "not a match" flags. Which are
   reliable enough to lean on, measured, not assumed?
3. **Diversity:** is page 1 dominated by one artist, label or sub-scene? Measure it over many seeds.
   AUDIT-RESULTS found the label lift turned one page from 4 artists / 4 labels into 2 / 1.
4. **Did something change in the past few days?** Pool make-up by tempo and genre, coverage jumps,
   what tester searches imported (growth fires on every search and the nightly fetch is off).
5. **Is the related-artist bonus helping or hurting?** It lifted a weak match to 10.0 on Ignez.
6. **What would a maintainable "brain" look like** — a fixed set of reference seeds with Mahta's
   own judgements to test every change against, a calibration routine as the pool grows, and a rule
   for when a change ships. Be honest that 120 saves across 28 devices is too little to learn from.

## How to work with her

- `learner.md` in full. Short, one screen, plain words, one step at a time, end with the next step.
- **One command per message.** Say how to check it worked and how to undo anything that writes.
- **Her ears are the test.** Every idea so far that looked obviously right on numbers and was then
  listened to blind failed (energy 4-5). Set the pass mark before listening, and never move it.
- When she says something sounds wrong, stop explaining and go and measure.
- After one wrong explanation, the next move is a measurement or a full read, never a second theory.
