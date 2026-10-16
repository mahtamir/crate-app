# STATE — where Crate actually stands

Written 2026-10-11. Every number here is from the live server unless it says otherwise.

---

## 1. What is deployed right now

- **Branch: `main`.** As of 2026-10-12 `main` holds the whole app — 191 commits. Work on `main`.
  The branch `claude/amazing-cerf-hwd13y` points at the same commit and is kept only as a mirror of
  how the work arrived; **do not develop on it.** (Before 2026-10-12 it was the other way round:
  `main` was an empty scaffold and everything lived on that branch. If you see a repo where `main`
  has one commit called "initialize CrateAI application scaffold", you are looking at a stale clone.)
- **Confirmed on the server 2026-10-16 (read this first):** the checkout is `31437a4` on `main`, so the
  waveform change was pulled. **Whether it was rebuilt is not confirmed** - `git log` shows the checkout,
  not the running build. One line settles it: `cd ~/Crate && stat -c '%y' dist/server.cjs && git log -1
  --format='%ci'` (first date after the second = the running build has it). `crate-test` is still online on
  port 3001. `.env` holds `CRATE_GROW_MAX_SEEDS` **twice** (`=15`, then `=0`): the last one wins, so `0` is
  live - but anyone deleting the "duplicate" `=0` line turns nightly growth back on. Delete the `=15` line.
  `CRATE_GENRE_GUARD=1`; `CRATE_NO_SCENE`, `CRATE_NO_RELATED` and the two 2026-10-16 switches are **not** set.
- **Update 2026-10-15:** `main` is at the tappable-waveform version (`31437a4`)
  plus docs. The server was confirmed on `f3fcbae` (before the waveform change) on 2026-10-15
  morning; Mahta was then given the deploy command but **did not confirm it ran**. Check with
  `git log --oneline -1` on the server before assuming either way. Undo line:
  `cd ~/Crate && git checkout f3fcbae && npm run build && pm2 restart crate`.
- **A second copy of the app may still be running** for pre-deploy testing: folder `~/Crate-test`,
  pm2 name `crate-test`, port **3001** (`http://crate-ai.duckdns.org:3001`, the port is open), started
  with `PORT=3001 NODE_ENV=production CRATE_DB_PATH=/root/Crate/data/crate.sqlite`. It **shares the
  live database**, so searches there grow the real library and saves there are real. It is the way
  to let Mahta check a change on her phone before testers see it. Stop: `pm2 delete crate-test`.
- **Correction 2026-10-13: the app changed after `6910ae7`.** The code says the intro/drop/outro
  buttons on match cards and in the track screen were **removed 2026-10-12**: a tap on the waveform
  plays from that spot instead. There is also a new hidden test page, `/starttest`, for an
  experiment on where a clip should start playing. **Whether these are live for testers is
  unknown** - check before the next deploy, because a deploy would change what testers see. The
  testers' What's New still promises a "Full clip" button. Check the current tip with
  `git log --oneline -1`; don't trust a hash written in this file to still be the newest.
- **Deployed on the server:** everything through `0d2d95a`. Mahta deployed after that commit and
  `npm run origin` ran, which only works from deployed code. **A deploy after this point is not
  harmless:** it would ship the 2026-10-12 button removal (see above) to testers.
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
  and `CRATE_GROW_MAX_SEEDS=15`. **Update 2026-10-13:** the nightly artist fetch is now off -
  `~/grow.log` shows "Stopping at 0 artists". The nightly job still fills labels. Growth from
  tester searches is still on; there is no switch for it. `ADMIN_PASSWORD` must also be set (the
  admin dashboard needs it). The server uses `data/seeds.txt`, which means the shared `seeds.txt`
  in the repo is ignored by the nightly job.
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

**Newest live reading, `npm run shape` 2026-10-15 09:48:** 56,598 stored, **51,379 playable (90.8%)**,
2,027 artists, preview backlog 0. Genre **90.1%** (was 76.1%), label **92.3%** (was 78.0%), key 99.8%.
Tempo of playable: under 100 10.7% · **100-115 8.5%** · 115-135 48.5% · 135-150 16.7% · over 150 15.5%.
28 devices, 40 invite codes, 120 saved tracks. Playable grew ~1,000/day over 10-12 → 10-15 with the
nightly artist fetch off - so most of it presumably came from tester searches (**not checked**). What
lifted genre and label coverage so sharply is **not known**. The tables below are the 10-11 reading.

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
| 2026-10-12 | 53,178 | 48,363 |
| **2026-10-15** | **56,598** | **51,379** |

