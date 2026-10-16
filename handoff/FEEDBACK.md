# FEEDBACK — what Mahta told me

Written 2026-10-11. Her direction, her corrections, and the things she asked me to start or stop
doing. If something is here, do not make me re-learn it.

---

## How to work with her

The full version is `learner.md` at the project root — **read that first.** The short version:

- **Short. One screen max.** If there is more, give the first part and ask.
- **One sentence on why, then the steps.** Numbered, one at a time. If a step needs her action, stop
  and wait.
- **No jargon.** Explain any technical word in plain language **every time**, even if it was
  explained before.
- **Compare to design tools** (Figma pages, layers, components, variables) when it helps. A small
  example beats a long explanation.
- **No sugar-coating.** Say plainly when something is wrong, risky, or a bad idea.
- **Facts, not guesses.** Say "I checked" or "I haven't checked" explicitly. Never present a guess
  as a fact.
- **Be a partner.** Give a clear recommendation, then let her decide. She wants to understand enough
  to make the decision herself.
- **Always:** show her how to check it worked, tell her how to undo it, and end with the next step.
  Not knowing what to do next is her biggest frustration.
- **Don't change things she didn't ask for.** Stay in scope and say what was touched.
- She has **ADHD**. Long answers and many steps at once make her lose the thread.
- She has **never written code.** She works in Figma, Claude chat, Claude Design and Claude Code.

**Things she has said she doesn't know yet and wants explained when they come up:** CSS vs
JavaScript, localhost vs the live site, frameworks, MCP / connectors, mods.

---

## Product direction she has given

### On matching
- **No silent changes to matching.** Anything that changes what testers see ships behind a visible
  control, defaulting to current behaviour. *"we cant change the matching much coz it makes users
  drop."*
- **Brief her before changing matching logic.** Always.
- She wants to understand the trade-off before deciding, not be told the decision.

### On the library
- **Grow the pool from her users' searches.** *"i want the pool gets bigger by my users searches,
  whatever they do, artists i send etc.. i dont wanna be biased and remove everything without
  knowing. we need to have a solid approach."*
- **Prefers organic growth over pushed growth.** *"i mostly rather expanding pool by my users
  searches... we might be able to make the grow more organic rather than pushed."*
- **Agreed:** grow from saved tracks, copied tracks, and Spotify click-throughs.
- **Default should favour smaller artists.** *"i prefer the default be emerging an underground
  first."*

### On genre and what Crate is for
- **Crate is not a techno tool.** *"im not only look for techno, i want acid funk and more many not
  only and only techno so consider."*
- **Underground comes first, even when it isn't dance music.** *"club music is a thing but
  underground music and artists is num1 even if it's not dance music and it's a dar wave or minimal
  etc."* This is the reason the genre guard keeps ambient, IDM, darkwave, EBM, industrial and
  downtempo, and always keeps untagged tracks.
- She is **cautious about the guard removing things wrongly**: *"we are not sure of all tags and data
  we gather currently so i think it might remove stuff that are wrong maybe."* She then audited the
  removals herself and kept the guard.

### On the first page
- She spotted the contradiction herself: Crate tells people not to search by genre, then offers
  genre-shaped suggestions on the first page.
- **Labels belong on the first page.** From Kave: *"it will be nice if u add labels in first page, we
  mostly dig by label and artist more than songs."*
- She wants help for testers who **don't know what to search** and just want to try it.

---

## Corrections she made to me

1. **Genre of the labels.** I called Trommel and TSOL techno. *"yes trommel and tsol are mostly acid
   not techno, u realised?"* — she was right.
2. **Don't propose matching changes as if they were decided.** She pushed back on me describing a
   matching change without being clear it needed her go-ahead: *"didnt get what u offering here This
   is matching logic, so I won't touch it without your go-ahead..."*
3. **Be precise about BPM.** *"about wrong bpm, earlier u said we are not wrong just different
   showing, so are we wrong in bpm now??? its important be preciese."* She caught me being loose with
   an important claim. The honest answer is that it is **unverified** — see QUEUE item 7.
4. **Explain what a thing is for before building it.** *"what u mean fill artist tages from
   musicbrainz? whats that for?"* and *"still i dont get it, if we do this musicbrainz thing, what
   gonna happen, what that for?"* — I started work without making the purpose plain.
5. **Help her decide, don't just present options.** *"why turn off? u suggest?? im not a techncal
   person u should help me decide."*
6. **Keep changelog entries short.** First attempt: *"too long."* Then she asked for Rafan to be
   credited *"specifcally and yet so brief short giving him credit."* Her voice is Gen Z, modern,
   brief, direct, with emoji.
