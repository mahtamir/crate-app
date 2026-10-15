# POOL TARGETS — labels to dig for artists in

Written 2026-10-12, for curating what goes into the pool. **Mahta picks the artists; this is only a
map of where to look.**

---

## Read this before using the list

**These label names come from my own knowledge, not from a measurement and not from the live
database.** Labels fold, change hands and change direction, and some of what is below may be years
out of date. **Verify each one on Bandcamp or Discogs before adding anything**, and if a label turns
out to be dead or to have drifted, cross it off here.

**BPM ranges are typical, not strict.** They are there to help aim at the thin shelves, not to
exclude a record.

**Confidence** is my own, stated per block so a wrong name costs minutes rather than an afternoon:
**high** = I am confident the label exists and roughly what it releases · **medium** = fairly sure,
check the current direction · **low** = treat as a lead to verify, not a fact.

**The one hard rule:** a label name in this file is worth nothing until its artists are on Deezer
with preview clips. **A track with no 30-second clip can never be returned as a match.** Roughly 40%
of what growth stores ends up playable, so judge every batch by `npm run arrivals` and its playable
count, never by rows added.

---

## VERIFIED 2026-10-12 — three of the seven names Mahta and Kave used are not labels

Checked by web search rather than from memory, after Mahta rightly pushed back on a list of hedged
guesses. **This block is fact; the rest of this file is still unverified.**

| name | what it actually is |
|---|---|
| **Trommel** | **An online electronic music magazine** (trommelmusic.com) — "a media platform and online electronic music magazine focusing on events, music and producers from the underground scene". **Not a label.** It will always return 0 tracks. It is where you *find* artists, not a catalogue to import. There is separately an *artist* called Trommel (released "Hiatus" on Sungate, 2018). |
| **TSOL** | **Not a separate label — a compilation series on Limousine Dream.** TSOL = "The Sound Of Limo". So the 10 Limousine Dream tracks already in the pool *are* the TSOL material. Discogs lists TSOL LP1 (2021, triple vinyl) under Limousine Dream, styled house / tech house / breakbeat / downtempo / minimal — **not acid techno.** |
| **Soundbots** | **Could not be found.** No label of that name surfaced. Likely a misspelling, or too small to be indexed. Mahta needs to check where she got the name. |
| **Príncipe (Príncipe Discos)** | **Verified real and active** — Lisbon, founded 2011 with Marfox's first EP, celebrating its 15th anniversary in 2026. Batida / Afro-Portuguese club. Bandcamp: principediscos.bandcamp.com. |

**So the earlier conclusion ("the front-page label idea is blocked by inventory") was right, but the
reason was partly different: two of those names were never labels with catalogues to import.**

**Everything below this line is still from memory and still needs the same treatment.** Verify a
block before working it, not the whole file at once.

---

## Where the pool actually needs filling

Tempo shelves, **measured on the server 2026-10-11** (a day old, not re-checked):

| band | share of playable | what to do |
|---|---|---|
| under 100 | 11.1% | **add** — downtempo, dub, funk, reissues, trip-hop |
| **100–115** | **8.6%** — the thinnest, and unmoved for nine days | **add hardest.** Electro, dark wave, dub techno, batida, broken beat |
| 115–135 | **47.2% — half the library** | **do not add volume here.** Only add for *flavour* it lacks: acid, EBM, minimal, hypnotic |
| 135–150 | 17.2% | already heavy with drum & bass. **Psytrance adds a different flavour at the same tempo** |
| over 150 | 15.9% | jungle and D&B already well covered by Hospital, RAM, Shogun, Critical (855 tracks) |

**And measured today:** the biggest labels in the pool are drum & bass, commercial dance (Armada,
Anjunadeep, Toolroom, Defected), majors (EMI, Columbia, XL) and outright junk (Planeta Payner 200
tracks of chalga, GameChops 128 of video-game remixes). Kompakt, Mute, Warp, Ninja Tune, !K7 and
Drumcode are in scope and outnumbered.

**On "do we even need low BPMs" — the answer is yes, and here is why.** It is not that DJs won't
play 90 BPM; it is that the engine's tempo gate is a *percentage*, so a thin shelf is thin in both
directions. Three specific reasons low tempos earn their place:

1. **Half and double time are real and the engine already handles them** — a 70 BPM record is a 140
   BPM record at half speed. But it is *penalised* (×0.55 on the tempo score), so it ranks below a
   straight beatmatch. **Filling 100–115 directly is far better than relying on half-time to cover
   it.**
