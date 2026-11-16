# Working on Crate

Start a new session by reading [`handoff/`](handoff/README.md) - the current state of the app, the
decisions behind it and what is next. Then [`learner.md`](learner.md), which is how Mahta wants to be
talked to. Both apply to every reply, alongside the rules below.

## Read before you speak about code

**This is the first rule because breaking it cost the most.** On 2026-10-12 four import failures were
explained three different ways inside one hour - ReccoBeats' catalogue was missing the artists, then
the per-artist brake was eating the seed's own tracks, then Crate was matching through too narrow a
window. Each was stated with confidence. All three were wrong.

**No document was missing.** `engine/match.ts` had been read in full that morning and everything said
about matching held up all day. `engine/discover.ts` had only been **grepped** - three theories were
built on a fragment of one function, read without the lines around it.

1. **grep locates code. It does not explain it.** Before explaining, diagnosing or changing any path,
   read every file in that path end to end: the function, what calls it, and what it calls. If that
   has not been done, say **"I have not read X"** instead of reasoning from a fragment.

2. **Never let confidence be flat across read and unread code.** Say which parts were read in full
   and which were skimmed, in the same answer. The real failure on 2026-10-12 was not the gap in
   reading - it was that a line-by-line reading and a grep were delivered in the same certain tone,
   so Mahta had no way to tell them apart.

3. **Being wrong once ends the guessing.** After one wrong explanation the next move is a
   measurement or a full read, **never a second theory**. Three theories were offered in a row while
   the answer was being computed and thrown away on every single run: the growth report already
   carried `tracksSeen`, `alreadyStored`, `deferred` and `withoutData`, and nothing printed them. One
   print statement ended an hour of guessing.

4. **"I think this is broken" is an instruction, not a prompt to re-explain.** That sentence from
   Mahta is what finally produced a full read of the function. When she says something looks wrong,
   stop explaining and go and read.

5. **A tool you built to check something must contain a case whose answer you already know.** An
   external reproduction that evening returned "0" for all 21 artists and was almost reported as a
   finding. It was caught only because one of the 21 had demonstrably imported 46 tracks an hour
   earlier - the script's calls were silently failing. **Without that control it would have been
   presented as data.**

### What to read every session, in full, before anything else

`CLAUDE.md` · `learner.md` · `handoff/README.md` · `handoff/STATE.md` ·
`handoff/AUDIT-RESULTS.md` - then, end to end, the files the task actually touches.

**Reading the whole codebase every session is not the rule, and saying so is not laziness:** it costs
a great deal and **would not have prevented a single one of the 2026-10-12 errors.** All three came
from speaking about a file that was already open and unread. The expensive habit is cheap to promise
and does not work; reading the whole path before speaking about it is what works.

**Work on `main`.** It holds the whole app. The branch `claude/amazing-cerf-hwd13y` is a mirror of
the same commit, kept as a record; do not develop on it.

## Ask before any check that costs a lot of tokens (Mahta, 2026-11-15)

Browser checks (anything with screenshots or a headless browser), running the whole set of test scripts, and any command that prints a
lot are **not run until Mahta says yes.** Say it in this form, in plain words, then wait:

> "I need to run **<what>** to check **<what it protects>**. Importance: **high / medium / low** (<one line why>). Cost: roughly **<N>%**
> of one edit round (a guess - I cannot see your balance). Run it?"

Run freely without asking: the typecheck (`npx tsc --noEmit`), a build, reading code, and one-line commands. When a check is not worth its cost,
say so and recommend skipping it. Offer the cheapest check that still covers the change (one phone width, one page, one script), not the full set.
Reading code is the biggest cost of a round and cannot be skipped (see "Read before you speak about code"); the checks are the part she controls.

**A preview of every screen change is NOT one of those checks - attach it every time, without being asked** (Mahta, 2026-11-16, after having to
remind twice). Whenever a change alters how something looks or where it sits, finish the change, take a screenshot at one phone width, look
at it yourself, and send it in the same reply: what it looks like now, next to what it looked like before when there is a "before". Ask first
only for the big things (the whole test set, several widths, long browser runs).

## Never quote a number from the local database copy