7. **Explain things she flagged as unclear.** *"what u mean?? we changed what? what the guard
   does??"* and *"didnt get the number 2 worry."* When she says she doesn't get something, the
   explanation was bad — rewrite it, don't repeat it.

---

## Where I was wrong, and she should not have to catch it again

- **Three wrong time estimates** for the MusicBrainz fetch (28 minutes → "no estimate" → the real
  213 minutes). Don't give an estimate without the arithmetic.
- **Told her `seeds.txt` would count down.** It never shrinks.
- **Predicted the bad 100Hz matches were an instrumentalness problem.** The data showed 0.76–0.97
  agreement. I was wrong; the cause is the commercial content in the pool.
- **Marked Overseer as "should be blocked".** Overseer is big beat. The guard was right, I was wrong.
- **Raised the fan-count filter as a significant risk** without measuring it. It affects 16 tracks
  out of 47,136.

She responded well to each of these being stated plainly. **An honest "I was wrong" is what she
wants.** Hedging is worse than being wrong.

---

## Testers and their feedback

- **Rafan** — found the preview intro/drop timings didn't add up. Credited by name in the app's
  What's New feed at Mahta's request.
- **Himan** — found that Copy on the track screen did nothing with a mouse on desktop. Credited.
- **Kave** — power user. Two pieces of feedback:
  1. *"a few days ago there were more diversity and matching and past days it has been less."*
     Reported twice, on two different occasions. **The cause has never been established.** Mahta
     said she texted him for more detail and would report back. **This is still open and she is
     waiting on his answer.**
  2. Labels on the first page (above).
- **Mahta's own live testing** found the Substaat picker bug and the 100Hz bad-match problem.

---

## One thing she asked for that was never answered

She asked **twice** whether MusicBrainz could give us **label** data as well as artist tags:
*"how about musicbrainz for label and artist tags? are we doing it?"* Only artist tags were built.
Whether MusicBrainz has usable label information for underground releases is **unchecked.** She
deserves a real answer.

---

## 2026-10-15 — Mahta's verdict on matching, by ear

**The numbers agree, the music does not.** She searched Ignez - Euphoria, Fred again.. - iluv u and
Finit (Andy Bros remix), saw page 1 full of 10.0 and 9.8, and listened:

- *"yes key and bpm match but songs vibes not match at all. so i cant believe what this scores
  telling me, they not the same or related for me."*
- Fred again.. returned **drum & bass**: *"drum and base for fred again? not a match."*
- She is also receiving tester feedback over the past few days of **no diversity** and **unrelated
  matches**. Her own guesses, not checked: growth, or a genre bias coming from what testers search.

What `npm run explain` showed for Ignez (live, 2026-10-15): bpm 1.00 and key 1.00 on 10 of the top
12, every other dimension 0.80-1.00. **A 10 means "identical on every number Crate has", and Crate's
numbers cannot hear vibe.** This is the same finding as AUDIT-RESULTS Question 1, now confirmed by
her ear on real searches.

**Her direction:** a good matching system matters more than anything else right now. She does not
want matching changed in passing - she is starting a **dedicated session** to read the whole engine,
find what is not working and why, and bring back a plan and map for updating and maintaining the
"matching brain". The brief is in `handoff/NEXT-SESSION.md`.

**On the waveform (same session):** keep the waveform exactly as it is - *"they should stay to show
density and loudness in a glance ... just the tap part"*. Tap, not drag. No section buttons, no
labels like drop/outro. She wants a quiet hint that it is tappable, not a loud one.

**On testing before deploy:** she wants to see a change herself before testers do. A second copy on
the server's port 3001 worked well for that (see STATE.md section 1).

## 2026-10-16 — the matching session

- **Direction:** *"if its gonna make the matching better. same scene. no overcomplicating, scalable code,
  write everything make sure u fully confident then touch the code."* Small changes, measured first, and
  written into `handoff/` the same day.
- **She checks the server before anything else** - and wants to be led: one command at a time, what to
  look for in the output, where we are in the plan.
- **She caught a hedge.** After the label-lift run showed 22 of 30 pages changed, the session called it
  "worse than it is" because most promotions landed at #11-16. She questioned it; the tool only sees
  tracks crossing the page-one boundary, so that softening had no basis. **Don't soften a finding the
  measurement doesn't soften.**
- Two of her three bad seeds (Fred again.. - iluv u, Finit / Andy Bros remix) **are not in the library**
  under those names - see `AUDIT-RESULTS.md`.
