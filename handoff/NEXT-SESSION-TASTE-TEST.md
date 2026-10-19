# NEXT SESSION — build and run the taste test

Written 2026-10-19, at the end of the read-only matching session. Read
[`SESSION-2026-10-19.md`](SESSION-2026-10-19.md) first, in full, including section 9 (the four wrong
calls and why each happened).

---

## Why this session exists

Matching passes by numbers and fails by ear. In the previous session five candidate explanations
were tested on the live pool and **all five were eliminated**: the scene lifts, drum & bass leaking
through the tempo gate, commercial artists, the record label as a scene signal, and the clip start.

What is left is that **nothing in Crate knows what a track sounds like.** On 30 random seeds only
`key` separates good matches from the tail (gap 0.16); the other 0.80 of the weight is weak or flat,
and a keyless seed separates on nothing at all. Every piece of metadata layered on top — Deezer
genre, record label, related artists, fan count — has now failed to predict Mahta's ear.

**So no change to matching should be designed until there is enough of her judgement to test
against.** Seven verdicts is enough to kill a theory; it is not enough to find a signal.

This session builds the thing that collects those judgements, and runs it.

---

## The job, in one line

**Build a hidden quiz page that plays a seed and its matches, records one verdict per track against
the person who gave it, and makes those verdicts analysable.** Then run it — Mahta first, two
testers after.

Matching itself changes **nothing** this session. Not a weight, not a bonus, not a filter.

---

## Which branch

The precedent already exists: **`/starttest` was built on `main`, lives at a hidden path, and
testers never see it** (`src/App.tsx:34-35`, commit `da3b8b2`). The taste quiz is the same shape — a
hidden page that adds a route and a table and touches no matching code.

But the testers need it **on their phones**, which means it has to reach the live site at
`crate-ai.duckdns.org`, which is served from `~/Crate` on `main`.

So:

1. **Build on a new branch** — something like `claude/taste-test`. Nothing lands on `main`
   unreviewed.
2. **Mahta sees it working first**, in `~/Crate-test` (which runs on its own port) or wherever she
   can reach it.
3. **Then merge to `main` and deploy**, so she and the two testers can use it on their phones.

**Do not build on `claude/eloquent-cray-qv33za`.** That branch holds experiments Mahta's ears already
rejected (the scene switches, the recipes); merging it would drag them along. **Do not build on
`claude/relaxed-wozniak-bzr6x5`** — that only holds the handoff docs from 2026-10-19.

The only things on `eloquent-cray` worth merging *eventually* are the two read-only diagnostics,
`npm run recipecheck` and `npm run scenecheck`. They change nothing and are useful. Not urgent, and
not this session's job.

---

## What the page must do

### The flow
1. Type a seed — **any track**, same search the app already uses. Not a fixed list.
2. It plays the **seed's clip** so the ear has a reference.
3. Then, one at a time, it plays a **match**.
4. One tap: **right / wrong / unsure**. Next track.
5. Ten per seed. At the end: a summary, and the names revealed.

### Three design rules that decide whether the data is worth anything

- **Blind. Hide the score and the rank until after the verdict.** This is the most important rule on
  the page. If a number is on screen she is partly judging the number. `/starttest` already does
  this correctly — copy its reveal-at-the-end pattern.
- **Hide the artist and label too, until the verdict is in.** Knowing a track is on a label she
  respects changes the answer. Reveal everything afterwards, so she can still learn from it.
- **Record how long they actually listened.** A verdict given after two seconds is not a verdict.
  Without this there is no way to throw out the noise later.

### What to save, per verdict

One row each, so every stored field can later be tested against the answer:

| field | why it is needed |
|---|---|
| device id | keeps Mahta's answers separate from each tester's — **do not merge them** |
| seed track id | which search this was |
| match track id | which track was judged |
| verdict | right / wrong / unsure |
| rank and score at the time | so "does the score predict her ear" becomes answerable |
| seconds actually played | to discard verdicts given without listening |
| the preset and filters in force | otherwise a verdict cannot be reproduced |
| timestamp | so a later pool change can be accounted for |