2. **Crate is explicitly not four-four only.** Downtempo, dub, trip-hop, dark wave and ambient are in
   scope by decision, and that is where opening sets and after-hours come from.
3. **The 100–115 shelf is where results are already worst** — 8.6% of playable, and the genre guard
   removes about 30% of what little is there.

---

## Acid · acid house · electro — mostly 120–140

**Confidence: high.** This is the block closest to Crate's stated core and the one Mahta has already
named labels in.

| label | country | what | BPM |
|---|---|---|---|
| **I Love Acid** | UK | acid, 303 worship — Posthuman's label | 125–140 |
| **Balkan Vinyl** | UK | acid, electro, Posthuman-adjacent | 128–140 |
| **Craigie Knowes** | Scotland | acid, electro, breaks, very curated | 125–140 |
| **Clone** | Rotterdam, NL | Dutch electro, acid — plus sublabels (Basement Series, Jack For Daze) | 125–140 |
| **Bunker Records** | The Hague, NL | raw electro, acid, uncompromising | 130–145 |
| **Pinkman** | Rotterdam, NL | acid, EBM, electro | 125–140 |
| **Mechatronica** | Berlin | electro, electro-techno | 130–140 |
| **Shipwrec** | NL | electro | 125–140 |
| **Lobster Theremin** | UK | broad: acid, electro, lo-fi house, breaks | 120–140 |

## Techno — hypnotic, raw, minimal — mostly 115–145

**Confidence: high** except where noted. **Add for flavour, not volume** — 115–135 is already half
the pool.

| label | country | what | BPM |
|---|---|---|---|
| **Semantica** | Spain | hypnotic, deep techno | 130–140 |
| **Northern Electronics** | Sweden | dark, ambient-leaning techno | 120–140 |
| **Mord** | NL | raw, stripped techno | 135–145 |
| **Token** | Belgium | precise, deep techno | 130–140 |
| **Dystopian** | Berlin | melodic-dark techno | 125–135 |
| **Avian** | UK | industrial-leaning techno | 130–140 |
| **Ostgut Ton** | Berlin | Berghain's label | 125–135 |
| **Perlon** | Berlin | minimal, microhouse — a real 115–128 filler | 118–128 |
| **Giegling** | Germany | slow, deep, hypnotic — **good for the thin shelf** | 115–125 |
| **Modal Analysis** | Greece | leftfield techno, electro | 125–140 |
| **Tripalium Corp** | France | rave, hard, acid-trance crossover *(medium)* | 140–150 |

## Dub techno · deep · slow — 115–130, **good for the thin shelf**

**Confidence: high.** This block aims straight at 100–115 and the low end of 115–135.

| label | country | what | BPM |
|---|---|---|---|
| **Echocord** | Copenhagen | dub techno, the modern home of it | 118–128 |
| **Chain Reaction / Basic Channel** | Berlin | the originals — **check Deezer presence, may be thin** | 118–130 |
| **Smallville** | Hamburg | deep house, warm | 118–125 |
| **Mule Musiq** | Japan | deep house, downtempo, leftfield | 110–125 |

## EBM · industrial · dark wave · cold wave — 100–135, **the thin shelf's best friend**

**Confidence: high.** Mahta's own words: *"underground music and artists is num1 even if it's not
dance music and it's a dark wave or minimal."* **Out of Line Music is already in the pool with 222
tracks from only 23 artists** — deep catalogues, few artists.

| label | country | what | BPM |
|---|---|---|---|
| **Cold Transmission** | Germany | dark wave, cold wave — **named in Crate's own code comments** | 100–130 |
| **Mannequin Records** | Berlin | dark wave, EBM, reissues | 110–135 |
| **Avant! Records** | Italy | post-punk, dark wave | 110–135 |
| **Dark Entries** | San Francisco | reissues, EBM, Hi-NRG, dark disco | 110–130 |
| **Fleisch** | Berlin | EBM-techno crossover | 130–140 |
| **Veyl** | Berlin | industrial, EBM *(medium)* | 125–140 |
| **X-IMG** | — | EBM, industrial techno *(medium)* | 130–145 |

## Psytrance · forest · psydub — 140–160

**Confidence: medium-high.** **Iboga is already in the pool** (106 tracks, 77 artists), so psy is
partly represented. This block adds a different flavour at 140–155 instead of more drum & bass.

