# BRIEF — Source probe: can free legal sources answer for real Crate tracks?

**Written 2026-12-04 by the planning session (branch `claude/awesome-goldberg-4reopb`).**
**For: the session with ssh access to `root@srv8359654402:~/Crate`.**

Read `CLAUDE.md`, `learner.md` and `handoff/README.md` before acting on this. This brief is
standalone — you do not need the conversation it came from.

---

## 1. What we are considering building (context, not a task)

Mahta wants a **middle host**: a temporary staging gateway that sits between a file's original
source and the person downloading it. Shape of it:

1. Crate sends it a source URL for a track.
2. It streams that file to temporary disk on the VPS.
3. It mints a random unguessable token and exposes `https://<domain>/d/{token}`.
4. The tester downloads through that URL.
5. After a TTL (30 min / 6 h / 24 h) a sweeper deletes the file from disk and kills the token.

It is not storage, not a CDN, not permanent hosting. It is a cache with an expiry date.

**Scope decisions already made — do not widen them:**

- **Authorised sources only.** Free legal catalogues (Internet Archive, Jamendo), files Mahta
  already owns (Bandcamp purchases), artist-issued free downloads, and promo links sent to her.
- **Out of scope, settled, do not add:** DJ pool / Beatport LINK / Beatsource automation (a
  streaming subscription carries no download right and a scripted login gets the account banned),
  and `yt-dlp` driven by an "artist + title" search (that is a ripper regardless of the
  architecture around it). `yt-dlp` pointed at a specific Archive.org or Jamendo URL is fine.
- **It will be built in Node + Express inside `server.ts`**, not Rust. The app is Node 22 +
  Express and already uses Node's built-in `node:sqlite` (`DatabaseSync`). A second binary in a
  second language buys low-memory concurrency we do not need at 25 testers.

**None of that is built. Nothing is being built until this probe reports back.**

---

## 2. The one question this probe answers

> For a random sample of real playable tracks in the live Crate pool, **what share can be answered
> by a free legal source with an actual downloadable audio file?**

Why it decides everything: Crate's pool is underground club records pulled from Deezer. Internet
Archive is strongest on live sets, netlabels and archival material; Jamendo is independent /
Creative Commons. The planning session's honest expectation is that the overlap is **small**, and
it refused to guess a number. If the hit rate is near zero, the gateway's "fetch from a free
source" half is worthless and the build stops.

**Agree the verdict before you see the result** (this is deliberate — it stops us rationalising
afterwards):

| Exact-file hit rate | Verdict |
|---|---|
| **≥ 40%** | Build the gateway with Archive.org + Jamendo resolvers wired in. |
| **10–40%** | Build the gateway as **paste-your-own-link only**. Don't wire the resolvers. |
| **< 10%** | **Stop.** Build the cheap "Get this track" deep-link button instead (Beatport / Bandcamp / Discogs search links, no files, no storage, no TTL). |

---

## 3. Rules this probe must obey

From `CLAUDE.md`, and all four were broken on real sessions before:

1. **Run on the server.** Confirm with `hostname` — you want `srv8359654402`. If the prompt says
   `macbaby@Macie` you are on Mahta's laptop, which has no database. Stop and say so.
2. **Read-only.** No writes to `crate.sqlite`, no schema change, no touching the matching engine,
   no cron entry, no pm2 change. One throwaway script.
3. **The probe must contain cases whose answers you already know** (see §5). A probe without
   controls that returns "0 matches" is indistinguishable from a probe whose network calls are all
   silently failing. That exact mistake cost an hour on 2026-10-12.
4. **Report HTTP errors separately from "no match".** Never let a failed request be counted as a
   zero. This is the same mistake as above, one layer down.
5. **Say how many, how they were chosen, and how confident** — in the report, in the same breath as
   the number. The sample must be random across playable tracks, not taken off the top of any page.

---

## 4. What to build

One script: **`scripts/sourceprobe.ts`**, run with `npx tsx scripts/sourceprobe.ts`. Throwaway,
read-only, not added to `package.json` scripts, not scheduled.

### 4a. Pick the sample

```sql
SELECT id, artist, title FROM tracks
WHERE preview_url IS NOT NULL
ORDER BY RANDOM() LIMIT 50;
```

Check the real column names against `engine/db.ts` first — do not trust the SQL above blind.
**Write the 50 chosen rows into the output file** so the run is reproducible and auditable.

Also run `npm run shape` and put its live totals in the report, so the 50 has a denominator.

