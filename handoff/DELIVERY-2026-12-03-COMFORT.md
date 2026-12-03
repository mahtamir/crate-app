# Delivery note - 2026-12-03: comfort mode (bigger text, bigger tap targets), Round 1

**Status: built, OFF by default (`CRATE_COMFORT`), not live. With the switch off nothing changes for testers.** Branch `claude/switches-clean`.

## Why
Mahta: text, sizes and paddings are too small and hard to tap on a phone. Audit: sizes are hard-coded in ~548 places (23 distinct values), ~74% of text is 12px or smaller, many tap targets are 28-36px.

## How it works
- `CRATE_COMFORT=1` on the server -> `/api/ui-config` says `comfort:true` -> the app puts the class `comfort` on `<html>` (and remembers it in localStorage `crate.comfort.v1` so there is no flash of old sizes; the server's answer still decides each open).
- `src/index.css` defines a Tailwind variant `comfort:`. Every class that changes has a twin next to it, e.g. `text-[10.5px] comfort:text-[12px]`, `h-7 comfort:h-11`. No `comfort` class on the page = the twins do nothing = identical to before.
- Rules: text never under 12px except tiny uppercase captions (11px); body 14px; titles 16px; every tappable thing at least 44px tall with at least 8px between neighbours. Text mapping: <=9.5 -> 11, 10-11.5 -> 12, 12-13.5 -> 14, 14-15 -> 16, 16+ unchanged.
- Where bigger text would squeeze the song title, the layout changes only in comfort mode: a match card's BPM / key / match score drop to their own line under the title; the filter tabs stack label over value; the sound panel's bars drop under their label and value.

## Round 1 covered (24 files)
Top bar and tabs, filter bar, home, match cards, searched-track header, track page and mini player, Saved and playlists, sign-in, "which did you mean" picker, label door, tags, shared buttons (copy / save / not-a-match), artist and label links.
**Not touched (Round 2):** onboarding, label and artist pages, label browser, What's new, invite screens, admin dashboard (admin-only, excluded on purpose).

## Checked
- Typecheck and build pass.
- Browser at 390px against the real server with made-up tracks (search answered with a fixed fake list), switch off vs on, five screens (home, results, track page, Saved, Playlists): buttons/links smaller than 44px: **off 7/24/30/27/9 -> on 0/0/0/0/0**; no sideways overflow in either. The "off" run is the known-answer control (it must report many small ones, and does).
- **Not checked:** `CRATE_HIDE_SCORES` layout (match card with scores hidden), a phone narrower than 390px, a real phone, the sign-in screens in a browser, the label/artist pages (Round 2). Text sizes were set by rule, not measured per element in the browser.

## Try it
Add `CRATE_COMFORT=1` to the test copy's environment next to `CRATE_PLAYLISTS=1`, restart it, and compare with the live address (old look). Undo: remove the variable and restart.