| label | country | what | BPM |
|---|---|---|---|
| **Iboga Records** | Denmark | progressive psy — **already in the pool** | 138–145 |
| **Parvati Records** | Denmark | dark psy, night-time | 145–155 |
| **Zenon Records** | Australia | psydub, psy-techno, slower and stranger | 125–150 |
| **Sangoma Records** | Germany | forest psy | 148–160 |
| **Nano Records** | UK / South Africa | full-on psy | 140–148 |
| **TIP Records** | UK | Goa trance, historic | 138–148 |
| **Hadra Records** | France | psy, broad *(medium)* | 140–150 |
| **Digital Om** | India | progressive psy *(medium)* | 138–146 |

## Trance — underground revival

**Confidence: low. Treat every name here as a lead to verify.** This is the block I know least well,
and the commercial end of trance is exactly what Crate should not import. **I would do this block
last**, and only with artists you already know by ear.

| label | country | what | BPM |
|---|---|---|---|
| **Kneaded Pains** | UK | trance, hard, rave edge *(low)* | 140–150 |
| **Possession** | France | hard techno / trance crossover *(low)* | 140–155 |

## Bass · breaks · jungle — 130–175

**Confidence: medium-high.** Hospital / RAM / Shogun / Critical already give you 855 tracks of the
polished end. **These are the rougher, more curated side.**

| label | country | what | BPM |
|---|---|---|---|
| **Livity Sound** | Bristol, UK | techno/bass hybrid, polyrhythmic | 130–140 |
| **Timedance** | Bristol, UK | UK bass, broken techno | 130–140 |
| **Hessle Audio** | UK | bass, techno, leftfield | 125–140 |
| **Western Lore** | UK | jungle, breakbeat | 165–175 |
| **Rupture** | UK | jungle, pure | 170–175 |
| **Sneaker Social Club** | UK | hardcore, jungle, breaks | 155–175 |
| **Astrophonica** | UK | breaks, footwork *(medium)* | 160–175 |

## Global club — different countries, different rhythms

**Confidence: medium-high.** **This is the block that most directly answers "not just techno" and
"different cultures and countries"**, and much of it sits at 100–145, which is where the pool is
thin. It is also the least likely to overlap with anything already in the library.

| label | country | what | BPM |
|---|---|---|---|
| **Príncipe** | Lisbon, Portugal | batida, kuduro, Afro-Portuguese club — **very underground** | 130–145 |
| **Nyege Nyege Tapes** | Uganda | East African electronic, singeli, experimental | 140–180 |
| **Hakuna Kulala** | Uganda | its club-facing sister label | 140–170 |
| **TraTraTrax** | Colombia | Latin club, guaracha, tribal — **current and very good** | 130–145 |
| **NAAFI** | Mexico City | club, experimental, reggaeton-adjacent | 130–145 |
| **Svbkvlt** | Shanghai, China | experimental club | 130–150 |
| **Eastern Margins** | UK / East Asia | East Asian diaspora club | 130–150 |
| **Analog Africa** | Germany | African reissues, funk, psych — **great for under 100** | 95–120 |
| **Habibi Funk** | Berlin | Arabic funk, soul, reissues — **great for under 100** | 90–115 |
| **Awesome Tapes From Africa** | US | African cassette reissues | 100–125 |
| **Les Disques Bongo Joe** | Geneva | Anatolian psych, global, funk *(medium)* | 90–130 |
| **Akuphone** | France | Middle East and Asia reissues *(medium)* | 90–125 |

## Downtempo · leftfield · Balearic — 95–120, **straight at the thin shelf**

**Confidence: medium-high.**

| label | country | what | BPM |
|---|---|---|---|
| **Music From Memory** | Amsterdam | leftfield, Balearic, reissues | 95–120 |
| **12th Isle** | Scotland | leftfield, ambient-adjacent *(medium)* | 105–120 |
| **Bokeh Versions** | UK | dub, experimental *(medium)* | 70–140 |
| **Honest Jon's** | UK | broad, global, reissues *(medium)* | 90–130 |

## Funk · disco · edits — 110–128

**Confidence: medium.** Mahta asked for funk specifically.

| label | country | what | BPM |
|---|---|---|---|
| **Rush Hour** | Amsterdam | house, disco, reissues, broad and deep | 115–128 |
| **Razor-N-Tape** | New York | disco edits | 115–125 |
| **Soul Jazz** | UK | reissues — funk, dub, soul, broad | 90–125 |
| **Melodies International** | UK | soul and jazz reissues *(medium)* | 90–120 |

---

## Suggested order of work

