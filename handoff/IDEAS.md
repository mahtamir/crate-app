# IDEAS — talked about, never built

Written 2026-10-11.

**Everything on this page is UNBUILT.** None of it exists in the code. Nothing here has been
agreed. Do not treat any of it as a plan, and do not start building from this file — if something
here matters, it moves to QUEUE.md with Mahta's yes first.

---

## Tempo and pitch

### Play the preview at a matched tempo
A DJ told Mahta he downloads a track, opens a music-speed app, and changes the tempo to see if it
fits. The idea: do that inside Crate — play the 30-second preview sped up or slowed to the seed's
BPM, so a tester hears whether it actually works before downloading anything.

Plain words: **time-stretching** means changing how fast a track plays without the voices and
instruments going high-pitched like a chipmunk. Browsers can do it, so it is technically possible on
the previews we already have.

**Unbuilt. Explicitly brainstorm only** — Mahta said "no edits just brainstorming and critical
thinking."

### Show the pitch nudge on a match
Display something like "+3.2% to match" on each match card, so a DJ knows exactly how far to push
the pitch fader.

Plain words: **pitch amount** is the percentage a DJ speeds up or slows down a track on the deck to
make its tempo line up with the one already playing. ±6% is comfortable; beyond about ±8% it starts
to sound wrong, which is why Crate's tempo window is ±6.5%.

**Open questions never resolved:** which part of which track the number refers to, whether it should
sit on the match list or only on saved tracks, and whether in a saved stack it should measure each
track against the one above it. Mahta was actively thinking this through when the session ended.

---

## Landing page and navigation

### "Surprise me" button
One tap, get a random seed and a page of matches. For testers who don't know what to search.
**Unbuilt.**

### Recent searches on the landing page
Show what this device searched before, as tappable entry points. **Unbuilt.**

### Flip the home-page hierarchy
Put artists and labels above the genre-shaped tiles. Mahta noticed Crate tells people not to search
by genre and then offers genre on the first page. **Unbuilt** — the closest agreed item is QUEUE
item 5 (labels on the first page).

---

## Library and pool

### Clearing the commercial tracks out
Discussed as a question — "can we clear the commercials?" — never decided. No deletion of existing
tracks has been agreed, designed or attempted. The only agreed work is stopping new ones arriving
(QUEUE items 1 and 2).

**Worth being blunt about:** deleting tracks is the one irreversible thing in this project. The
database is the live one. Nothing should be deleted without a backup and Mahta's explicit yes.

### Seeding growth toward the thin 100–115 BPM shelf
Mentioned as an option for the stuck 8.6% shelf. Never discussed properly. **Unbuilt.**

---

## Discovery sources

### Bandcamp as a source
Mahta found artists on Bandcamp under the labels we discussed and asked whether to trust Bandcamp or
Deezer. Bandcamp is where the underground actually lives, and its label pages are far more reliable
than Deezer's free-text label strings. **But Crate depends on Deezer for the preview clip** — a
track with no Deezer clip can never be matched, so a Bandcamp-sourced artist still has to be found
on Deezer to be usable. No integration was built or designed; the 24 artists Mahta sent were added
through `npm run add`, by name, through Deezer.

### MusicBrainz for label tags
MusicBrainz artist tags are built and running. **Using MusicBrainz for label information was asked
about and never answered properly.** Mahta asked twice: *"how about musicbrainz for label and artist
tags? are we doing it?"* — only artist tags were done. Whether MusicBrainz has usable label data for
underground releases is **unchecked.**

---

## Saved tracks (added 2026-11-11)

Both ideas start from the Saved list, which today is a plain list: title, artist, BPM, key, nothing else.
Mahta's wish: actions on saves that save a DJ time, **kept manual** - DJs love control, so Crate suggests
and the DJ decides. Nothing here is agreed. Before building either, the plan is to ask 3 DJs one question:
"you save a track you like, then what do you do next, step by step, and which step is the worst?"

### Order my set
One button on Saved puts the saved tracks into a smooth running order and shows every jump between two
tracks: tempo change in percent, and how the keys relate ("8A to 9A, smooth" or "clash"). The DJ can
**pin** a track in place and the rest re-sorts around it, so the order is a suggestion, never a lock.

Plain words: the **key wheel** (Camelot) is the circle DJs use to see which keys sound good after each
other - neighbours on the circle mix well. Crate already scores this when it ranks matches.

**Why it matters:** Mixed In Key and similar tools do this for music a DJ already **owns**. Crate would do it
for music they have **not bought yet**, so they plan the set first and buy only what makes the cut.

What exists: the key and tempo maths in `engine/match.ts` (`camelotCompatibility`, `tempoMatch`); each
saved item already carries BPM and key. `src/lib/keyUtils.ts` is dead code and gets two-step moves wrong -
do not reuse it. **Open questions:** a track with no key (rank it by tempo and say so); half and double
time; how to pin on a phone. **Size (my guess, not measured): small to medium. Unbuilt.**

