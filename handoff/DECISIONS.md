# DECISIONS — why things are the way they are

Written 2026-10-11. The reasoning behind choices you cannot see by reading the code, and the dead
ends you must not retry.

---

## How we work together (decided, not negotiable)

1. **Never quote a library number from the local `data/crate.sqlite`.** It is a stale copy. On
   2026-10-02 it held 1,028 tracks from 25 artists while the live server held 31,604 from 1,123.
   Three recommendations were built on those numbers and all three were wrong — including an entire
   nightly job designed to fix a narrow-pool problem the live server did not have. Get every figure
   from the live server, or label it "on my local copy (stale)" in the same sentence, every time.
2. **Run the query first, then make the claim.** Every wrong call came from the same shape: a
   hypothesis stated as a finding, then built on. The library was "one scene deep" (it was not). The
   preview backlog was "20,000 tracks waiting to be unlocked" (it was zero).
3. **Every command is written for the server** (`root@srv8359654402:~/Crate`). Mahta's laptop
   checkout is behind and has no database, no pm2 and no cron, so laptop commands fail in confusing
   ways. If output shows the prompt `macbaby@Macie`, say so before debugging anything else.
4. **Brief Mahta before changing matching logic.** Never change it silently.
5. **Tuning constants come from the live pool only.** Never from anything measured locally.
6. **Mahta is not an engineer.** Plain language, no jargon, copy-paste-ready commands, and an honest
   "this is weak" instead of a hedge. See `learner.md` at the project root for the full version.

---

## The matching engine

### Why ±6.5% tempo tolerance
`TEMPO_TOLERANCE = 0.065` in `engine/match.ts`. That is roughly what a DJ can pull with a pitch
fader without the track sounding wrong. `MIN_TEMPO_WINDOW = 4` stops very slow tracks from getting a
uselessly narrow window (6.5% of 70 BPM is only 4.5 BPM).

### Why the score is stretched
Raw similarity between two tracks clusters in a narrow band near the top — almost everything scores
between about 0.75 and 0.95. Shown raw, every match would look like a 9. So `spreadScore` stretches
the real working range over the full 0–10: at or below `SCORE_FLOOR` (0.65) you get 0, at or above
`SCORE_CEIL` (0.99) you get 10, and everything between spreads out in proportion. It is monotonic,
so the ranking never changes — only the number the user reads.

**This already went wrong once:** the floor and ceiling were first set from the dev copy, which
scores lower than the live pool. On the live server seven matches read 10.0 and the whole first page
piled against the ceiling. **Lesson: run `npm run calibrate` on the server and set these from its
output.**

### Why only 3 tracks per artist
`MAX_PER_ARTIST = 3`. Without it one deep-catalogue artist fills the whole page and the result stops
feeling like digging.

### Why there are scene bonuses, and why they are small
`SAME_LABEL_BONUS = 0.08`, `SHARED_GENRE_BONUS = 0.02`, `RELATED_ARTIST_BONUS = 0.04`. Tempo and key
agreement alone cannot tell a scene apart from a coincidence — two tracks can both be 128 BPM in A
minor and belong to completely different worlds. Label is the strongest signal of "same scene" we
have. Deezer's genre tags are far too broad to count for much, hence 0.02.

**Honest note:** `SAME_LABEL_BONUS = 0.08` was **never deliberately chosen** — it was a first guess
that stayed. After the score stretch it is worth roughly 0.8 of a point out of 10, which makes it the
biggest thumb on the scale in the engine. It should be sized from the live pool. Label coverage was
too thin to do that when it was set; it is now 78%, so it can be done.

### Why the scene lift only applies between different artists
Commit `f936b74`. An artist is always on their own label, so without this rule the bonus just
promoted the seed artist's own back catalogue — and alternate takes of the seed track itself.

### Why there are kill switches
`CRATE_NO_SCENE` and `CRATE_NO_RELATED` turn off the scene and related-artist bonuses without a code
change, so a bad night can be diagnosed by elimination on the live server.

### Why acousticness and loudness stand in when there is no key
Commit `3b9989c`. 85 tracks (0.2%) have no key. Rather than ranking them on nothing, two other
measured features stand in with a 60/40 split. It is weaker evidence and `npm run why` reports
keyless seeds separately so the weakness stays visible.

---

## The genre guard

