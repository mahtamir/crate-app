# Delivery note - 2026-11-19: label styles from the Discogs dump

**Status: built and tested, NOT shown anywhere in the app, NOT loaded on the live server.** Nothing here changes what a tester sees or how matching works.

## Why
The home "Label Hunting" list is 60 names with "N artists" and nothing else. A tester said he gets lost: labels link to artists link to labels with no way to tell what a label is. Deezer's genres are too coarse to help (live 2026-11-19: of 5,441 labels with a genre, 4,277 (79%) have "Electro" or "Dance" as their first one). MusicBrainz style tags exist for 93 labels (live). Discogs has real styles ("Drum n Bass", "Deep House", "Dub Techno") on every release.

## The source, and why the dump and not the API
- Discogs publishes its whole database monthly under **CC0** (stated on https://data.discogs.com/ itself, read directly 2026-11-19). No account, no key, no rate limit.
- The **API terms** could not be read (the page returned 403 to the fetch tool). Second-hand summaries say they limit how long API content may be stored and require attribution. So the API route was not built. This is not legal advice.
- Used: `discogs_20261101_releases.xml.gz` (11.36 GB, sha256 `1d9781c775cf...` matched Discogs' own CHECKSUM file). The labels file (`..._labels.xml.gz`, 87 MB, also matched) was downloaded but not used yet.

## What was built
| File | What |
|---|---|
| `scripts/discogs_aggregate.py` | One pass over the releases dump: per Discogs label id, release count, genre/style counts, year range, most frequent main artists. Run off the server (10 min). |
| `engine/labelstyle.ts` | Matches Crate's labels to those rows and decides: found / none / ambiguous. |
| `engine/db.ts` | New table `label_style`; `labelsForStyleMatch`, `labelStylePut`, `labelStyleGet`, `labelStyleStats`. Nothing reads it yet. |
| `scripts/labelstyle.ts` (`npm run labelstyle`) | Dry run by default; `--write` saves. Refuses a small/stale database. |
| `scripts/labelstyletest.ts` | 31 known-answer checks, no network. |

## The matching rules (what each is for)
- **Name** compared like Crate compares its own (case, accents, spacing; trailing Records/Music/Recordings ignored; punctuation kept so `!K7` is not `K7`; Discogs' "(2)" suffix ignored).
- **Artists in common are required.** At least one artist Crate holds on the label must appear on the Discogs label (two when Crate holds 6+ artists on it). This is the guard against namesakes: on the real API "Hospital Records" (London drum and bass) has an unrelated 1980 US rock namesake that is bigger.
- **Duplicates are one label.** Discogs holds the same label more than once ("Critical Recordings" + "Critical Music", "Warp Records" + "Warp Records (2)", "Mute" + "Mute (2)"). Entries that share artists AND have similar style mixes (cosine >= 0.6) are added together. Different music + shared artists = **ambiguous = show nothing** (Columbia). An entry with a 3x weaker claim is dropped.
- **Styles shown**: at most 3, each on at least 10% of the label's releases and at least 3 of them.
- **Confidence on every found label:** *strong* = two or more shared artists, or one shared artist on 3+ of the label's releases; *weak* = one shared artist on only 1-2 releases (could be a coincidence of names). Weak rows are saved but flagged (`label_style.confidence`) so the app can later show only the strong ones, or show weak ones softly.
- **Spelling:** spaces around an ampersand are ignored on both sides ("R&S Records" = "R & S Records").
- A wrong confident answer is worse than none, so the default is "nothing to show".

## Controls and what they showed
- Release count: my pass read **19,575,942** `<release id=` records; an independent `grep` count over the whole file gave **19,575,942**. On the first 300 MB the same check gave 74,010 = 74,010.
- Known answer: label 5 (Svek, from release 1 "Stockholm") came out Deep House 35 / Tech House 28 / Techno 18.
- 15 labels with hand-written bios (whole catalogue): Hospital, Critical, Shogun, RAM = Drum n Bass; Defected = House; Armada = Trance (the 10-release API sample had said House); Mute = Synth-pop; Warp = IDM; Kompakt = Tech House/Techno; Shall Not Fade = House/Deep House/Techno/Breaks; Columbia = a real mix. Judged by me against our bios, not by ear.
- Real file + artist rosters I know (matcher end to end): Hospital, Critical, RAM, Kompakt, Defected, Mute, !K7, Warp found with the right styles; Columbia ambiguous (correct); unrelated-artist Hospital and a made-up label gave nothing.
- **Dump release counts are lower than the website's** (Hospital 1,442 vs 1,653 from the API; Ninja Tune 4,399 vs 8,361). Probably the site also counts releases where the label is only a pressing/distribution company. Not checked. Style proportions look right either way.
- **Not tested on Crate's real label list**, only on rosters I typed. The live dry run is the first real test.

## How to run it on the server (nothing live changes until `--write` on the live file)
1. Get the data (branch `claude/label-styles-data-2026-11`, file `labelstyle_data/labels_agg.jsonl.gz`, 51.8 MB; never touches the live checkout): `git fetch origin claude/label-styles-data-2026-11 && mkdir -p ~/ls && git archive FETCH_HEAD labelstyle_data | tar -x -C ~/ls`, then compare `sha256sum` with `labelstyle_data/CHECKSUMS.txt`.
2. After this code is on `main` and pulled: copy the database (`VACUUM INTO '/root/crate-copy.sqlite'`), then `CRATE_DB_PATH=/root/crate-copy.sqlite npm run labelstyle -- ~/ls/labelstyle_data/labels_agg.jsonl.gz` (dry run). Read the "NOT matched" list: a wrong 'none' is a missed label, a wrong 'found' would be worse.
3. `--write` on the COPY, then on the live file. Undo: `DELETE FROM label_style` (only this table is written).

## First real dry run (Mahta, on a copy of the live database, 2026-11-19)
- 5,494 labels with 3+ playable tracks; 477,800 Discogs labels read, 0 unreadable; 10,056 Discogs labels had a name matching one of ours.
- **found 2,936 (53%), no match 2,509, ambiguous 49.** By size: 3-9 tracks 1,618 of 3,341 found; 10-49 tracks 1,134 of 1,921; 50+ tracks 184 of 232. 71 found labels have no style passing the floor.
- First style across found labels: Techno 613, House 344, Drum n Bass 228, Tech House 203, Deep House 159, Electro 93, Dubstep 76, Trance 61, Progressive House 56, Ambient 50.
- The 12 biggest found labels all read right (Hospital, Warp, RAM, Critical, Kompakt, Defected, Ninja Tune, Mute, Shogun, Armada = Trance on top, !K7, Out of Line).
- Random sample of 15: none wrong that could be found (checked against Discogs' own entries). 7 of the 15 were matched on a single shared artist; the output did not show who, so the **follow-up adds the shared artist's name and release count to every line**, plus a "weakest found" list (single-artist matches, thinnest first) and, for big Crate rosters left unmatched, the nearest Discogs labels' commonest artists.
- Why labels were not matched (from the biggest unmatched): corporate or Deezer-only names that Discogs does not have as such (EMI, BMG Rights Management (UK) Ltd., Universal-Island Records Ltd., "Armada Music Albums", "Planeta Payner by Yellowcake Music Group", High Vibe Records); and **spelling differences** (Soma Records in Crate is "Soma Quality Recordings" on Discogs; the Discogs entries literally named "Soma" are a polka label and others). An artist-first fallback (match on shared artists when the name does not match, for big rosters) would recover some; not built.

## Second real dry run (2026-11-20) and what it led to
- Same numbers (found 2,938 of 5,496; none 2,509; ambiguous 49) with the shared artists now printed. **947 labels rest on a single shared artist.** The 15 thinnest, read by hand: 11 right or very plausible, 3 harmless (no style passes the floor), 2 uncertain (The Archivist / Grief, DifferentSound / "Flits (4)": one artist on one release each). Nothing clearly wrong.
- Why that led to the confidence tag above instead of a stricter rule: a stricter rule (2+ artists) would have dropped about a third of the found labels, most of them right.
- Unmatched big labels, now explained by the printed evidence: Soma Records is "Soma Quality Recordings" on Discogs (the Discogs entries named "Soma" are polka/samba labels); R&S Records is "R & S Records" there (spelling fix above); EMI / Parlophone (France) / Armada Music Albums / High Vibe Records / ATH are corporate or Deezer-only names. An **artist-first fallback** (match on shared artists when no name matches, for big rosters) would recover the Soma kind; not built.

## Not done / next
- Nothing shows the styles yet. Next UI step (list row line, search, tempo + style chips, sort) is a separate brief. Discogs asks for attribution when its data is shown; CC0 does not require it, but a small "Data from Discogs" line is courteous.
- **Artist styles: the data is made, the matching is not built.** `scripts/discogs_aggregate_artists.py` (9 min) gave 317,827 electronic artists (3+ electronic releases) with their commonest styles: file `labelstyle_data/artists_agg.jsonl.gz` (9.2 MB) on the data branch. Same count control (19,575,942 releases read, equals the label pass). Known-answer check on 12 artists: Calibre, High Contrast, Kasra, Andy C = Drum n Bass; Skream = Dubstep; Richie Hawtin = Techno; Gui Boratto = Tech House; Aphex Twin and Autechre = IDM; Burial = UK Garage/Ambient/Dubstep; Wolfgang Voigt = Techno/Minimal/Ambient. **Names are not unique on Discogs**, and the file holds no labels per artist, so a rule for namesakes is still needed before this is matched to Crate's artists (idea: accept a name only when one Discogs artist has it, or when the artist's labels in Crate match). 813,065 electronic artists exist in total; 3+ releases was the cut to keep the file small.
- Sublabel / parent-label map from the labels file (Planet E has 5 sublabels).
- Pool growth seeded from Discogs labels and artists (needs a brief: 61% of 150 sampled artists from random electronic labels have a same-named Deezer artist, most with under 1,000 fans; only ~40% of what growth stores becomes playable).
- The dump contains pseudo-labels "Not On Label (X Self-released)": skip them for any seeding.
