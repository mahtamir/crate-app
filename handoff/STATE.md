# STATE — where Crate actually stands

Written 2026-10-11. Every number here is from the live server unless it says otherwise.

---

## 1. What is deployed right now

- **Branch: `main`.** As of 2026-10-12 `main` holds the whole app — 191 commits. Work on `main`.
  The branch `claude/amazing-cerf-hwd13y` points at the same commit and is kept only as a mirror of
  how the work arrived; **do not develop on it.** (Before 2026-10-12 it was the other way round:
  `main` was an empty scaffold and everything lived on that branch. If you see a repo where `main`
  has one commit called "initialize CrateAI application scaffold", you are looking at a stale clone.)
- **The last commit that changed how the app behaves is `6910ae7`** (carry Deezer's track id from
  the picker). Everything after it — `0d2d95a` onwards — is scripts and documentation only, so the
  running app is already up to date even if `git log` shows newer commits. Check the current tip with
  `git log --oneline -1`; don't trust a hash written in this file to still be the newest.
- **Deployed on the server:** everything through `0d2d95a`. Mahta deployed after that commit and
  `npm run origin` ran, which only works from deployed code. **A deploy is not needed to pick up the
  commits after it** — but running one is harmless.
- **Where it runs:** the VPS, `root@srv8359654402:~/Crate`. The server pulls over https with a
  read-only token already in the git remote, so `git pull origin main` needs no password there.
- **Live URL:** **http://crate-ai.duckdns.org** — this is what the 25 testers use. Confirmed by
  Mahta 2026-10-11. (The `README.md` header `sdk: docker` / `app_port: 7860` is dead leftover from
  an old Hugging Face Space and does **not** describe this deployment.)
- **Process manager:** pm2, app name **`crate`** (id 0, fork mode, online). Verified with `pm2 list`
  on 2026-10-11.
- **Scheduled job:** one cron entry, verified with `crontab -l` on 2026-10-11:
  `17 2,4 * * * /bin/bash -lc 'cd /root/Crate && npm run grow' >> $HOME/grow.log 2>&1`
  So growth runs at **2:17am and 4:17am**, and its output goes to **`~/grow.log`** — read that to
  see what the nightly job actually did. The trailing comment on the line says `# crate-previews`,
  which is misleading: the job is `npm run grow`, not the preview backfill.
- **Environment switches actually set on the server**, verified 2026-10-11: `CRATE_GENRE_GUARD=1`
  and `CRATE_GROW_MAX_SEEDS=15`. Everything else runs on its code default.
  (`APP_URL` is in `.env.example` but is not set on the server and is not read anywhere in the
  code — harmless.)

### Deploy steps (verified against the live server)

```
cd ~/Crate
git pull origin main
npm run build
pm2 restart crate
pm2 logs crate --lines 30
```

**How to check it worked:** `pm2 logs crate` should show the server booting with no red error lines,
then open http://crate-ai.duckdns.org and run a search. **How to undo it:**
`git log --oneline -5`, then `git checkout <the previous commit hash>`, `npm run build`,
`pm2 restart crate`. **To get updates again later, first run `git checkout main`, then the deploy
steps above.** In plain words: the undo opens an old version, like Figma's version history, and
`git checkout main` goes back to the current one. Nothing in the database is touched by a deploy,
so a rollback loses no user data.

---

## 2. The library, measured live on 2026-10-11 09:24

| | count | share |
|---|---|---|
| tracks stored | 51,979 | |
| **playable** (has a 30-second preview clip) | **47,136** | 90.7% |
| not playable | 4,843 | 9.3% |
| distinct artists | 1,909 | |

**Only playable tracks can ever be returned as a match.** A track with no preview clip is invisible
to matching no matter how good its numbers are.

**Why the rest cannot play:**
- never asked Deezer yet: **0** — the preview backlog is fully cleared
- asked, Deezer has no clip: 4,843 — dead, re-asking yields nothing
- no ISRC to ask with: 0

**Tempo spread (playable only):**

| BPM | count | share |
|---|---|---|
| under 100 | 5,226 | 11.1% |
| **100–115** | **4,054** | **8.6%** |
| 115–135 | 22,256 | 47.2% |
| 135–150 | 8,096 | 17.2% |
| over 150 | 7,504 | 15.9% |