Aimed at the thin shelves first, and at what the pool does **not** already have:

1. **Global club** — Príncipe, TraTraTrax, Nyege Nyege, Hakuna Kulala, NAAFI. Nothing like it in the
   pool, and it lands at 130–145 with rhythms the library has none of.
2. **EBM / dark wave** — Cold Transmission, Mannequin, Avant!, Dark Entries. Lands at 100–135, the
   thinnest shelf, and it is explicitly in Crate's scope.
3. **Acid / electro** — Trommel, I Love Acid, Clone, Bunker, Craigie Knowes, Pinkman. Closes the
   gap Mahta named (Trommel is at **zero** tracks today).
4. **Downtempo / funk / reissues** — Music From Memory, Analog Africa, Habibi Funk, Rush Hour. Fills
   under 100.
5. **Dub techno / minimal** — Echocord, Giegling, Perlon, Smallville. Adds flavour at 115–128
   without adding more generic four-four.
6. **Psy** — Parvati, Zenon, Sangoma, Nano. A different 140–155 than drum & bass.
7. **Bass / jungle** — Livity Sound, Timedance, Western Lore, Rupture. Only if the rough end is
   wanted; the polished end is already heavy.
8. **Trance** — last, and only artists known by ear. Lowest confidence block here.

## The check after every batch

```
npx tsx scripts/arrivals.ts 2
```

Read the **playable** count, not the row count, and read the `FAMOUS` and `GENRE` flags. If one add
brought in a wing of something off-topic, that is the related-artist fan-out — put
`CRATE_EXTRAS_PER_ARTIST=0` in front of the next one. **Nothing added can be undone by a switch, so
stopping early is the only brake.**

---

# BASELINE — the pool before hand-curation began

**Taken 2026-10-12 18:41 on the live server** (`npm run shape`), immediately before Mahta started
adding hand-picked artists. **This is the "before" picture for the two-day curation.** Compare
against it, don't re-derive it.

| | |
|---|---|
| tracks stored | **54,190** |
| **playable** | **48,363** (89.2%) |
| distinct artists | **1,961** |
| not playable | 5,827 — of which **864 never asked** (a real backlog, new since 10-11 when it was zero), 4,963 asked and Deezer has no clip, 0 without an ISRC |

**Tempo spread, playable only:**

| band | tracks | share |
|---|---|---|
| under 100 | 5,303 | 11.0% |
| **100–115** | **4,125** | **8.5%** ← the thin shelf, still thin |
| 115–135 | 23,137 | **47.8%** ← nearly half |
| 135–150 | 8,248 | 17.1% |
| over 150 | 7,550 | 15.6% |

**Coverage:** genre 42,968 (79.3%) · label 44,060 (81.3%) · key 54,101 (99.8%) · no key 86 (0.2%)

**Related-artist links:** 1,959 artists with playable tracks, 1,962 asked, 1,923 have links.

**Users:** 26 devices · 37 invite codes · **112 saved tracks — unchanged since 10-11**, so nobody
saved anything in a day. Worth watching.

**Measured separately the same day:** 5,681 playable by artists over 50k (11.7%) · up to 8,498
carrying a non-club genre tag (17.6%, an over-count) · 628 under 90 seconds · 97 over 15 minutes.

### Server configuration at the moment of the baseline

- `CRATE_GENRE_GUARD=1` — on, unchanged.
- **`CRATE_GROW_MAX_SEEDS=0`** — set 2026-10-12. **The nightly job now imports no new artists.** It
  still runs and still does the preview backfill, label fill and related-artist links, which is why
  it was not switched off entirely. The line was appended while `=15` was still in the file; both
  sit on their own lines and **dotenv takes the last occurrence, so `0` is the live value** —
  verified by parsing a copy of the real file, not assumed. The genre guard parsed intact.
- `CRATE_EXTRAS_PER_ARTIST` — **not** set in `.env` on purpose; it goes on each add command so the
  brake is deliberate and visible rather than silently global.

### What to compare in two days

1. **Playable tracks added** — not rows. Roughly 40% of what growth stores ends up playable.
2. **Did 100–115 move off 8.5%?** That is the shelf the curation is aimed at.
3. **Did 115–135 stay near 47.8%?** If it grew, the curation drifted back toward more of the same.
4. **Over-50k share** — it was 11.7%. Hand-picking should hold it flat or push it down.
5. **Label coverage and whether the curated labels now appear** — adding an artist does not
   guarantee the imprint lands in Deezer's label field.
