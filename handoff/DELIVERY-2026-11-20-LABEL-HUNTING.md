# Delivery note - 2026-11-20: the new Label Hunting list

**Status: built and tested, OFF by default (`CRATE_LABEL_BROWSER`), not live. Nothing changes for testers until that switch is set.**

## What it is
The home "Label Hunting" door opens a list. With the switch on it becomes: a search box, one row of **style chips** (with label counts), and every label showing its **styles** (up to 3), **home country** (when clear) and **how many artists Crate holds** on it. Tapping a label opens its page, as before. Design agreed with Mahta 2026-11-20 (previews: country filter dropped, play button dropped, country kept as text on each row).

## Switches (both default off)
- `CRATE_LABEL_BROWSER=1` - `/api/labels` answers with the whole list and the door draws the new screen. Off: the old top-60 answer and the old list, byte for byte.
- `CRATE_LABEL_STYLE_WEAK=1` - also show styles for WEAK matches. Default: only STRONG matches show styles/country (a doubtful match gives a doubtful country too).
- Needs `CRATE_NEW_HOME=1` and `CRATE_LABEL_PAGES=1` (already on live) because the door lives there.

## Behaviour decisions (defaults I chose; each is one line to change)
- **Default list = only labels whose style is known**, with a switch "Only labels with a style (N of M)". Why: sorted by artist count, the top of the unfiltered list is corporate or Deezer-only labels (from the real dry run: Armada Music Albums 226 artists, EMI 126, High Vibe Records 92, Parlophone (France) 64). If no style is known at all, everything is shown.
- **Search covers every label** by name or by style (ignores the switch) and is accent-blind (`rodhad` finds Rødhåd; found and fixed by a test: the app's name rule did not know ø, æ, ß...).
- **A style chip keeps labels that show that style among their top 3**, not only the first. Chip counts are over all labels, not the current filter.
- Chips: styles shown on at least 5 labels, at most 30. Sort: most artists (default) or A-Z. The list draws 60 rows at a time and loads more as you scroll.
- Labels with 3+ playable tracks only (5,496 on 2026-11-20).

## Data it needs (all via `npm run labelstyle`, which writes only `label_style`)
`label_style` (styles, confidence, now also `country`) must be written on the live database. Without it the list still works: every label shows with no tags and no country.
- Country: Discogs has no home-country field. `scripts/discogs_aggregate_countries.py` counts the country printed on each label's releases (file `labelstyle_data/label_countries.jsonl.gz`, 4.7 MB, on the data branch). `pickCountry` shows the commonest country only when it is a real country (not Europe/Worldwide/...), named by at least 3 releases, and at least half of them or twice the runner-up.
- **Accuracy**: the commonest release country matched the true home on **16 of 16** labels with a known home (Hospital, Warp, Ninja Tune, Critical, Defected, Mute, Armada, Shogun, Kompakt, RAM, Out of Line, !K7, Shall Not Fade, XL, Rush Hour, plus Columbia = US). Across the file ~85% of labels have a clear country (top country on 70%+ of releases), the rest show none. Release countries can differ from a label's home (pressing, distribution): a derived guide, not a fact from Discogs.

## Checks run
- `scripts/labelbrowsetest.ts`: 34 known-answer checks (country rule on real numbers, strong/weak hiding, chips, cache, database glue, search/filter/sort). `labelstyletest` (41) and `labelinfotest` pass. `npx tsc --noEmit` and `npm run build` pass.
- End to end on a throwaway database with the real 477,800-label file and the real country file: Hospital/Mute/RAM = United Kingdom, Kompakt = Germany, R&S Records = Belgium; a weak match shows nothing.
- Screen driven in a real browser (390 px wide): opens, a style chip filters, search by style works, switching the filter off adds the unstyled labels, tapping a label closes the modal. The screenshots used a DEMO payload built by the real list code (sample artist counts except where Crate's real counts were known).
- **Not run**: the screen against the real live data, and real-data artist counts for famous labels (they come from the database at request time).

## Turn it on (on the server)
1. Merge, `git pull origin main`.
2. Get the data (branch `claude/label-styles-data-2026-11`: `labels_agg.jsonl.gz`, `label_countries.jsonl.gz`), check the checksums.
3. Dry run on a COPY: `CRATE_DB_PATH=/root/crate-copy.sqlite npm run labelstyle -- ~/ls/labelstyle_data/labels_agg.jsonl.gz --countries ~/ls/labelstyle_data/label_countries.jsonl.gz`, then `--write` on the copy, then on the live file.
4. Add `CRATE_LABEL_BROWSER=1` to `~/Crate/.env` and `npm run build && pm2 restart crate --update-env`.
5. Open Label Hunting. The list is cached in memory for 10 minutes.

## Undo
Remove `CRATE_LABEL_BROWSER=1` (or set it to anything else) and restart: the old list is back. `DELETE FROM label_style` removes the saved styles.

## Not done / next
- Label page: show the label's styles and country there too (the data is the same row).
- A "style unknown" chip, a seen-marks/trail, "next up" (earlier ideas, not requested).
- Artist styles are still a file only (names are not unique; needs its own rule).

## Addendum 2026-11-21: one profile page for every label
- The label page (`LabelSheet`) now shows the label's **styles** (Discogs, specific: Drum n Bass, Dub Techno) in place of Deezer's coarse genre tags when it has them, plus "Styles from Discogs", and the **country** on the place line when there is no hand-written/MusicBrainz place. Without Discogs data it shows exactly what it did before. Same switch: `CRATE_LABEL_BROWSER=1` (the list and the page cannot disagree: both use `styleForDisplay` in `engine/labelBrowse.ts`, strong matches only).
- **Every label name opens the same page** (`openLabelPage` in `src/lib/browse.ts`): the track card, the full-screen player, the seed header, the artist page's label chips, the Label Hunting list, and now also the label shown under each of an artist's tracks (it was plain text; it is now a sibling link of the track button, not nested inside it).
- Still not tappable by design: the label inside the admin dashboard's invite-code table (not a record label).
- Checks: `labelbrowsetest` (37), `tsc`, build. The label page was rendered in a browser with and without Discogs styles (demo data).
