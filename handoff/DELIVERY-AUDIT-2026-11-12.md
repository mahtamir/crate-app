# Delivery note - the audit, the fixes and the market research (2026-11-12)

Written by Claude at the end of the audit session, branch `claude/tender-mccarthy-npwt5t` on `mahtamir/crate-app` (never `main`). Companion to
[DELIVERY-2026-11-12.md](DELIVERY-2026-11-12.md) (the label / filter / pages session). Plain words, for Mahta, who is not an engineer.

**How every item is tagged - read this first.**
- **(live)** = Mahta pasted it from the live server, dated as shown. **(ran)** = I executed it on a throwaway copy on my side, with a known-answer control; nothing was run against the live site.
- **(read)** = I read the whole file or path myself. **(helper)** = a helper found it on synthetic data; I did NOT re-verify it. Treat a (helper) item as "check before building".
- **(not seen)** = nothing pasted shows it. No library number here comes from the stale local `data/crate.sqlite`.

---

## 1. What this session shipped (all on `main`; live since at least `ecdf69c`, live 2026-11-12)

- **PR #1 (`66a731a`):** search text is cut to 200 characters (`engine/query.ts`); the "first N words are the artist" guess stops at 8 words (`engine/analyze.ts`). Before, a query of N words cost N-1 sequential ReccoBeats lookups, and a ~120 KB query ran a test copy out of memory (helper, measured). For 1-9 word queries the new code equals the old on 3,600 random cases (ran).
- **The door check, `CRATE_REQUIRE_DEVICE` (`server.ts`), OFF by default.** Only exactly `1` switches it on (`0` or `true` do not). On: search, feedback and track-event refuse a device id the server did not issue (403). Off or on, each such call writes one `[GATE] ...` line to the pm2 log. **It is NOT on live: the name is absent from `.env` (live 2026-11-12).** Plan: read the lines for a few days, `pm2 logs crate --lines 500 --nostream | grep GATE`; if no real tester shows up, add `CRATE_REQUIRE_DEVICE=1` and restart. Undo: delete the line, restart. **No `[GATE]` lines have been read yet (not seen).**
- **Feedback limit:** 10 messages per 10 minutes per device (`engine/limit.ts`, in memory).
- **PR #6:** two ideas added to `IDEAS.md` (section 4 below).
- Tests (ran): throwaway database, no network; gate off = every route as before, gate on = a known device passes and an unknown one gets 403; the production bundle (`dist/server.cjs`) smoke-tested. `tsc --noEmit` clean.
- **Deliberately NOT done:** IP-based limits (Mahta said no; also not needed for the reason in 2C), `busy_timeout` (the database driver is synchronous, so a wait would freeze the whole server instead of failing quietly - a trade-off, not a free fix), a longer pass (see 2C).

## 2. Findings still open

**A. The program files are public (ran on a local copy; CONFIRMED LIVE 2026-12-11: `/server.cjs.map` answered 200 on the server; FIX PREPARED 2026-12-11, live only after pull + build + restart).** `/server.cjs` and `/server.cjs.map` answer 200. The map carries the original TypeScript (`sourcesContent`). The real `.env` one level above the public folder was NOT reachable in 8 URL variants, with a control file proving the test can see a leak; the bundle holds no secret. Fix is tiny (answer 404 for `.cjs` and `.map` in the static handler in `server.ts`); **needs Mahta's go**. To confirm live: `curl -s -o /dev/null -w "%{http_code}\n" http://localhost/server.cjs.map` on the server (not run yet).

  **Status 2026-12-11:** Mahta's live check printed 200. Fix: a small block in `server.ts` (just before `express.static`) answers 404 for any path that ends in `.cjs` or `.map` after decoding it (so `/server.cjs.m%61p` is caught too). Tested (ran) before and after on a mirrored layout: before, the program file and map answered 200; after, all 7 variants answered 404 while the home page, an app file, `sw.js`, `manifest.json`, a planted public file and `/api/ui-config` stayed 200 and the `.env` probes still never leaked. **To confirm after deploy:** `curl -s -o /dev/null -w "%{http_code}\n" http://localhost/server.cjs.map` on the server must print `404`.

**B. Scanners are probing the live server (live error log, 2026-11-12):** `/cgi-bin/%%32%65.../bin/sh` and `/..%c0%af..%c0%af.env`. Both get a 400 and the server stays up (ran). Normal for any public address; not evidence anyone targets Crate.

**C. Credentials (read: `engine/access.ts`, `server.ts`).**
- A tester is identified by a **4-digit pass alone**. About 25 of 10,000 are taken, so any guess has ~0.25% chance of landing on someone. Rate limits cannot make that safe. Options: a longer pass, or name plus pass. **Mahta's call; low stakes (saved tracks and a first name).**
- Personal invite codes are NAME plus 2 digits from `23456789` (64 guesses); `check-code` and `redeem` have no limit. The admin login has no limit and compares non-constant-time.
- **Correction to a helper's claim:** it said the pass limiter lumps everyone into one bucket behind a proxy. **Wrong:** node listens on port 80 directly with no nginx/caddy/apache (live `ss` output, 2026-11-11), so `req.ip` is the real address.
- `/api/access/my-pass` returns a device's pass to anyone who holds the device id; weaker than first reported, because the device id (a random UUID) is already the credential everywhere. Left alone.