**What is known about them:** genre 76.1%, label 78.0%, key 99.8%. Only 85 tracks in the whole
library have no key (0.2%) — those rank on weaker evidence.

**Artist fan counts (playable only), measured 2026-10-11:**

| | count |
|---|---|
| no fan number at all | **16** |
| under 5k (Underground) | 26,031 |
| 5k–50k (Emerging) | 15,574 |
| over 50k | 5,515 |

**Related-artist links:** 1,907 artists have playable tracks, 1,921 have been asked, 1,883 have
related artists stored.

### Growth over time (all live readings)

| date | stored | playable |
|---|---|---|
| ~2026-10-05 | 45,385 | — |
| ~2026-10-09 | 48,708 | 44,385 |
| 2026-10-11 | 51,979 | 47,136 |

Growth is working. It adds roughly 1,600 tracks a day right now.

---

## 3. Working and confirmed

- **Search → matches** works. Mahta confirmed "the matching is fine" on 2026-10-09 and again
  implicitly on 10-11.
- **Previews play straight through.** Fixed in `1fa9325`. A clip with no real loud/quiet difference
  now gets one "Full clip" button instead of three invented sections. Rafan reported the original
  bug; he is credited in the changelog.
- **The genre guard is on and removing the right things.** Mahta checked `npm run blocked` output
  herself and confirmed the removals are correct (Pop / Brazilian / Folk / Jazz). All ten tracks it
  removed from the Ignez test page were verified correct by hand.
- **MusicBrainz artist tags** are being fetched and the guard reads them.
- **Preview backfill** has fully caught up — zero tracks left unasked.
- **Artist search / picker** works: type an artist name, get the whole catalogue, sortable.
- **Save and flag** replaced the two thumbs. 112 saved tracks live.
- **Back button** walks back through the search history.
- **Access system** works: invite codes, device registration, pass. 25 devices, 36 invite codes.
- **Admin dashboard** works: overview, feedback, broadcasts, pool view, votes.

---

## 4. Half-built, untested, or known broken

### Fixed in code but NOT re-tested by a human
- **The Substaat picker bug.** Searching the artist "Substaat" listed their songs, but clicking one
  returned nothing. **Cause:** Crate was taking the title text off the picker row and searching
  Deezer for it again — and Deezer cannot find some of its own album-page titles by text
  (`"Substaat - Catch Me (Demo Version)"` → `identify:deezer no-data` in the pm2 log).
  **Fix:** `6910ae7` now carries Deezer's own track id through from the picker, so there is no
  second text search. **This is deployed but Mahta has not confirmed it from the app.** First thing
  to do: search Substaat, click a song, confirm matches come back.

### Declared but never wired up
- **`onTogglePlay` in `FullScreenPlayer`** is declared and destructured in the component but never
  used. There is **no play/pause, next or back button inside the detail modal**. Mahta asked for
  these ("integrate them into detail modals, so no closing, they can go next") and it was never
  built. See QUEUE.md item 3.

### Risky / fragile — someone could break these without realising

1. **The genre guard is a word-list, not intelligence.** `engine/match.ts` has three regular
   expressions (`DANCE_GENRE`, `NOT_CLUB_GENRE`, `CLUB_VERSION`). Adding a careless word to
   `NOT_CLUB_GENRE` can silently delete a whole corner of the library from every search. Anything
   with **no** genre tag is always kept, on purpose. Always run `npm run guard` and `npm run blocked`
   on the server after touching those lists.

2. **The score stretch constants.** `SCORE_FLOOR = 0.65` and `SCORE_CEIL = 0.99` in
   `engine/match.ts` turn raw similarity into the /10 the user sees. **These were set from
   `npm run calibrate` on the live pool across 42 seeds** (commits `ee001d2` and `7b18069`) —
   verified by reading the code on 2026-10-12, correcting an earlier note here that said this was
   unverified. An earlier 0.45 / 0.95 set from the dev copy clipped badly: seven matches read 10.0.
   **Never set these from a local measurement.** What *is* worth re-checking: the calibration was
   done when the pool was roughly 31k tracks and it is now 52k, so re-run `npm run calibrate` and
   compare.

