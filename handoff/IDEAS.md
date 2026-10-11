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

## Not scoped at all

- **Full tracks instead of 30-second previews.** Asked about, never scoped. Changes what Crate is.
- **Saved sections** — Mahta raised the idea of the pitch nudge living in "saved sections",
  implying a feature where a tester keeps specific parts of tracks. That feature does not exist and
  was never designed.