### Hear the blend
Pick two saved tracks, press play, and hear the end of one overlap the start of the other, with sliders for
**tempo**, **beat nudge** (move one track a few milliseconds to line the beats up by ear) and **crossfade**.
Call it an audition pad, not a mixer: a DJ decides in seconds whether two tracks work, without downloading
or importing anything.

**What already exists:** `playTransitionPreview` and `playSoloDeck` in `src/lib/audioEngine.ts` - two decks,
pitch percent per deck, nudge in milliseconds, bass/mid/treble kill, crossfade. **No screen calls them and
they were never run in the app, so treat them as untested.** The comment says "equal-power crossfade" but
the code ramps linearly, so the middle of the blend would dip in loudness.

**Why it is not trivial:**
- Previews are 30-second clips cut at arbitrary points, so the beats never line up by themselves. The
  nudge slider is the fix, and it is fiddly on a phone (use small +/- buttons).
- Auto tempo-match uses the stored BPM, which comes from ReccoBeats, not measured. A wrong BPM makes the
  auto-match sound off; the tempo slider lets the DJ correct it.
- The pitch moves with the tempo, like vinyl with no key lock. About 6 percent is one semitone, so the key
  shown on a card is no longer exact after a big tempo change.
- It must be tried on real phones (iOS Safari first), by Mahta and 2-3 DJs, on a test copy.
- It plays the same Deezer previews Crate already plays, but it is a new use of them: include it when the
  Deezer commercial question is asked (see the 2026-11-11 market notes).

**Size (my guess, not measured): the sound engine exists, the screen is the work - a focused few days for a
rough version, then a round of listening.** Method that has worked here: fix the pass mark first, DJs judge
by ear, a control with a known answer. **Unbuilt.**

## Added 2026-12-04 (Mahta - to be built one by one, in an order she picks)

All four are **UNBUILT and not yet agreed**. When she says go on one, it moves to QUEUE.md first. The rule that still
holds for all of them: **Crate suggests, the DJ decides** (manual, never auto-reordering anything).

### 1. Artist styles
Labels have a style tag, country and artist count (from the Discogs dump, merged Nov 19-25, live). **Artists have no style tag yet**; the
artist page shows follower size, "Released on" labels, the track list and a track search, nothing about style.

What exists: `artist_tags` (MusicBrainz artist tags, used by the genre guard) - the older notes above say built and running, but
**coverage was never read** (QUEUE item 17). Another source could be the styles of the labels an artist releases on.
**Open questions:** which source; how many artists would get a tag at all (run the count on the live server first, not
from the local copy); what to show when there is none (nothing, not a guess).

### 2. Start track, end track, and suggestions for the middle
Pick an opening track and a closing track; Crate suggests tracks that bridge between them (tempo and key stepping
smoothly), and the DJ picks. Plain words: a **bridge** = a short chain of tracks where each jump in tempo and key is small.

What exists: key and tempo maths in `engine/match.ts` (`camelotCompatibility`, `tempoMatch`; per IDEAS.md, not re-read
today); saved items carry BPM and key (key can be missing); playlists and drag-to-reorder are live. **Open questions:**
suggestions drawn from the whole pool or only from Saved; tracks with no key; how many suggestions per gap. Close
cousin of "Order my set" above.

### 3. A neighbours-and-order layer on Saved and playlists
On Saved and inside a playlist: for any two tracks next to each other, show how well they follow (tempo change in %, key
relation), suggest a matchable neighbour for a gap, and offer a "tidy the order for prep" that the DJ can undo or pin.

What exists: Saved and playlist rows (drag order is stored; Saved order is per device in `saved_order`); the match engine.
Same family as "Order my set", "Show the pitch nudge on a match" (above) and QUEUE 12. **Open questions:** does the
suggestion pass the same quality gates as normal matches; what happens to a track with no preview clip.
**Natural order if both are wanted: build this (3) first, then 2, since 2 reuses it.** (My suggestion, not decided.)

### 4. A feedback loop after a few searches or saves ("how is it?"), maybe a "buy me a coffee" later
A gentle one-time question after a few searches or saves ("how is Crate going?"), plus - later, her call - a "buy me a
coffee" link.

What exists: a feedback bubble (round button, bottom right) that testers can use any time. This idea is a **prompt**, not
a new channel. **Open questions:** how many searches or saves before asking; ask once and then stay quiet for weeks;
where answers go (the admin Feedback tab exists). The coffee link is an outside link, no payment code in the app, and
whether Crate should ask for money at all is hers to decide, not built into any plan.

---

## Not scoped at all

- **Full tracks instead of 30-second previews.** Asked about, never scoped. Changes what Crate is.
- **Saved sections** — Mahta raised the idea of the pitch nudge living in "saved sections",
  implying a feature where a tester keeps specific parts of tracks. That feature does not exist and
  was never designed.
