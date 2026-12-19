# handoff/ — read this first in a new session

Written 2026-10-11, updated 2026-10-12. **Work on `main`.**

Crate is **live with 25 real testers**. Anything guessed at here becomes a real problem for real
people, so every file says where its facts came from and marks what is uncertain.

## Read in this order

**Starting the scoring and ranking session? Read [NEXT-SESSION-SCORING.md](NEXT-SESSION-SCORING.md) first** (2026-10-22): reading list,
what is done, what is unknown, the research helpers to build, and the phased plan.

**Built, OFF, not live (2026-12-19): the portfolio link `/try`** (`CRATE_GUEST_LINK=1`) - anyone gets in as their own "Guest" with no code, name or pass.
Guests: no invites, no pass screen, no sign-out button, searches never grow the library or run backfills, kept out of every tester number on /admin
(a separate "Portfolio guests" line) and out of the votes. Marked by `devices.invite_code = '~guest'`; everything is in `engine/guest.ts`. At most 30 new
guests an hour across everyone (one cap, not per address, because behind a proxy everyone can share one). Not yet counted apart in `npm run shape` / `npm run engagement`.

**Built, OFF, not live (2026-12-03): playlists inside Saved** (`CRATE_PLAYLISTS`) - see [DELIVERY-2026-12-03-PLAYLISTS.md](DELIVERY-2026-12-03-PLAYLISTS.md). Branch `claude/switches-clean`.
**Built, OFF, not live (2026-12-03): comfort mode, bigger text and tap targets, Round 1** (`CRATE_COMFORT`) - see [DELIVERY-2026-12-03-COMFORT.md](DELIVERY-2026-12-03-COMFORT.md). Branch `claude/switches-clean`.

**NEWEST (2026-11-12): read [DELIVERY-2026-11-12.md](DELIVERY-2026-11-12.md) first** - what is live, everything shipped that day (label and artist pages,
size titles, filter chips, label facts from MusicBrainz), the jobs run and how to undo them, what is NOT finished or tested, the questions for Mahta, and a
read-only check to paste on the server. It does not know whether fingerprint batches after 2026-10-28 were made or loaded
(answered live on 2026-11-12: **78,896 fingerprints, 95.3% of playable tracks** - see the audit note below).

**ALSO NEWEST (2026-11-12): read [DELIVERY-AUDIT-2026-11-12.md](DELIVERY-AUDIT-2026-11-12.md) second** - the security and reliability audit (what was fixed, what is still open and how
sure each finding is), the matching findings that need Mahta's yes, the market research, the decisions Mahta made (**match scores are hidden on purpose**), live facts
pasted that day, the working agreements (branches only, preview before every pull) and the mistakes made.

**Previous (2026-10-21/22): sound ordering is LIVE on `main` (`ae9b93c`).** Read section 10 of
[SESSION-2026-10-20-POOL-TEST-AND-EARS.md](SESSION-2026-10-20-POOL-TEST-AND-EARS.md) first: what is live, what is NOT verified, the
evidence and the bar that was not met, and the open items (scoring and ranking is next). STATE.md below predates it.

**Newest (2026-10-19/20): read [SESSION-2026-10-19-TASTE-TEST.md](SESSION-2026-10-19-TASTE-TEST.md) first** - the taste quiz,
its results, the small-artist boost test (failed 2026-10-20, matching left unchanged), and what is still untried (section 10).