### 4b. Query the sources, sequentially, politely

- **Internet Archive** — no API key needed:
  `https://archive.org/advancedsearch.php?q=<query>&fl[]=identifier&rows=10&output=json`
  then for each candidate item, read its file list:
  `https://archive.org/metadata/<identifier>`
  Query as `"<artist>" AND "<title>"`, URL-encoded.
- **Jamendo** — **needs a free API key** (`client_id`) from `developer.jamendo.com`:
  `https://api.jamendo.com/v3.0/tracks/?client_id=<KEY>&name=<title>&artist_name=<artist>&limit=5`
  **If there is no key available, skip Jamendo, run Archive.org only, and say clearly in the report
  that Jamendo was not tested.** Do not substitute another source and do not guess at its hit rate.
- Pace: **one request per second, sequential**, 10-second timeout, no retries beyond one. ~100
  requests total. Do not parallelise — these are free public endpoints.
- If you call MusicBrainz for title normalisation, send a generic User-Agent naming the app and the
  domain (`CrateSourceProbe/1.0 (crate-ai.duckdns.org)`). **Never put Mahta's email or name in a
  request to an outside service.**

### 4c. Classify each track into exactly one bucket — this is the part that goes wrong

- **EXACT** — an item exists containing **a file** whose name or title matches this track's title
  *and* whose item credits this artist, in a usable audio format (FLAC, OGG, or MP3 at 192kbps or
  better). A downloadable file for *this track*.
- **MENTIONED ONLY** — the track appears inside something else: a DJ mix, a radio show, a live set
  tracklist, a compilation with no per-track file. **This is not a match.** You cannot hand a tester
  a 2-hour mix and call it the track. Expect most Archive.org text hits to land here — that is the
  trap this bucket exists to catch.
- **NONE** — nothing found.
- **ERROR** — the request failed, timed out, or returned unparseable data. Reported separately,
  never folded into NONE.

### 4d. Output

Print a summary to stdout and write the full raw result to
`data/sourceprobe-2026-12-04.json` (`data/` is gitignored and server-local, so nothing leaks into
the repo).

---

## 5. The controls — build these before the 50, and abort if either fails

**Positive control (must come back EXACT).** Do not hardcode a track from memory. Construct it from
live data instead:

1. Pull one item from an Archive.org audio collection via the API, e.g.
   `https://archive.org/advancedsearch.php?q=collection%3Anetlabels+AND+mediatype%3Aaudio&fl[]=identifier&rows=5&output=json`
2. Read its metadata, take the **actual artist and track title of one real audio file inside it**.
3. Run that artist + title pair through your own classifier, unchanged.
4. It **must** come back EXACT — it was taken from the source you are querying. If it comes back
   NONE, your query building or your classifier is broken. **Fix that before running the 50.**

**Negative control (must come back NONE).** Invent a nonsense pair, e.g. artist
`Qzxvn Brtlwp` / title `Hhrkmzzq Ddplvx`. If that returns EXACT, your matcher says yes to anything
and every number it produces is meaningless.

Report both control results at the **top** of the output, above the sample numbers.

---

## 6. What to send back to Mahta

Plain language, no jargon, one screen:

1. Both control results — pass or fail.
2. The live pool totals from `npm run shape`.
3. Of 50 random playable tracks: how many **EXACT**, **MENTIONED ONLY**, **NONE**, **ERROR**.
4. The hit rate as a percentage, with the sentence: "50 tracks, chosen at random from playable
   tracks in the live pool" — and if more than ~5 landed in ERROR, say the number is unreliable and
   why.
5. What the sample **cannot** speak for. At n=50 the margin is roughly ±14 percentage points, so
   this separates "near zero" from "worth building" and nothing finer. It also says nothing about
   Mahta's own Bandcamp purchases or her promo inbox, which are a different and probably much better
   source.
6. The verdict from the table in §2, named explicitly.
7. Whether Jamendo was tested or skipped.

Do not recommend a build in that message. The threshold table already decides it.

---

## 7. Cost, before you start

Tell Mahta what the run will cost in her format and wait for a yes:

> "I need to run **a read-only probe: 50 random live tracks against Internet Archive and Jamendo**
> to check **whether a staging gateway could find legal files for real Crate tracks**. Importance:
> **high** (if the hit rate is near zero we don't build it at all). Cost: roughly **25–35%** of one
> edit round (a guess — I cannot see your balance). Run it?"

She has already said yes to the probe in principle in the planning session. Ask anyway if you need
to widen it beyond what is written here.