### Why it exists
Searching techno returned Slipknot, jazz, and Turkish pop. 12% of the playable pool is by artists
over 50k followers, and a large part of what arrived is not club music at all.

### Why it is a word list and not something smarter
We have two sources of genre: Deezer's album genre and MusicBrainz artist tags. Both are free text.
A word list is checkable — `npm run guard` prints exactly what it would add and remove, and
`npm run blocked` prints 30 random blocked tracks so a human can audit it. Mahta audited it herself
and confirmed the removals were right. Something cleverer would be unauditable.

### Why untagged tracks are always kept
**This is the most important decision in the guard.** 24% of the library has no genre at all, and
that is exactly where the underground artists live — small labels don't get tagged. If the guard
blocked untagged tracks it would delete the best part of the library. So: no tag = keep.

Mahta's words: *"club music is a thing but underground music and artists is num1 even if it's not
dance music and it's a dark wave or minimal."* That is why `DANCE_GENRE` includes ambient, IDM,
darkwave, EBM, industrial, downtempo and dub — not just four-four club genres.

### Why a club-version title overrides the tag
`CLUB_VERSION` matches "original mix", "club mix", "remix", "extended", "dub mix", "VIP mix",
`12" mix`, "dancefloor". A pop song with a club remix **is** usable in a set, so the title wins over
the genre tag.

### Why any credited artist clearing the track is enough
`readsAsClubByArtist` splits a joint credit and keeps the track if **any** credited artist reads as
club music. A pop singer featured on a techno record should not get the record thrown out.

### Why it is behind `CRATE_GENRE_GUARD` and not just on
Mahta's rule: no silent changes to matching. It can be turned off on the server in seconds if
testers complain.

### Measured effect
Blocks ~30% of candidates at 106 BPM (was 22% before MusicBrainz tags were added), ~9% at 126 and
130 BPM. On one test page the worst score went 6.4 → 6.0 — **a real cost.** Removing 30% from a thin
shelf means the replacements are worse. Mahta decided to keep the guard anyway, having checked the
removals were correct.

---

## Previews and sections

### Why sections were invented, and what we did
The player showed Intro / Drop / Outro on every clip. Rafan noticed the timings didn't add up. He
was right: the code picked the loudest window and called everything before it "intro" and everything
after "outro" — even when the clip was a flat 30 seconds with no structure at all.

**Decision:** measure whether there is any structure to find before claiming there is one.
`structureSpread` compares the loudest rolling window against the quietest. Below
`MIN_STRUCTURE_SPREAD = 0.25` the clip gets one "Full clip" button and `hasStructure: false`, and the
three buttons are not shown. Intro and outro are also capped at `MAX_FLANK_SECONDS = 8` either side,
because a 12-second "intro" out of a 30-second clip was never an intro.

### Why a 30-second preview, not the full track
Deezer gives a 30-second clip. That is all we have. Everything the engine knows about a track —
including the BPM and key — is measured from that clip. This matters: **it is why BPM can disagree
with Beatport.** Not wrong, measured from a different 30 seconds. That hand-check against Beatport
was never done (QUEUE item 7).

---

## Library growth

### Why growth runs on every user search
`server.ts:600`. A search already tells us an artist the user cares about, so it is the cheapest
possible signal about what the pool is missing. It runs in the background so the user's search never
waits on it.

### Why ~40% of growth is the number that matters
Growth stores tracks without a preview clip, and matching skips any track with no clip. Measured:
one artist added 154 tracks, about 68 ended up playable. **Judge growth by playable tracks added,
never by rows added.**

### Why `preview_checked_at` means "stop asking"
It means Deezer was already asked and had no clip, or had a different recording. Those 4,843 tracks
are **not a backlog** — re-asking yields nothing. The real backlog is
`preview_url IS NULL AND isrc IS NOT NULL AND preview_checked_at IS NULL`, which is currently **0**.

