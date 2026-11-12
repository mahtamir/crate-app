// Short bios for the biggest labels in the library, shown on a label's page. Written by hand from sources checked in November 2026
// (Wikipedia, the labels' own sites, Mixmag, Beatportal, Music Business Worldwide and similar). Rules for adding one:
//  - Only facts that more than one source agrees on. Where sources disagreed (an address, a founding detail, who owns what today),
//    the fact is left out rather than guessed.
//  - Short: what it is, where, since when, what it is known for. No history lessons, no adjectives that cannot be checked.
//  - Set `checked` to the month the facts were last looked at. An old bio is a bio to re-check.
// A label with no entry here simply shows no bio. Nothing is made up for it.
import { normalize } from "./normalize";

export interface LabelBio {
  /** The label as stored in the library, plus other spellings of the same label. Compared the way every name here is (case, accents and punctuation ignored). */
  names: string[];
  /** City (and country when it is not obvious). Left out when the sources did not agree or did not say. */
  where?: string;
  /** Year it started. */
  since: number;
  /** One to three short sentences. */
  about: string;
  /** YYYY-MM: when these facts were last checked. */
  checked: string;
}

export const LABEL_BIOS: LabelBio[] = [
  {
    names: ["Hospital Records", "Hospital"],
    where: "London", since: 1996, checked: "2026-11",
    about: "Drum and bass, started by Tony Colman (London Elektricity) and Chris Goss. Known for liquid funk. High Contrast is one of its big signings.",
  },
  {
    names: ["Warp Records", "Warp"],
    where: "Sheffield, then London from 2000", since: 1989, checked: "2026-11",
    about: "Started in the back room of a Sheffield record shop. Bleep techno first, then the home of Aphex Twin, Autechre, Boards of Canada and Squarepusher. Still signing: Flying Lotus, Oneohtrix Point Never.",
  },
  {
    names: ["Ninja Tune"],
    where: "London", since: 1990, checked: "2026-11",
    about: "Started by Matt Black and Jonathan More of Coldcut. Hip hop, downtempo and electronic: The Cinematic Orchestra, Amon Tobin, Bonobo, Bicep. Big Dada is its hip hop arm.",
  },
  {
    names: ["Critical Music", "Critical Recordings"],
    where: "London", since: 2002, checked: "2026-11",
    about: "Drum and bass, started by Kasra in his parents' front room in North London. First release was CRIT001. Sister label: Modulations.",
  },
  {
    names: ["Defected Records", "Defected"],
    where: "London", since: 1999, checked: "2026-11",
    about: "House music. Started by Simon Dunmore with Ministry of Sound money; the first release was Soulsearcher's \"I Can't Get Enough\". Glitterbox is its sister brand.",
  },
  {
    names: ["Mute", "Mute Records"],
    where: "London", since: 1978, checked: "2026-11",
    about: "Daniel Miller's label. Signing Depeche Mode in 1980 put it on the map. Owned by EMI from 2002, independent again in 2010; BMG bought the old catalogue in 2013.",
  },
  {
    names: ["Armada Music"],
    where: "Amsterdam", since: 2003, checked: "2026-11",
    about: "Trance label that grew into a giant: more than 25 sub-labels. Co-founded by Armin van Buuren, Maykel Piron and David Lewis. A State of Trance started here.",
  },
  {
    names: ["Shogun Audio"],
    where: "Brighton", since: 2004, checked: "2026-11",
    about: "Drum and bass, started by Friction (Ed Keeley) and K-Tee (Keir Tyrer). Sister label: Elevate Records, from 2016.",
  },
  {
    names: ["Kompakt", "Kompakt Records"],
    where: "Cologne", since: 1998, checked: "2026-11",
    about: "Techno and microhouse that grew out of a Cologne record shop (Delirium, 1993). Run by Wolfgang Voigt, Michael Mayer and Jürgen Paape. The Total compilations are the thing to know.",
  },
  {
    names: ["Columbia", "Columbia Records"],
    since: 1887, checked: "2026-11",
    about: "Major label, part of Sony Music. About as underground as a billboard. One of the oldest record brands still going (its own claim).",
  },
  {
    names: ["RAM Records", "Ram Records"],
    where: "London", since: 1992, checked: "2026-11",
    about: "Drum and bass, started by Andy C and Ant Miles in the summer of 1992. Run by Andy C and Scott Bourne; BMG invested. Chase & Status, Sub Focus and Wilkinson have all had chart singles on it.",
  },
  {
    names: ["Out of Line Music", "Out of Line"],
    where: "Berlin", since: 1995, checked: "2026-11",
    about: "German label for industrial, EBM, electro and dark rock, now leaning towards rock and metal. Combichrist, Blutengel, Lord of the Lost. Runs the Out of Line Weekender in Berlin.",
  },
  {
    names: ["!K7 Records", "!K7 Music", "!K7"],
    where: "Berlin", since: 1985, checked: "2026-11",
    about: "Started as a music-video company, named after its old Berlin address (Kaiserdamm 7). Best known for the DJ-Kicks mix series, since 1995. The label side, from 1996, does house, techno and breaks.",
  },
  {
    names: ["Shall Not Fade"],
    where: "Bristol", since: 2015, checked: "2026-11",
    about: "Started by Kieran Williams (KGW). House, techno and breaks, not drum and bass. Its sub-label Time Is Now handles the bass-heavy side.",
  },
  {
    names: ["XL Recordings", "XL"],
    where: "London", since: 1989, checked: "2026-11",
    about: "Started by Tim Palmer and Nick Halkes as part of Beggars Group; Richard Russell has run it since 1996. Adele's label.",
  },
];

const BY_NAME = new Map<string, LabelBio>();
for (const b of LABEL_BIOS) for (const n of b.names) BY_NAME.set(normalize(n), b);

/** The bio for a label as stored in the library, or null when there is none (most labels). */
export function labelBio(label: string): { where: string | null; since: number; about: string; checked: string } | null {
  const b = BY_NAME.get(normalize(label));
  return b ? { where: b.where ?? null, since: b.since, about: b.about, checked: b.checked } : null;
}