**D. The site is plain http** (nothing listens on 443, live 2026-11-11): passes and device ids travel unencrypted. Decision for later.

**E. Reliability (helper unless noted; each is a "check before building").**
- The Deezer quota flag lives in memory per process, so the nightly job and the server cannot see each other's exhaustion; growth (`growFromArtist`) never checks it, and each refused call restarts the 15-minute cooldown.
- **A ReccoBeats outage stores every track searched during it with tempo only (no key) and nothing ever re-asks** (`engine/analyze.ts`, the cached-seed path). A candidate cause of "matches were worse some nights" - a HYPOTHESIS. One read-only query would test it: count rows with `source = 'deezer-bpm'` grouped by `date(analyzed_at)`.
- Every search blocks the single Node thread about 0.5 s (measured on a synthetic 56k-row database, not live), growing with the library. No health endpoint, no uptime monitor, errors logged like normal lines. `data/grow.lock` is not atomic. The MusicBrainz tag call (`scripts/tags.ts`) has no timeout.
- **Backups:** Mahta says the provider's nightly backup is on (not seen). The last copy I could find evidence of is a hand copy of 2026-10-20.
- `npm audit`: 5 advisories (1 moderate, 4 high); `body-parser` is the reachable one (helper). `npm audit fix` is pending; the label session also saw "5 vulnerabilities". Two lockfiles (`bun.lock`, `package-lock.json`) drift.
- The server prints "System restart required" (live 2026-11-12). Reboot when the time is right; first check pm2 starts at boot: `systemctl is-enabled pm2-root` (not seen).