### Why `CRATE_GROW_MAX_SEEDS` was raised to 15
It was 5. Raised in `.env` on the server to widen what the nightly job covers. `seeds.txt` does
**not** count down — a 7-day re-expand window is what stops the same artist being re-grown, not
removal from the list. (I told Mahta the list would shrink. It doesn't. Corrected.)

### Why labels are filled per album, not per track
Commit `00e9c16`. Every track on an album shares the album's label, so asking once per album instead
of once per track cuts the Deezer calls by a large factor — and Deezer's quota is shared with live
user searches.

---

## MusicBrainz

### Why MusicBrainz at all
Deezer's album genre is missing on 24% of the library and is very broad where it exists. MusicBrainz
has community tags per **artist** ("techno", "minimal", "darkwave"). It is free, needs no key, and
gives the genre guard a second opinion when Deezer has nothing.

### Why exact-name matching only
Fuzzy artist matching on MusicBrainz produces confident wrong answers — a different artist with a
similar name gets tagged and the guard then blocks or clears the wrong records. Exact normalised name
only. Unmatched artists simply stay untagged, which is safe because untagged = keep.

### Why 1 request per second and a descriptive User-Agent
MusicBrainz' published rate limit. Exceeding it gets the server blocked. A 503 is reported as
"rate-limiting", not as "artist not found", so a throttle never looks like a real answer.

---

## Dead ends — do not retry these

1. **Asking MusicBrainz about credited strings instead of people.** My bug. The job asked about
   whole credits like "Artist A & Artist B", which MusicBrainz has no entry for. 1,707 artists
   became 11,610 names to ask and the tag count flatlined at 926. Fixed in `a1f9b2d` with
   `creditedNames()`, which splits credits into individuals. This was about **correctness, not
   speed** — on a test copy 445 joint credits became 488 real individuals.

2. **Caching the artist tags for the life of the server.** My bug. `artistTagMap()` cached forever,
   so the live server used 926 tags for two days while 4,601 existed in the database. That is why
   Drowning Pool was being blocked but Alisia wasn't — the tags existed, the server just couldn't
   see them. Fixed in `2b75da7` with a 5-minute cache timeout.

3. **Blaming instrumentalness for the bad 100Hz matches.** I predicted the bad matches on "100Hz —
   The Field" would turn out to be instrumental-vs-vocal disagreement. **I was wrong.** The measured
   instrumentalness agreement on those matches was 0.76–0.97, i.e. fine. The real cause is the
   commercial content in the pool. Don't go back to the instrumentalness theory.

4. **Decoding mp3 with Playwright's bundled ffmpeg.** `/opt/pw-browsers/ffmpeg-1011/ffmpeg-linux` is
   built `--disable-everything` and has no mp3 decoder. It exits 183 with empty stderr, and `-v quiet`
   hides the reason. Decode in headless Chromium instead
   (`/opt/pw-browsers/chromium-1194/chrome-linux/chrome`).

5. **Searching Deezer for a title taken from a picker row.** Deezer cannot find some of its own
   album-page titles by text search — `"Substaat - Catch Me (Demo Version)"` returns no data. Carry
   Deezer's own track id through instead (`6910ae7`).

6. **Deleting `data/grow.lock` when growth says it is busy.** Check the PID first. Last time it was
   a genuine running job.

---

## Where I was wrong in this session, written down so it isn't repeated

- Three wrong time estimates for the MusicBrainz fetch (28 minutes → "no estimate" → the real answer,
  11,610 names at 1/second ≈ 213 minutes).
- Told Mahta `seeds.txt` would count down. It never shrinks.
- Marked Overseer as "should be blocked" in a guard test. Overseer is big beat; the guard was right
  and I was wrong.
- Flagged the follower-filter "unknown fan count" problem as a significant risk. **Measured
  2026-10-11: only 16 playable tracks out of 47,136 have no fan number.** The risk is real in the
  code but trivial in size. Checking took one query; the worry cost more than the check.

---

## Small things that waste an hour if you don't know them

- **`tail -3` fails on the server** with "option used in invalid context". Use `tail -n 3`.
- **`node:sqlite` prints an ExperimentalWarning** on every run. Harmless. Append `2>/dev/null` to
  one-off node commands to keep the output readable.
- **The admin dashboard's pool view (`/api/admin/pool`)** reads live library numbers without needing
  ssh. Useful when Mahta is on her phone.
- **The kill switches are the fastest diagnostic tool in the project.** `CRATE_NO_SCENE`,
  `CRATE_NO_RELATED` and `CRATE_GENRE_GUARD` turn behaviour off in `.env` with a `pm2 restart` and no
  code change. If testers report bad matches, eliminate by switching things off before theorising.
- **`README.md`'s header is dead.** `sdk: docker`, `app_port: 7860` is leftover Hugging Face Space
  metadata and does not describe the current deployment.