Everything else (loudness, energy, key distance, tempo distance, label, fan count, duration, source)
can be looked up from the track id later — **do not copy it into the verdict row**, it would go
stale as the pool changes.

### What NOT to build
- No change to `findMatches`, no new weight, no new bonus, no new filter.
- No scoring of the verdicts into anything. Collect first. Analyse in a separate read-only tool.
- Do not reuse the `dislike` / `usage_events` path — those are a different thing (a tester flagging
  a bad match in normal use) and mixing them would make both unreadable.

---

## How to run it

### Mahta first
**Four seeds, ten tracks each — about forty verdicts.** Pick the seeds *with her*, not for her. They
should be tracks she knows cold and across more than one tempo, so the answer is about her taste and
not about one dark 138 BPM record.

Seeds known to be in the library: `Ignez - Euphoria`, `Alignment - Attack`. **`Fred again.. - I Luv U`
is searchable in the app but was not found in the library by `recipecheck`** — check what Crate
actually stores as the seed before relying on it.

### Then two testers
- **Send the same words to each.** Something like: *"Open this link, search a track you know, listen
  to each match and say whether it belongs next to it. There are no right answers — I want your ear."*
- **Do not tell them what is being looked for.** Not the psytrance, not the labels, nothing about the
  score. If they know the hypothesis they will answer it.
- **They answer on their own device, independently, not sitting next to her.**
- Their device id separates them automatically — nothing extra to set up.

### Reading the two against each other

This matters, so decide it before the data arrives:

- **Mahta's verdicts are the reference.** Crate is her crate. If a tester disagrees with her, that is
  not a tie to be averaged.
- **The testers answer a different question:** does her taste generalise, or is Crate being built for
  one person? Both answers are useful and neither changes what gets built first.
- **Report the agreement rate per track** (how often each tester matched her), not a merged average.
  Merging three people's taste produces a matching engine for nobody.
- With two testers and forty tracks the numbers will be small. **Say so in the same sentence as the
  number**, every time.

---

## What the data is for

Once there are roughly forty of Mahta's verdicts, a **read-only** tool can check every stored field
against them and report which ones track her ear: loudness, energy, key distance, tempo distance,
label, fan count, duration, source, the rank itself.

**Set the bar before looking**, the way `scenecheck` does: a field only counts as a signal if it
separates her "right" from her "wrong" by more than it separates two random halves of the data.
Include a control whose answer is already known — the track's database id must come out flat.

There is **one observation waiting to be tested** and it must not be treated as a finding until it
is: in the seven verdicts collected on 2026-10-19 she preferred tracks *quieter* than the seed
(−12.6 and −15.6 dB against a seed of −10.3) and rejected louder ones (−6.1, −7.9, −8.9). Seven
tracks. It may be nothing.

Only after that does it make sense to choose between the two ways of giving Crate ears (better
metadata such as Discogs styles, or audio fingerprints) — see `SESSION-2026-10-19.md` §10.

---

## Rules for this session

- **Read `CLAUDE.md`, `learner.md`, `handoff/README.md`, `handoff/STATE.md`,
  `handoff/AUDIT-RESULTS.md` and `SESSION-2026-10-19.md` in full before saying anything about code.**
- Read every file in a path end to end before explaining or changing it — and remember §9.4: that
  includes what a file's *imports* do when they load.
- **Never quote a figure from a local `data/crate.sqlite`.** Get it from the live server.
- **Never run anything that writes**: `npm run labels`, `grow`, `previews`, `related`, `tags`, `add`,
  `schedule`. `~/Crate-test` shares the live database.
- When running a tool from `~/Crate-test`, pass `CRATE_DB_PATH=/root/Crate/data/crate.sqlite` or it
  will silently create and read an empty database.
- **Never print the contents of any `.env`**, key or token.
- One command per message. Say how to check it worked and how to undo anything that writes.
- Set the pass mark before listening, and never move it afterwards.
- After one wrong explanation, the next move is a measurement or a full read — **never a second
  theory**.