3. **`SAME_LABEL_BONUS = 0.08` was never deliberately chosen, and it is worth 2.35 points out of
   10** — nearly a quarter of the visible scale — on Deezer's unreliable free-text label strings.
   The comment beside it in the code claims "~0.8 of a point", which is wrong; a second comment
   twenty lines below says "2.4 points", which is right. Full arithmetic in `MATCHING.md` Part 2.
   This is the single biggest thumb on the scale in the engine and it needs sizing from the live
   pool. Label coverage is now 78%, which is high enough to do it.

4. **Growth fires on every single user search** (`server.ts:600`, `growLibraryAround(seed)`). One
   off-topic test search can import an entire genre through Deezer's related-artist graph. This is
   how the commercial content got in. See item 5 below.

5. **The local `data/crate.sqlite` in any dev checkout is stale** — usually days old and far
   smaller. On 2026-10-02 it held 1,028 tracks from 25 artists while the live server held 31,604.
   Three separate recommendations were built on those stale numbers and all three were wrong.
   Never quote a library figure from it. `data/` is gitignored; nothing in it deploys.

6. **SQLite is in WAL mode**, so a background job and the running server can safely share the file.
   Don't change that.

7. **`data/grow.lock`** stops two growth runs at once. It goes stale after 1 hour. If
   `npm run grow` says "Another run is already working", **check the PID before deleting the lock** —
   last time it was a genuine running job.

8. **Deezer's quota is shared between background jobs and live user searches.** Its cooldown is 15
   minutes, not daily. Every background job must stop on `deezer.isQuotaExhausted()` so a tester
   mid-search still gets answered. Don't remove those checks.

---

## 5. The real open problem

**The pool at club tempo is full of big commercial club records.** Measured with `npm run origin`
on 2026-10-10:

- **5,341 of 44,385 playable tracks (12%)** are by artists with over 50,000 Deezer followers.
  As of 2026-10-11 that is 5,515 — still growing.
- Of the big-artist tracks traced: **939 came in as a related artist** (nobody chose them),
  **401 came from a tester's search**, **41 from the seed list**.
- There is a whole **nu-metal wing** (Slipknot, Godsmack, Disturbed, Seether, Alter Bridge, Avenged
  Sevenfold, Drowning Pool, Stone Sour, Ice Nine Kills), plus Turkish pop and Brazilian pop.
  Slipknot / Radiohead / Stone Sour / Ice Nine Kills were searched by a tester. The rest arrived as
  related artists.
- The genre guard **correctly cannot touch** the real problem: Carl Cox, Layton Giordani, Eats
  Everything, Aphex Twin, Jeff Mills, Moderat, Caribou, Nicolas Jaar are all genuinely club music.
  They are just famous.

**Likely mechanism:** one off-topic test search pulls a seed artist in, Crate asks Deezer for 10
related artists, and imports 25 tracks from each of their catalogues. A single Slipknot search can
import the whole nu-metal scene. **This is a reasoned conclusion from the origin data, not a proven
one** — the next step to prove it is the backtest described in QUEUE.md item 1.

**Second open problem:** the **100–115 BPM shelf is stuck at 8.6%** and has not moved in nine days
while the pool grew by over 6,500 tracks. Growth is not filling it. Nothing has been built for this.

---

## 6. Users — be careful