`data/crate.sqlite` in a dev checkout is a **stale copy**, usually days old and orders of
magnitude smaller than the live one. On 2026-10-02 it held 1,028 tracks from 25 artists while the
live server held 31,604 tracks from 1,123 artists. Three separate recommendations were built on
those stale numbers and all three were wrong - including a whole nightly job designed to fix a
narrow-pool problem the live server did not have.

**Before stating any figure about the library - track count, artist count, tempo spread, how much
is playable, how much has a genre or label - get it from the live server.** Either:

- ask the owner to run `node scripts/shape.cjs` on the server and paste the output, or
- read it from the admin dashboard's pool view (`/api/admin/pool`).

If neither is available, say "I don't have live numbers" and stop. Do not substitute the local
copy, and do not reason from a figure quoted earlier in the conversation without re-checking it -
a number repeated from memory is how a stale figure survives for hours.

Label any number that is not live, in the same sentence, every time: "on my local copy (stale)".

## Check before recommending, not after

Every wrong call in that session came from the same shape: a hypothesis stated as a finding, then
built on. The library was "one scene deep" (it was not), the preview backlog was "20,000 tracks
waiting to be unlocked" (the backlog was zero - they had all been asked about already, and Deezer
has no clip for them).

So: run the query first, then make the claim. One query is cheaper than a day of work pointed at
the wrong problem.

### Say how many, how they were chosen, and how confident - in the same breath

Running the query is not enough. On 2026-10-12 six tracks were checked against Beatport and three
disagreed, and that was reported to Mahta as if it were the library's error rate. **Those six came
off the top of a page she had already said looked wrong** - which is exactly where a track with a
bad BPM ends up. A random sample of 101 the same afternoon found **one** genuine disagreement among
the 23 Deezer could answer for. The first number was not a rate. It was the answer to "what does a
page she distrusts contain", asked in a way that could only come back high.

So with every figure about the library: **how many were looked at, how they were picked, and a
confidence number.** If the sample was chosen from somewhere a problem was expected, write "this is
not a rate" in that same sentence. Also say what the sample cannot speak for - Deezer knows the
tempo of commercial releases more often than underground ones, so those 23 tracks are the quarter of
the pool least like the music Crate is for.

The rule above catches "didn't check". This one catches "checked something that could only give one
answer".

## Facts worth not re-deriving

- **~40% of what library growth adds is usable.** Growth stores tracks without a preview clip, and
  matching skips any track that has none. Measured: one artist added 154 tracks, ~68 ended up
  playable. Judge growth by playable tracks added, never by rows added.
- **A track with no preview clip is invisible to matching.** `preview_url IS NULL` means it can
  never be returned as a match, whatever its features say.
- **`preview_checked_at` means Deezer was already asked** and had no clip, or had a different
  recording. Those tracks are not a backlog; re-asking yields nothing. The real backlog is
  `preview_url IS NULL AND isrc IS NOT NULL AND preview_checked_at IS NULL`.
- **Deezer's quota is shared with live searches** and its cooldown is 15 minutes, not daily. Any
  background job must stop on `deezer.isQuotaExhausted()` so a tester mid-search still gets
  answered.
- **`data/` is gitignored** - it holds the live database. Nothing in it deploys, and a file put
  there is server-local.
- **SQLite runs in WAL mode**, so a background job and the running server can share the file.

## Tuning constants are set from the live pool

The score range (`SCORE_FLOOR` / `SCORE_CEIL` in `engine/match.ts`) was first set from the dev
copy, which scores lower than the live pool: on the live server seven matches read 10.0 and the
whole first page piled against the ceiling. Run `npm run calibrate` on the server and set such
constants from its output, never from anything measured locally. The same goes for any threshold
or weight that depends on how the pool is distributed.

## Everything runs on the server

The owner works on the VPS over ssh, always - `root@srv8359654402:~/Crate`. Their laptop has a
checkout, but it is behind and has no database, no pm2 and no cron, so a command written for it
fails in confusing ways. Write every command for the server, and when output shows a different
prompt (`macbaby@Macie`), say so before debugging anything else.

The server pulls over https with a read-only token already in its git remote, so `git pull origin
<branch>` needs no credentials there.

## The owner is not an engineer

Answers go in plain language, no jargon, and commands are copy-paste ready. Brief before changing
matching logic. State the real state of things - an honest "this is weak" is worth more than a
hedge.
