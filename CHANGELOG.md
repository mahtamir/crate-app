# Changelog

Plain-language log of what changed, when, and why. Newest first.

---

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