**Latest (2026-10-19 to 10-21), read these before anything else about matching:**
[SESSION-2026-10-19-TASTE-TEST.md](SESSION-2026-10-19-TASTE-TEST.md), then
[SESSION-2026-10-20-POOL-TEST-AND-EARS.md](SESSION-2026-10-20-POOL-TEST-AND-EARS.md) (branch `claude/stoic-fermi-kel1b4`:
the pool test failed its bar, who fills page one, and audio "ears" that can see Mahta's taste).

**Starting a matching session? Read [NEXT-SESSION.md](NEXT-SESSION.md) first** (2026-10-15) - the
brief, what to read, what to measure, what Mahta wants back.

0. **[AUDIT.md](AUDIT.md)** — **start here if Mahta has asked for an audit.** What to attack, in
   what order, what evidence already exists, what not to relitigate, and the rules: measure before
   claiming, never change matching silently.
0b. **[AUDIT-RESULTS.md](AUDIT-RESULTS.md)** — **what that audit actually measured, 2026-10-12.**
   Read it before re-running anything: it answers six of AUDIT.md's seven questions with live
   numbers, and records **two matching ideas that were built, tested and killed** (energy out of the
   score, MusicBrainz tags as a scene lift). Repeating those costs another day. It also holds the
   label inventory answer — three of the seven labels Mahta and Kave named have **zero** tracks — and
   the decision that ended the day: **stop changing matching, work on the pool.**
1. **[STATE.md](STATE.md)** — what's deployed, the live numbers, what works, what's broken, what's
   fragile, every command that exists, and the decisions from earlier sessions that are still in
   force.
2. **[GOALS.md](GOALS.md)** — what Crate is, who it's for, and what Mahta is optimising for. Read
   this before judging anything in the queue.
3. **[DECISIONS.md](DECISIONS.md)** — why things are the way they are, and the **dead ends not to
   retry**.
4. **[FEEDBACK.md](FEEDBACK.md)** — Mahta's direction and her corrections. Don't make her repeat
   them.
5. **[QUEUE.md](QUEUE.md)** — what's next. Part A is agreed and ready, Part B needs her decision,
   Part C are open questions.
6. **[IDEAS.md](IDEAS.md)** — talked about, **never built**. Not a plan.
7. **[CHANGELOG.md](CHANGELOG.md)** — the engineering record of this session, commit by commit.
8. **[MATCHING.md](MATCHING.md)** — **the engine itself**: every step of a search in order, every
   weight and constant with its arithmetic, the full change history with the feedback that drove
   each change, what is solid, what is weak, and why nothing currently learns. Read this before
   forming any opinion about matching.

Also read **[`../learner.md`](../learner.md)** — how Mahta wants to be talked to — and
**[`../CLAUDE.md`](../CLAUDE.md)** — the hard rules for this repo.

## Git, so there is no ambiguity

- **`main` is the home branch.** It holds the whole app — 191 commits as of 2026-10-12. Commit and
  push here.
- `claude/amazing-cerf-hwd13y` points at the same commit and is kept only as a record of how the
  work arrived. **Don't develop on it.** It may be deleted later with no loss.
- Until 2026-10-12 this was reversed — `main` was an empty scaffold. If `main` looks almost empty in
  your checkout, you have a stale clone: `git fetch origin main && git reset --hard origin/main`.
- The server deploys from whichever branch its checkout is on. Check with `git branch --show-current`
  in `~/Crate` before assuming.

## The server, in one block

```
ssh root@srv8359654402
cd ~/Crate                       # the app
pm2 restart crate                # the process is called "crate"
```
Live at **http://crate-ai.duckdns.org**. Growth runs on cron at **2:17am and 4:17am**, logging to
`~/grow.log`. Two environment switches are set: `CRATE_GENRE_GUARD=1` and
`CRATE_GROW_MAX_SEEDS=15`. All verified on the server 2026-10-11.

## The four rules that cause the most damage when broken

1. **Never quote a library number from the local `data/crate.sqlite`.** It is stale. Get it from the
   live server with `npm run shape`, or label it "on my local copy (stale)" in the same sentence.
2. **Run the query first, then make the claim.** Every wrong call in this project came from a
   hypothesis stated as a finding.
3. **Write every command for the server** (`root@srv8359654402:~/Crate`). Her laptop has no database,
   no pm2 and no cron.
4. **No silent changes to matching.** Brief Mahta first; ship behind a visible control that defaults
   to current behaviour.

## The three-line summary of where things stand

- The pool is **51,979 tracks, 47,136 playable, 1,909 artists** and growing ~1,600/day. The preview
  backlog is zero. Matching works and Mahta says it's fine.
- The real open problem: **12% of the playable pool is by artists over 50k followers**, mostly
  arriving unasked through Deezer's related-artist graph. The genre guard can't touch it because
  those records are genuinely club music, just famous.
- The next thing to build is the **leak-stop backtest** (QUEUE item 1) — a read-only script that
  shows what a new growth rule *would* have done, before anything changes.
