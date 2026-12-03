# Delivery note - 2026-12-03: comfort mode (bigger text, bigger tap targets), Round 1

**Status: built, OFF by default (`CRATE_COMFORT`), not live. With the switch off nothing changes for testers.** Branch `claude/switches-clean`.

## Why
Mahta: text, sizes and paddings are too small and hard to tap on a phone. Audit: sizes are hard-coded in ~548 places (23 distinct values), ~74% of text is 12px or smaller, many tap targets are 28-36px.

## How it works
- `CRATE_COMFORT=1` on the server -> `/api/ui-config` says `comfort:true` -> the app puts the class `comfort` on `<html>` (and remembers it in localStorage `crate.comfort.v1` so there is no flash of old sizes; the server's answer still decides each open).
- `src/index.css` defines a Tailwind variant `comfort:`. Every class that changes has a twin next to it, e.g. `text-[10.5px] comfort:text-[12px]`, `h-7 comfort:h-11`. No `comfort` class on the page = the twins do nothing = identical to before.
- Rules (middle setting, after Mahta found the first version too big): text one half-step up from today (small captions 10.5-11.5px, small text 12px, body 13-14px, titles 15px); every tappable thing at least 40px tall (the first version used 44px and made cards messy). Original-to-comfort map: <=9.5 -> 10.5, 10-10.5 -> 11.5, 11-11.5 -> 12, 12-12.5 -> 13, 13-13.5 -> 14, 14+ -> 15.
- Where bigger text would squeeze the song title, the layout changes only in comfort mode: the match score on a card becomes a small column like BPM and key (value on top, "MATCH" under it); the filter tabs stack label over value; the sound panel bars drop under their label and value.

## Round 1 covered (24 files)
Top bar and tabs, filter bar, home, match cards, searched-track header, track page and mini player, Saved and playlists, sign-in, "which did you mean" picker, label door, tags, shared buttons (copy / save / not-a-match), artist and label links.
**Not touched (Round 2):** onboarding, label and artist pages, label browser, What's new, invite screens, admin dashboard (admin-only, excluded on purpose).

## Checked
- Typecheck and build pass.
- Browser at 390px against the real server with made-up tracks (search answered with a fixed fake list), switch off vs on, five screens (home, results, track page, Saved, Playlists): buttons/links smaller than 40px (measured at the 44px first version: off 7/24/30/27/9 -> on 0; re-measured at 40px after the middle setting: on 0 on all five); no sideways overflow in either. The "off" run is the known-answer control (it must report many small ones, and does).
- **Not checked:** `CRATE_HIDE_SCORES` layout (match card with scores hidden), a phone narrower than 390px, a real phone, the sign-in screens in a browser, the label/artist pages (Round 2). Text sizes were set by rule, not measured per element in the browser.

## Try it
Add `CRATE_COMFORT=1` to the test copy's environment next to `CRATE_PLAYLISTS=1`, restart it, and compare with the live address (old look). Undo: remove the variable and restart.

## Added after the second phone test (Mahta)
- The test copy must run with the SAME flags as live (notably `CRATE_HIDE_SCORES=1`); a test copy without it shows the Match score box that live does not. Check live with `pm2 env 0 | grep -oE "CRATE_[A-Z_]+=1"`. The card layout with scores hidden is now checked in a browser (390px): BPM / key under the title, label on the right, copy at the bottom left, save and flag at the bottom right.
- **Copy, save and not-a-match are 36 px in comfort mode** (copy 76x36, save and flag 36x36; off they stay 74x28 and 28x28). Measured in a 390px browser on a match card and on the searched-track card; the off server was the control. Chosen by Mahta as the middle between the old small size and the first big (40 px) version.
- The copy button next to the searched track (the "chip" variant) now has the same size, corners, border and text as the copy button on the cards (comfort mode only).
- Saved rows and playlist rows show tempo and key as one line under the artist in comfort mode, so the title keeps its width next to the drag handle.
- **The searched track is drawn as the same card a match is** (comfort mode only; off, it is still the old reference header): cover with play, title, artist, BPM and key (label on the right), the waveform, Copy, and Save. It has a "Your Search / Reference Point" banner on top and NO not-a-match flag. Built by giving `TrackCard` a `seed` prop (`src/components/TrackCard.tsx`); `DiggingRadar` picks it when comfort is on. It saves under the track's real library id (not the `seed-track-reference` stand-in), plays and seeks through the same handlers as any card. Checked in a browser with made-up data (banner, title/BPM/key, save, no flag, a real match card in the same list does have the flag, save stores `db-777`, off still shows the old header). **Not checked:** playing the seed from the card with real audio, and the real waveform (the test tracks have no preview clip).
