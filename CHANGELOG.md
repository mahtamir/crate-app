# Changelog

Plain-language log of what changed, when, and why. Newest first.

---

## 2026-10-07

- **Fixed:** (spotted by Rafan) the intro/drop/outro timings on a preview didn't add up. Play was running the clip out of order — loudest stretch first, then back to the start — and on a clip with no real internal shape the split points were near-arbitrary. Previews now play the 30 seconds straight through, and a clip with no real drop in it offers one "Full clip" button instead of three sections that aren't there.
- **Improved:** tracks whose genre says they aren't club music — pop, rock, metal, jazz, rap, R&B — no longer come back as matches. Untagged tracks are left alone, and a title marking a club version (Original Mix, Club Mix, Remix, Rework) overrides the tag.
- **Added:** 2,529 tracks that had no preview clip were unlocked, so matching can reach them. The library is at 45,062 tracks.

## 2026-10-06

- **Added:** typing just an artist name now lists their whole catalogue instead of a handful of tracks, with sorting (popular / newest / by album) and a play button on every row so a clip can be heard before digging from it.
- **Improved:** the two thumbs on a match are now a bookmark (save) and a flag (not a match). Flagging asks what was off — tempo, vibe, genre/scene or other — and those reasons are what matching gets tuned from.
- **Fixed:** the browser Back button went to the home screen from anywhere inside a dig. It now steps back through each search you came from.
- **Fixed:** (spotted by Himan) COPY did nothing on a laptop when a track was opened full-screen — the drag-to-close area was swallowing the click. Also added a close button and Esc to that screen.
- **Fixed:** a live version or remaster of the track you searched could come back as a match for itself.
- **Improved:** the same-label bonus no longer fires for the artist you searched, so a label lifts other artists rather than more of the same one.
- **Improved:** pool growth now takes ~3x more tracks per artist, which reaches the slower and stranger album tracks instead of only each artist's club hits.

## 2026-09-28

- **Fixed:** matches with no playable audio preview no longer show up in results. Every track you see now actually has something to listen to.
- **Fixed:** instrumental tracks were surfacing vocal-heavy matches near the top of the list. Songs are now compared on whether they have vocals too, not just tempo/key/energy — the vibe match is a lot tighter now.
- **Fixed:** two separate causes of previews sometimes playing with no sound — one where the audio server wasn't handling how Safari loads audio, and one specific to iPhones with the silent switch on.
- **Fixed:** the beta-pass login could wrongly reject your own correct pass after a few tries in a row (an overly strict anti-guessing limiter was the cause). A correct pass now always works.

## 2026-09-27

- **Added:** a short 4-6 digit pass system — after joining once, testers can get back into the app on any browser or phone using just their pass, instead of retyping the full invite link/code every time.
- **Fixed:** opening an invite link inside Telegram (or another chat app) and then again in Safari/Chrome could lock someone out of their own code. Re-entering the same code now always lets you back in.
- **Added:** ability to delete old test/spent invite codes from the admin dashboard.
- **Fixed:** shared invite links now show a proper preview card (banner + your invite code) when pasted into Telegram or other chat apps, instead of a blank/generic one.
- **Fixed:** the site could get stuck showing an old, outdated version after a deploy, because browsers were caching the main page. Every deploy now shows up immediately for everyone.
- **Fixed:** the admin dashboard was very hard to use on mobile — rows were too wide, copy/share buttons were unreachable. Rewritten as compact, mobile-friendly rows.
- **Fixed:** a new invite redemption could inherit saved tracks left behind by a previous person on the same shared browser.
- **Fixed:** clearing a search left stale results on screen instead of returning to the start screen.

---

*This file starts here — earlier work isn't backfilled, but everything from now on gets logged.*