Growth is working. It adds roughly 1,600 tracks a day right now.

---

## 3. Working and confirmed

- **Search → matches** works. Mahta confirmed "the matching is fine" on 2026-10-09 and again
  implicitly on 10-11.
- **Previews play straight through.** Fixed in `1fa9325`. A clip with no real loud/quiet difference
  now gets one "Full clip" button instead of three invented sections. Rafan reported the original
  bug; he is credited in the changelog. **Since 2026-10-12 the code has no section or Full clip
  buttons at all** - tap the waveform to play from any point (live status unknown, see section 1).
- **The genre guard is on and removing the right things.** Mahta checked `npm run blocked` output
  herself and confirmed the removals are correct (Pop / Brazilian / Folk / Jazz). **Limit:**
  `npm run blocked` only samples tracks near 126 BPM. The guard removes the most (~30%) around
  106 BPM, which that check did not cover. All ten tracks it
  removed from the Ignez test page were verified correct by hand.
- **MusicBrainz artist tags** were fetched once (`npm run tags` is a one-off, not nightly) and the
  guard reads them. Artists added since have no tags until someone runs `npm run tags` again.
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
related artists, and imports from each of them. Read from `engine/discover.ts` on 2026-10-13: the
searched artist's first 50 tracks (no cap), plus for each related artist all their Deezer top tracks
(up to 15) and up to 25 more - **up to about 450 tracks per search**. An artist grown in the last 7
days is skipped.

**Caveat on the numbers above:** `npm run origin` only sorts the 40 big artists with the most
tracks. 939 + 401 + 41 = 1,381 of the 5,341 big-artist tracks (26%). The other 74% were never
traced, and "related artist" is also the bucket for anything the script couldn't match. So
"mostly arrived as related artists" is not proven yet. A single Slipknot search can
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
| `npm run notmatch` | every track a tester flagged as "not a match", with the seed's and the flagged track's label and genre side by side |
| `npm run why` | which of the six measurements actually separate good matches from the rest, over 12 sample seeds. Prints "FLAT" for one that does nothing. **This is the tool for "are 4 of 6 dimensions flat?"** |
| `npm run scores` | one seed's first 16 matches, before and after the /10 stretch. Not a pool-wide distribution |
| `npm run explain -- "artist - title"` | one seed, explained: what each measurement contributed to each match |
| `npm run labellift` | what the scene bonus is doing, seed by seed |
| `npm run recipecheck` | each matching recipe scored against testers' own judgements: how many **saved** tracks (each save keeps the search it came from) stay on page one, and how many **flagged** ones go down or out - naming every saved track a recipe would remove. Then what each recipe changes over random searches. `-- "artist - title"` prints page one under each recipe for one search |
| `npm run scenecheck` | whether the label and genre lifts pick out a scene (ranked on sound only, with two known-answer controls), then what `CRATE_NO_GENRE_BONUS` and `CRATE_MAX_PER_LABEL` would change on page one, with tracks to listen to. Slow. `-- 40 3` = 40 seeds, cap 3 |
| `npm run guard` | A/B lists: exactly what the genre guard adds and removes |
| `npm run blocked` | 30 random tracks the guard is removing, with their tags — for auditing by hand |
| `npm run origin` | where every big-artist track came from: a tester's search, a related artist, or the seed list |
| `npm run calibrate` | the score curve on testers' recent searches, `SCORE_FLOOR`, the 10.0 pile-up and the `CRATE_SCORE_TOP` to end it, with searches to listen to. `-- 40 1.08` tries a given top. Stops if its own controls fail |
| `npm run lint` | type-check the code (`tsc --noEmit`) |

The admin dashboard's pool view (`/api/admin/pool`) is a second way to read live library numbers
without ssh.

