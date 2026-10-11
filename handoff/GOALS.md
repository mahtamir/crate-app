# GOALS — the bigger picture

Written 2026-10-11. The context that makes the queue make sense.

---

## What Crate is

A track-discovery and audition tool for DJs. You give it one track you already like — the **seed** —
and it returns other tracks that would mix with it: close in tempo, compatible in key, similar in
energy and feel, and ideally from the same corner of the scene.

The repo describes it as: *"Underground track discovery engine and smart audition player for DJs."*

**What it is not:** a streaming service, a genre browser, or a chart. It deliberately pushes people
away from searching by genre, because genre is the thing that makes everyone's sets sound the same.

## Who it is for

Working and bedroom DJs who dig for records. Right now: **25 real people Mahta knows personally**,
on invite codes (36 issued). Not a public launch. These are people who will tell her when it's bad,
which is the whole point of the current stage.

The named ones who give feedback: **Rafan**, **Himan**, **Kave**. Kave is the power user and his
feedback has twice been about match quality changing between nights.

## What Mahta is actually optimising for

### 1. Finding records nobody else is playing
This is the core promise. It is why the fan-count filter exists (Underground = under 5k followers,
Emerging = 5k–50k) and why she wants the **default to favour the smaller artists**. A tool that
returns Carl Cox is a tool that returns what everyone already has.

This is also why the 12% commercial share in the pool is treated as a real problem and not a nice
detail — it eats directly into the promise.

### 2. Breadth of scene, not just techno
She has been explicit and she corrected me on it: *"im not only look for techno, i want acid funk
and more many not only and only techno."* Acid, funk, dark wave, minimal, ambient, IDM — all in
scope. The test for whether a track belongs is "could a DJ use this", not "is this four-four club
music."

### 3. Not losing testers
*"we cant change the matching much coz it makes users drop."* Every change that affects what a
tester sees is a retention risk. Hence the rule: **no silent changes to matching**, everything behind
a visible control, default to current behaviour.

### 4. Honest numbers
She would rather hear "this shelf is thin and the replacements are worse" than a hedge. She audits
things herself — she ran `npm run blocked` and checked the guard's removals by hand before agreeing
to keep it. Build tools that let her check, not dashboards that reassure her.

---

## How Crate works, in plain words

1. A tester types an artist or a track. Crate finds it on **Deezer** — which gives the track's
   identity, its label, and a **30-second preview clip**.
2. **ReccoBeats** measures that clip: tempo (BPM), musical key, energy, danceability,
   instrumentalness, valence (how upbeat it sounds).
3. Crate compares those numbers against every playable track already in its library and ranks them.
4. Small bonuses lift tracks that share a **label** with the seed, share a genre, or whose artist
   Deezer lists as **related** to the seed's artist — because tempo and key alone cannot tell a
   scene apart from a coincidence.
5. The raw similarity scores sit in a narrow band, so they are stretched over 0–10 to be readable.
6. **MusicBrainz** supplies community tags per artist, which the genre guard uses to keep pop, rock
   and metal out of the results.
7. Meanwhile, in the background, the search **grows the library**: it pulls in the seed artist's
   catalogue and the catalogues of artists Deezer lists as related.

**The one constraint that shapes everything:** a track with no 30-second preview clip can never be
returned as a match. 90.7% of the library has one. Judge every growth decision by **playable** tracks
added, never by rows added — roughly 40% of what growth stores ends up playable.

---

## Where this is going

### The near-term goal
A pool deep enough that any seed a tester brings has real matches at its tempo, from its scene,
without famous records crowding the page. Two things stand in the way and both are measured:
- **12% of the playable pool is by artists over 50k followers**, and most of it arrived unasked
  through Deezer's related-artist graph.
- **The 100–115 BPM shelf is 8.6% and has not moved in nine days.** Seeds that land there get thin
  results.

### The medium-term goal
Make the digging itself feel good inside Crate — labels as entry points on the first page, playback
controls that don't make you close the modal, and some help for a tester who doesn't yet know what to
type. All of QUEUE part A.

### The idea that would change the product
Tempo matching you can **hear**: play the preview at the pitch needed to match the seed, and show
the nudge ("+3.2%") on the card. A DJ told Mahta he already does this manually in a separate app.
It is unbuilt and was explicitly brainstorm-only, but it is the first idea in this project that
would make Crate something other tools aren't.

---

## Mahta's own goals for the next three months

From `learner.md`, in her words:

- Understand what Claude is doing and why.
- Use skills and agents in her process.
- Keep one organised, consistent system across all of Eden (landing, dashboard, website).

**Note for the next session:** that third goal refers to **Shield of Eden**, a separate project of
hers — not Crate. She has design-system and handoff work going on there (responsive website, HTML
standalones for handoff). If she brings it up, it is a different codebase and this repo's rules do
not apply to it.