**F. Matching findings (helper, synthetic data). NONE built. Each needs Mahta's yes and a preview behind a visible switch.**
1. The list is sorted on the rounded, clamped /10 score with BPM distance as tie-break, so at least 299 of the 400 ranked matches tie and are ordered by tempo distance, not similarity. This makes `npm run calibrate` NOT order-neutral, which `AUDIT-RESULTS.md` says it is.
2. "BPM low to high" replaces the page with the slowest tracks (on a 128 BPM seed, the 64 BPM half-time ones) instead of sorting it.
3. Artist credits split on commas only: "Zisko & Chlär" vs "Zisko, Chlär" lets the searched track come back, and one producer take 12 of 16 slots.
4. Genre guard words: "Dark Wave|Pop" and "Synth Pop" (with a space) are blocked while "Darkwave" is kept; "Metalcore" and "Baile Funk" slip through; spelled-out "drum and bass" is blocked.
5. A seed with only tempo measured shows 10/10 in green and nothing says the result is thin (the `reach` division).
6. Growth, preview and label writes happen after the page is ranked, so a repeat search reshuffles with no new music. A mechanism for "different last night" (the helper reproduced it; I read the order in `server.ts`).
7. The double-time tempo band is half as wide as the others (the label session measured the same: 3.2% vs 6.5%).
8. The label bonus is worth 2.35 points of 10; the comment in `engine/match.ts` says "~0.8". Related-artist plus label can stack to 3.5.
9. The taste-test shared seed list is not fixed (it follows four testers' latest searches), which breaks its own "same list for everybody" rule.

## 3. Market research, 2026-11-12 (web, 17 searches; the page is on claude.ai, private, and may not open without Mahta's account)

- **Gap:** "tracks that mix with this one" already exists in tools that work on music you OWN (Mixed In Key, Lexicon, Rekordbox, DJ.Studio, MixPrism beta). Crate finds music you do not have yet, underground-first. **Mahta corrected me: Crate's strength is scene, vibe and mood sameness, not mixability. Tempo and key are the entry ticket.** Her tests agree (the sound-ordered page won 7 of 8 for her).
- **Others:** Beatport (Track ID, May 2026), sonicite (free), MixPrism, Tracknack (~$6 a month, one directory), AUDIOPOOL (Aug 2026), Kado (shut down). Bandcamp is shaky (layoffs 2023 and 2026).
- **DJs pay:** $7-70 a month for pools and library tools (review sites; they disagree).
- **Three walls before charging:** (1) Deezer's developer FAQ says commercial use needs a separate agreement; the MusicBrainz tags and the sound models are non-commercial too, and so are the label "style" tags (they come from MusicBrainz tags). (2) Stripe and PayPal do not serve Iran (blogs, secondhand). (3) No trustworthy count of diggers.
- **AI: not yet.** The sound fingerprints are the clever part. The big AI companies do not list Iran as supported (secondhand). A word-to-filter search needs no AI.
- **Target:** DJs and diggers first (they pay, they are the 28 testers, the two ideas are DJ-only); listeners later as a free front door, tested cheaply with ~10 non-DJ friends.
- **Not found (not proof of absence):** an Iranian rival. The search tool is US-only and cannot see Telegram or Instagram.

## 4. Ideas

- In `IDEAS.md`: **Order my set** and **Hear the blend**. `src/lib/audioEngine.ts` already has `playTransitionPreview` and `playSoloDeck` (two decks, pitch %, nudge ms, EQ kills, crossfade); **no screen calls them and they were never run**; the comment says equal-power but the code ramps linearly.
- **Not yet in `IDEAS.md`: a "Get it" row** - store search links (Beatport, Bandcamp, Traxsource) beside Spotify, and a "copy my saved list" button. Legal and small. Juno has an official affiliate page; no commission rate was confirmed for any store, and payout to Iran is unknown.
- **Pending with Mahta:** ask 3 DJs "you save a track you like, then what do you do next, in order, and which step is the worst?" **Answers not received.**

## 5. Decisions Mahta made this session

No IP limits. No Iran-only IP block (my advice: no). **Match scores hidden on purpose (2026-11-12): this supersedes "match score is shown as /10" in `STATE.md`.** Stay with DJs and diggers for now. No redesign of the entry flow and no profiles. PR #5 style changes are live. Reboot the server later. Sessions push to branches only; Mahta merges.

## 6. Live facts pasted 2026-11-12 (live)

- `~/Crate` was at `ecdf69c` on a detached head; after `git checkout main` its LOCAL `main` was **13 commits behind `origin/main`**. **Run `git pull --ff-only origin main` before any `npm run build`**, or the build ships old code. The running app is unaffected (it runs the already-built `dist/`).
- **91,405 tracks, 82,771 playable, 78,896 fingerprints, 3,875 playable without one** (every fingerprint belongs to a playable track: 82,771 - 3,875 = 78,896). The 21 Oct load was 51,289, so **27,607 more were loaded later** (inference from the top-up and November commit sizes; no loading log seen). 95.3% of playable tracks have one. `label_info`: 320 rows (found 201, ambiguous 62, none 50, error 7).
- `.env` names: `ADMIN_PASSWORD`, `CRATE_ARTIST_PAGES`, `CRATE_GENRE_GUARD`, `CRATE_GROW_MAX_SEEDS` (**listed twice: check both values**, `grep CRATE_GROW_MAX_SEEDS ~/Crate/.env`), `CRATE_HIDE_SCORES`, `CRATE_LABEL_PAGES`, `CRATE_SOUND_RERANK`, `PORT`.
- pm2: `crate` (id 0) and `crate-test` (id 3, runs from `~/Crate-cal`, shares the live database). The server's `origin` is `git@github.com:mahtamir/crate-app.git` (SSH); `CLAUDE.md` says "https with a token" - out of date.
- **Old branch `claude/focused-euler-2z55fy`: 13 commits NOT in `main`** - `soundmissing`, `soundcalibrate`, fingerprint data folders under `handoff/fingerprints/` (~15 MB), two default-off switches (`CRATE_SOUND_FLOOR/CEIL`, `CRATE_HIDE_LABELS`) and `--max-fans` for growth. It would clash with `main` in `package.json` and `NEXT-SESSION-SCORING.md` only. The fingerprint data it holds appears already loaded (above). Keep the branch; bring over only the tools if wanted; the data does not belong on `main`.

## 7. Working agreements (they worked this session)

- Never push to `main`; branch, pull request, Mahta merges. **Before every pull: `cd ~/Crate && git fetch origin main && git log --oneline HEAD..origin/main`** (read-only; shows what a pull would bring). A surprise this session came from a pull that carried another session's PR.
- A restart drops taste-quiz rounds in progress; do it when nobody is mid-quiz.
- Anything that changes what testers see ships behind a visible switch that defaults to today's behaviour. Env switches: only exactly `1` counts for `CRATE_REQUIRE_DEVICE` and `CRATE_SOUND_RERANK`; for the `NO_*` and guard switches ANY value counts, even `0`.
- Every claim says how it is known. A test that reports "nothing found" must contain a case that proves it can find something (this caught a dead test server twice).

## 8. Mistakes made in this session (so they are not repeated)

I told Mahta the live server was on `b28f866` from an old paste, and that an update held only my fixes; it was at `63e3e2b` and carried another session's work. I said the fingerprint top-up was "not built" from stale notes; 78,896 are loaded. I called "will these two mix" Crate's strength; it is the entry ticket. My first static-file test never started its server and printed meaningless results; a guard now refuses to report unless the server answers. Two helpers' claims were wrong or weaker than stated (2C).

## 9. Read-only check for the next session (writes nothing; prints setting names only)

```
cd ~/Crate && git fetch origin main && git log --oneline -1 && git log --oneline HEAD..origin/main | head -5 && git branch --show-current && pm2 list && grep -oE '^[A-Z_]+' .env | sort | tr '\n' ' ' && echo && curl -s http://crate-ai.duckdns.org/api/ui-config; echo
```