- **25 devices**, 36 invite codes, 112 saved tracks. These are real DJs Mahta knows personally.
- **Named testers who have given feedback:** Rafan (found the preview/section timing bug), Himan
  (found the desktop Copy bug), Kave (power user — reported "last night's searches were not
  matching but previous nights were better", and asked for labels on the first page).
- **Mahta's standing rule: no silent changes to matching.** Anything that changes what testers see
  ships behind a visible control, defaulting to current behaviour. Testers drop when matching
  changes under them.
- **Feedback is already arriving about match quality changing between nights.** Two separate
  reports. The cause has not been established. Do not dismiss these as noise.

---

## 7. Command reference — every tool that exists

All of these run on the server, from `~/Crate`. Read-only unless marked.

### Reading the live state
| command | what it tells you |
|---|---|
| `npm run shape` | the whole library at a glance — stored, playable, tempo spread, coverage, users. **This is the main one.** |
| `npm run bands` | the tempo shelves in more detail |
| `npm run depth` | how deep the pool is around a seed |
| `npm run engagement` | what testers actually do — searches, plays, saves, copies |
| `npm run schedule` | when things ran |
| `npm run notmatch` | every track a tester flagged as "not a match", with the seed's and the flagged track's label and genre side by side |
| `npm run why` | why a seed's matches matched |
| `npm run scores` | the score distribution |
| `npm run explain` | a single seed, explained |
| `npm run labels` | what labels exist in the library |
| `npm run labellift` | what the scene bonus is doing, seed by seed |
| `npm run guard` | A/B lists: exactly what the genre guard adds and removes |
| `npm run blocked` | 30 random tracks the guard is removing, with their tags — for auditing by hand |
| `npm run origin` | where every big-artist track came from: a tester's search, a related artist, or the seed list |
| `npm run calibrate` | the numbers to set `SCORE_FLOOR` / `SCORE_CEIL` from |
| `npm run lint` | type-check the code (`tsc --noEmit`) |

The admin dashboard's pool view (`/api/admin/pool`) is a second way to read live library numbers
without ssh.

### Changing things (these write to the live database)
| command | what it does |
|---|---|
| `npm run grow` | grow the library from the seed list. Also runs nightly on cron. |
| `npm run previews` | ask Deezer for preview clips on tracks that have never been asked |
| `npm run related` | fill in Deezer's related-artist links |
| `npm run tags` | fetch MusicBrainz artist tags, 1 per second |
| `npm run add "<artist name>"` | add an artist to the seed list. `--now` grows them immediately. |
| `npm run build` + `pm2 restart crate` | deploy |

### Environment switches (set in `.env` on the server)
| variable | what it does |
|---|---|
| `CRATE_GENRE_GUARD` | turns the genre guard on. **Set to 1 on the server** (verified 2026-10-11) |
| `CRATE_NO_SCENE` | turns off the same-label and shared-genre bonuses |
| `CRATE_NO_RELATED` | turns off the related-artist bonus |
| `CRATE_GROW_MAX_SEEDS` | how many seed artists the nightly job covers. Default 5, **set to 15** on the server (verified 2026-10-11) |
| `CRATE_EXTRAS_PER_ARTIST` | tracks taken per related artist. Default 25 |
| `CRATE_GROW_PAUSE_MS` | pause between growth calls. Default 3000 |
| `CRATE_MB_PAUSE_MS` | pause between MusicBrainz calls |
| `CRATE_LABEL_PAUSE_MS`, `CRATE_LABEL_MAX_ALBUMS` | label backfill pacing |
| `CRATE_DB_PATH`, `CRATE_SEEDS_PATH` | where the database and the seed list live |
| `ADMIN_PASSWORD`, `APP_URL`, `GEMINI_API_KEY` | from `.env.example` |

**The kill switches are the first thing to reach for if testers report bad matches.** They need no
code change — set one in `.env`, `pm2 restart`, and the behaviour is gone.

---

## 8. Decisions from earlier sessions that are still in force

These were settled before this session. **A fresh session could easily undo them by being
helpful.** I only have the task titles for some of them, so treat the detail as uncertain and check
the code before acting.

- **Confidence is calculated but deliberately not shown in the UI.** Do not re-add the badge.
- **The word "REAL" was removed everywhere** on purpose. Don't reintroduce it.
- **Fan counts are not printed on the match cards** on purpose — but the fan-count *filter* uses
  them. Both are intentional.
- **Only the primary artist is shown for remixes and collaborations** on the cards.
- **Key is shown next to BPM on every match card.**
- **Missing intro/outro buttons are omitted**, not greyed out or struck through, so every card has
  the same height.
- **Match score is shown as /10.**
- **Save / bookmark and the Saved view** are a shipped feature. There is **no match threshold
  setting.** Testers have filters (followers, sort, match priority), and Mahta says that is enough
  for now (2026-10-13).
- **No placeholder or invented values anywhere in the front end.** Everything on screen is measured.
- **A Spotify secret was exposed in git history** and was dealt with in an earlier session.
  **UNCERTAIN — I did not verify this in this session.** If secrets come up, check it properly before
  assuming it is handled.
- **SQLite persistence on deployment** was dealt with in an earlier session. The database lives in
  `data/`, which is gitignored and server-local, so a deploy never touches it.