### Changing things (these write to the live database)
| command | what it does |
|---|---|
| `npm run grow` | grow the library from the seed list, then fill previews, labels and related-artist links. Also runs nightly on cron. |
| `npm run previews` | the same job as `grow` with the seed growing switched off: fills previews, labels and related-artist links |
| `npm run related` | exactly the same command as `npm run previews` |
| `npm run labels` | **writes.** Fills missing labels into the live database and spends Deezer allowance testers also need. It does **not** list labels (listed as read-only here before 2026-10-13 - that was wrong) |
| `npm run schedule` | **⚠ rewrites the server's cron (nightly alarm clock).** With no extra word it REMOVES the nightly grow job and installs a previews-only job. `-- grow` installs the grow job, `-- off` removes it. It finds its own line by the `# crate-previews` marker, so never edit that comment. **Never run it "to look".** To see the schedule, use `crontab -l` (read-only). (Listed as read-only here before 2026-10-13 - that was wrong) |
| `npm run tags` | fetch MusicBrainz artist tags, 1 per second |
| `npm run add "<artist name>"` | add an artist to the seed list. `--now` grows them immediately. |
| `npm run build` + `pm2 restart crate` | deploy |

### Environment switches (set in `.env` on the server)
| variable | what it does |
|---|---|
| `CRATE_GENRE_GUARD` | turns the genre guard on. **Set to 1 on the server** (verified 2026-10-11) |
| `CRATE_NO_SCENE` | turns off the same-label and shared-genre bonuses |
| `CRATE_NO_RELATED` | turns off the related-artist bonus |
| `CRATE_NO_GENRE_BONUS` | turns off **only** the shared-genre bonus (0.59 points) and keeps the label one. Added 2026-10-16, off by default, **not set on the server**. See `MATCHING.md` Part 7 |
| `CRATE_RECIPE` | names a matching recipe: `today` (unset = today), `tidy`, `underground`. Meant for **`crate-test` only** - see `MATCHING.md` Part 8. A name that is not a recipe falls back to `today`; the server prints `Matching recipe: <name>` when it starts. Added 2026-10-16, **not set on the live server** |
| `CRATE_MAX_PER_LABEL` | a whole number: at most that many tracks from one label in a list - the label's version of the 3-per-artist cap. Unset, `0` or not a number = no cap. Added 2026-10-16, **not set on the server** |
| `CRATE_SCORE_TOP` | a number above 0.99: re-spreads only the 9.0-10 part of the score so 10.0 is rare again; below 9.0 nothing changes. Unset or not above 0.99 = today's scale. The server prints `Score scale: ...` on start. Set from `npm run calibrate`. See `MATCHING.md` Part 9. Added 2026-10-16, **not set on the server** |
| `CRATE_GROW_MAX_SEEDS` | how many seed artists **each** nightly run grows (two runs a night). Default 5. Was 15 on 2026-10-11. **Now off:** `~/grow.log` on 2026-10-13 says "Stopping at 0 artists". The exact `.env` value was not checked |
| `CRATE_EXTRAS_PER_ARTIST` | tracks taken per related artist. Default 25 |
| `CRATE_GROW_PAUSE_MS` | pause between growth calls. Default 3000 |
| `CRATE_MB_PAUSE_MS` | pause between MusicBrainz calls |
| `CRATE_LABEL_PAUSE_MS`, `CRATE_LABEL_MAX_ALBUMS` | label backfill pacing |
| `CRATE_DB_PATH`, `CRATE_SEEDS_PATH` | where the database and the seed list live |
| `ADMIN_PASSWORD`, `APP_URL`, `GEMINI_API_KEY` | from `.env.example` |

**The kill switches are the first thing to reach for if testers report bad matches.** They need no
code change — edit `.env`, `pm2 restart`, and the behaviour changes. **Trap (checked in the code,
`engine/match.ts`):** any value counts as "set", even `0`.
- To turn the genre guard **off**: **delete** the `CRATE_GENRE_GUARD` line. `CRATE_GENRE_GUARD=0`
  keeps it **on**.
- `CRATE_NO_SCENE=0`, `CRATE_NO_RELATED=0` or `CRATE_NO_GENRE_BONUS=0` turns that bonus **off**, not on. To keep a bonus on,
  leave the line out.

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
  the same height. (Since 2026-10-12 the code removes these buttons entirely; see section 1.)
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
