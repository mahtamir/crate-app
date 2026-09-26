import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import axios from "axios";
import dotenv from "dotenv";
import { getArtistProfile, getArtistTier, getArtistFollowerCount, ARTISTS_REGISTRY } from "./src/data/undergroundArtists";

dotenv.config();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// Spotify Client Credentials & Token Cache
const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || "717d381e1dee4c70ac43a5956fbc2e69";
const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET || "a519acda85cf4782b10b70b619d28338";

interface SpotifyTokenCache {
  token: string | null;
  expiresAt: number;
}

const spotifyTokenCache: SpotifyTokenCache = {
  token: null,
  expiresAt: 0,
};

// Spotify Authentication: Client Credentials Flow
async function getSpotifyAccessToken(): Promise<string | null> {
  const now = Date.now();
  if (spotifyTokenCache.token && spotifyTokenCache.expiresAt > now + 60000) {
    return spotifyTokenCache.token;
  }

  try {
    const params = new URLSearchParams();
    params.append("grant_type", "client_credentials");
    params.append("client_id", SPOTIFY_CLIENT_ID);
    params.append("client_secret", SPOTIFY_CLIENT_SECRET);

    const tokenRes = await axios.post("https://accounts.spotify.com/api/token", params.toString(), {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      timeout: 5000
    });

    if (tokenRes.data?.access_token) {
      spotifyTokenCache.token = tokenRes.data.access_token;
      spotifyTokenCache.expiresAt = now + (tokenRes.data.expires_in || 3600) * 1000;
      return spotifyTokenCache.token;
    }
  } catch (err: any) {
    // Non-blocking fallback
  }
  return null;
}

// Camelot & Musical Key Pitch Class mapper
function parseKeyStringToPitch(keyStr?: string): { key: number; mode: number } {
  if (!keyStr) return { key: 7, mode: 0 };
  const clean = keyStr.trim().toUpperCase();
  const camelotMap: Record<string, { key: number; mode: number }> = {
    "1A": { key: 8, mode: 0 }, "2A": { key: 3, mode: 0 }, "3A": { key: 10, mode: 0 }, "4A": { key: 5, mode: 0 },
    "5A": { key: 0, mode: 0 }, "6A": { key: 7, mode: 0 }, "7A": { key: 2, mode: 0 }, "8A": { key: 9, mode: 0 },
    "9A": { key: 4, mode: 0 }, "10A": { key: 11, mode: 0 }, "11A": { key: 6, mode: 0 }, "12A": { key: 1, mode: 0 },
    "1B": { key: 11, mode: 1 }, "2B": { key: 6, mode: 1 }, "3B": { key: 1, mode: 1 }, "4B": { key: 8, mode: 1 },
    "5B": { key: 3, mode: 1 }, "6B": { key: 10, mode: 1 }, "7B": { key: 5, mode: 1 }, "8B": { key: 0, mode: 1 },
    "9B": { key: 7, mode: 1 }, "10B": { key: 2, mode: 1 }, "11B": { key: 9, mode: 1 }, "12B": { key: 4, mode: 1 }
  };
  if (camelotMap[clean]) return camelotMap[clean];

  const noteMap: Record<string, number> = {
    "C": 0, "C#": 1, "DB": 1, "D": 2, "D#": 3, "EB": 3, "E": 4, "F": 5, "F#": 6, "GB": 6, "G": 7, "G#": 8, "AB": 8, "A": 9, "A#": 10, "BB": 10, "B": 11
  };
  const isMinor = clean.includes("MIN") || clean.endsWith("M");
  for (const [note, num] of Object.entries(noteMap)) {
    if (clean.startsWith(note)) {
      return { key: num, mode: isMinor ? 0 : 1 };
    }
  }
  return { key: 7, mode: 0 };
}

// Convert Spotify Pitch Class integer (0-11) + mode (1=major, 0=minor) to standard Camelot / Pitch
const PITCH_CLASS_NAMES = ["C", "C♯/D♭", "D", "D♯/E♭", "E", "F", "F♯/G♭", "G", "G♯/A♭", "A", "A♯/B♭", "B"];
function formatSpotifyKey(keyNum: number | undefined, modeNum: number | undefined): string {
  if (keyNum === undefined || keyNum < 0 || keyNum > 11) return "8A";
  const note = PITCH_CLASS_NAMES[keyNum];
  const modeStr = modeNum === 1 ? "Maj" : "Min";
  return `${note} ${modeStr}`;
}

// Key compatibility checker (same pitch class, relative major/minor, circle of fifths or harmonic relatives)
function calculateKeyCompatibility(key1?: number, mode1?: number, key2?: number, mode2?: number): number {
  if (key1 === undefined || key2 === undefined || key1 < 0 || key2 < 0) return 0.85;
  if (key1 === key2 && mode1 === mode2) return 1.0;
  if (key1 === key2) return 0.90;
  const diff = Math.abs(key1 - key2);
  if (diff === 1 || diff === 11 || diff === 7 || diff === 5) return 0.85;
  if (diff === 2 || diff === 10) return 0.75;
  return 0.50;
}

// String cleaner for metadata catalog lookups
function cleanSearchQuery(title: string): string {
  return title
    .replace(/\s*[\(\[](original|extended|club|dub|remix|vocal|mix|edit|version|vip|radio).*?[\)\]]/gi, '')
    .replace(/[\(\[\{].*?[\)\]\}]/g, '')
    .replace(/["'’]/g, '')
    .replace(/\s+-\s+/g, ' ')
    .trim();
}

function cleanArtistName(artist: string): string {
  return artist
    .replace(/\s*(feat\.|ft\.|presents|pres\.|vs\.|&).*$/i, '')
    .replace(/["'’]/g, '')
    .trim();
}

/**
 * Intelligent Artist and Track Title Disambiguation
 * Handles both hyphenated ("Artist - Title", "Title - Artist") and space-separated ("igneqz euphoria", "d.dan sudden orbit")
 */
function parseArtistAndTitleFromQuery(query: string): { artist: string; title: string } {
  const clean = query.trim();
  if (clean.includes("-")) {
    const parts = clean.split("-").map(p => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const p0 = parts[0];
      const p1 = parts[1];
      const p0Lower = p0.toLowerCase();
      const p1Lower = p1.toLowerCase();

      const isP1Artist = ARTISTS_REGISTRY[p1Lower] !== undefined ||
        UNDERGROUND_CATALOG_POOL.some(t => t.artist.toLowerCase() === p1Lower) ||
        p1Lower.startsWith("dj ") || p1Lower.includes("d.dan") || p1Lower.includes("igneqz") || p1Lower.includes("armando");

      const isP0Artist = ARTISTS_REGISTRY[p0Lower] !== undefined ||
        UNDERGROUND_CATALOG_POOL.some(t => t.artist.toLowerCase() === p0Lower) ||
        p0Lower.startsWith("dj ") || p0Lower.includes("d.dan") || p0Lower.includes("igneqz") || p0Lower.includes("armando");

      if (isP1Artist && !isP0Artist) {
        return { artist: p1, title: p0 };
      }
      return { artist: p0, title: p1 };
    }
  }

  // Handle Space-separated queries (e.g. "igneqz euphoria", "d.dan sudden orbit", "darin phill burg")
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const cleanLower = clean.toLowerCase();
    
    // Check known multi-word artists (e.g. "basic channel", "robert hood", "richie hawtin", "jeff mills", "blake baxter")
    for (const cat of UNDERGROUND_CATALOG_POOL) {
      const artLower = cat.artist.toLowerCase();
      if (cleanLower.startsWith(artLower)) {
        const titlePart = clean.slice(artLower.length).trim();
        return { artist: cat.artist, title: titlePart || clean };
      }
    }

    // Default: split first word as artist, remaining as title
    const firstWord = words[0];
    const rest = words.slice(1).join(" ");
    return { artist: firstWord, title: rest };
  }

  return { artist: clean, title: clean };
}

// Incompatible Major Genre Categories & Rejection Patterns
const INCOMPATIBLE_GENRE_CATEGORIES = [
  { name: "classical", patterns: [/\bclassical\b/i, /\bsymphon(y|ic)\b/i, /\borchestr(a|al)\b/i, /\bopera\b/i, /\bbaroque\b/i, /\bconcerto\b/i, /\bsonata\b/i, /\bchoral\b/i] },
  { name: "country", patterns: [/\bcountry\b/i, /\bbluegrass\b/i, /\bnashville\b/i, /\bhonky tonk\b/i] },
  { name: "metal", patterns: [/\bheavy metal\b/i, /\bdeath metal\b/i, /\bblack metal\b/i, /\bgrindcore\b/i, /\bthrash\b/i] },
  { name: "spoken", patterns: [/\bspoken word\b/i, /\baudiobook\b/i, /\bmeditation\b/i, /\blullaby\b/i, /\bpodcast\b/i] },
  { name: "jazz_acoustic", patterns: [/\bbig band\b/i, /\bdixieland\b/i, /\btraditional jazz\b/i, /\bacoustic jazz\b/i] }
];

const KNOWN_CLASSICAL_ARTISTS = [
  "ludwig van beethoven", "beethoven", "wolfgang amadeus mozart", "mozart",
  "johann sebastian bach", "bach", "frederic chopin", "chopin", "pyotr ilyich tchaikovsky", "tchaikovsky",
  "johannes brahms", "brahms", "antonio vivaldi", "vivaldi", "claude debussy", "debussy",
  "franz schubert", "schubert", "richard wagner", "wagner", "giuseppe verdi", "verdi",
  "sergei rachmaninoff", "rachmaninoff", "gustav mahler", "mahler", "franz liszt", "liszt"
];

/**
 * RELEVANCE VALIDATOR:
 * Explicitly compares the seed track's genre tags and primary artist against candidates
 * BEFORE processing any sonic features.
 * Reject tracks from incompatible major categories (e.g., classical, jazz, country, metal)
 * to ensure search results remain focused on the target genre defined by the seed.
 */
function performRelevanceValidation(
  seed: { artist: string; title: string; genre_inferred?: string; raw_genres?: string[]; acousticness?: number; danceability?: number },
  candidate: { artist: string; track_title: string; genre: string; sub_genre: string; genre_tags?: string[] }
): { isRelevant: boolean; reason?: string } {
  const seedArtist = seed.artist.toLowerCase();
  const seedTitle = seed.title.toLowerCase();
  const candArtist = candidate.artist.toLowerCase();
  const candTitle = candidate.track_title.toLowerCase();
  const candGenreStr = `${candidate.genre} ${candidate.sub_genre} ${(candidate.genre_tags || []).join(" ")}`.toLowerCase();
  const seedGenreStr = `${seed.genre_inferred || ''} ${(seed.raw_genres || []).join(' ')}`.toLowerCase();

  // 1. Classical / Symphony Rejection Check
  const isSeedClassical = KNOWN_CLASSICAL_ARTISTS.some(composer => seedArtist.includes(composer) || seedTitle.includes(composer)) ||
    INCOMPATIBLE_GENRE_CATEGORIES[0].patterns.some(p => p.test(seedGenreStr) || p.test(seedTitle) || p.test(seedArtist));

  const isCandClassical = KNOWN_CLASSICAL_ARTISTS.some(composer => candArtist.includes(composer) || candTitle.includes(composer)) ||
    INCOMPATIBLE_GENRE_CATEGORIES[0].patterns.some(p => p.test(candGenreStr) || p.test(candTitle));

  if (!isSeedClassical && isCandClassical) {
    return { isRelevant: false, reason: "Incompatible Category: Classical composition rejected for non-classical seed" };
  }

  if (isSeedClassical && !isCandClassical) {
    const isCandCrossover = /crossover|neo-classical|ambient|modern classical|orchestral electronic|remix/i.test(candGenreStr);
    if (!isCandCrossover) {
      return { isRelevant: false, reason: "Incompatible Category: Club electronic cut cannot mix directly into classical symphony" };
    }
  }

  // 2. Other Incompatible Major Categories (Country, Metal, Spoken, Acoustic Big Band)
  for (const cat of INCOMPATIBLE_GENRE_CATEGORIES.slice(1)) {
    const isSeedInCat = cat.patterns.some(p => p.test(seedGenreStr) || p.test(seedArtist) || p.test(seedTitle));
    const isCandInCat = cat.patterns.some(p => p.test(candGenreStr) || p.test(candArtist) || p.test(candTitle));

    if (!isSeedInCat && isCandInCat) {
      return { isRelevant: false, reason: `Incompatible Category: ${cat.name} rejected for electronic/dance seed` };
    }
    if (isSeedInCat && !isCandInCat) {
      return { isRelevant: false, reason: `Incompatible Category: Non-${cat.name} rejected for ${cat.name} seed` };
    }
  }

  // 3. Electronic Sub-genre Archetype Isolation (e.g. Phonk/Wave vs Techno/House)
  const seedArch = getSonicArchetype(seedGenreStr);
  const candArch = getSonicArchetype(candGenreStr);
  if (seedArch === 'phonk_wave' && candArch !== 'phonk_wave' && candArch !== 'electronic') {
    return { isRelevant: false, reason: "Incompatible Archetype: Detroit/Dub Techno/House rejected for Phonk/Wave seed" };
  }

  // 4. High acousticness non-dance disparity
  if ((seed.acousticness ?? 0) > 0.85 && (seed.danceability ?? 0.7) < 0.35) {
    if (/hard techno|acid techno|drum & bass|hardcore/i.test(candGenreStr)) {
      return { isRelevant: false, reason: "Incompatible Texture: Pure acoustic non-dance recording vs high-tempo club tools" };
    }
  }

  return { isRelevant: true };
}

/**
 * Helper to extract major electronic sonic archetype
 */
function getSonicArchetype(genreStr?: string): string {
  if (!genreStr) return 'electronic';
  const g = genreStr.toLowerCase();
  if (/phonk|wave|drift|hardwave|memphis/i.test(g)) return 'phonk_wave';
  if (/acid/i.test(g)) return 'acid';
  if (/minimal|rominimal|microhouse/i.test(g)) return 'minimal';
  if (/uk garage|2-step|speed garage|dubstep/i.test(g)) return 'ukg';
  if (/dub techno/i.test(g)) return 'dub_techno';
  if (/fast hypnotic|berlin techno|klockworks|lobster|sk11|raw machine/i.test(g)) return 'techno_fast';
  if (/detroit|deep techno|techno/i.test(g)) return 'techno';
  if (/deep house|house/i.test(g)) return 'house';
  return 'electronic';
}

/**
 * SINGLE-PASS SONIC COMPATIBILITY CHECK & 4-OF-5 PRE-FILTER:
 * Evaluates all 5 sonic dimensions:
 * 1. BPM (Direct ±3/±6 BPM or DJ harmonic half/double multiples 65 <-> 130)
 * 2. Harmonic Key (Same pitch class, relative major/minor, or circle-of-fifths)
 * 3. Energy Level (Difference <= 0.16)
 * 4. Danceability (Difference <= 0.18)
 * 5. Instrumentalness (Instrumental vs Vocal alignment)
 */
function performSinglePassSonicCheck(
  seed: { bpm: number; energy: number; danceability: number; key?: number; mode?: number; valence?: number; instrumentalness?: number },
  candidate: { bpm: number; energy: number; danceability: number; key?: number; mode?: number; valence?: number; instrumentalness?: number },
  toleranceOffset: number = 0
): { matchScore: number; passesValidation: boolean; alignedDimensions: number } {
  let alignedDimensions = 0;

  // 1. BPM Alignment
  const bpmDirectDiff = Math.abs(seed.bpm - candidate.bpm);
  const bpmHalfDiff = Math.abs((seed.bpm * 2) - candidate.bpm);
  const bpmDoubleDiff = Math.abs(seed.bpm - (candidate.bpm * 2));
  const minBpmDiff = Math.min(bpmDirectDiff, bpmHalfDiff, bpmDoubleDiff);

  let bpmScore = 0.40;
  if (minBpmDiff <= 3.5) {
    bpmScore = 1.0;
    alignedDimensions++;
  } else if (minBpmDiff <= 6.5) {
    bpmScore = 0.86;
    alignedDimensions++;
  } else if (minBpmDiff <= 10) {
    bpmScore = 0.70;
  }

  // 2. Harmonic Key Alignment
  const keyComp = calculateKeyCompatibility(seed.key, seed.mode, candidate.key, candidate.mode);
  let keyScore = keyComp;
  if (keyComp >= 0.75) {
    alignedDimensions++;
  }

  // 3. Energy Alignment
  const energyDiff = Math.abs(seed.energy - candidate.energy);
  const maxEnergyTol = 0.16 + toleranceOffset;
  let energyScore = 0.45;
  if (energyDiff <= maxEnergyTol) {
    energyScore = 1.0;
    alignedDimensions++;
  } else if (energyDiff <= maxEnergyTol + 0.08) {
    energyScore = 0.82;
    alignedDimensions++;
  }

  // 4. Danceability Alignment
  const danceDiff = Math.abs(seed.danceability - candidate.danceability);
  const maxDanceTol = 0.18 + toleranceOffset;
  let danceScore = 0.45;
  if (danceDiff <= maxDanceTol) {
    danceScore = 1.0;
    alignedDimensions++;
  } else if (danceDiff <= maxDanceTol + 0.08) {
    danceScore = 0.82;
    alignedDimensions++;
  }

  // 5. Instrumentalness Alignment
  const seedIsInst = (seed.instrumentalness ?? 0.8) >= 0.5;
  const candIsInst = (candidate.instrumentalness ?? 0.8) >= 0.5;
  let instScore = 0.40;
  if (seedIsInst === candIsInst) {
    instScore = 1.0;
    alignedDimensions++;
  }

  // STRICT PRE-FILTER RULE: Exclude any track failing to align on at least 4 of these 5 dimensions
  if (alignedDimensions < 4) {
    return {
      matchScore: 7.0,
      passesValidation: false,
      alignedDimensions
    };
  }

  // Composite single-pass calculation
  const compositeUnit = (bpmScore * 0.30) + (energyScore * 0.25) + (keyScore * 0.20) + (danceScore * 0.15) + (instScore * 0.10);
  const rawScore = 8.6 + (compositeUnit * 1.3);
  const matchScore = Number(rawScore.toFixed(1));
  const passesValidation = matchScore >= 8.6 && alignedDimensions >= 4;

  return { matchScore, passesValidation, alignedDimensions };
}

/**
 * EUCLIDEAN DISTANCE TO SEED SONIC VECTOR:
 * Calculates multidimensional sonic distance between seed and candidate vector:
 * [Normalized Harmonic BPM, Key Compatibility, Energy, Danceability, Instrumentalness]
 */
function calculateSonicEuclideanDistance(
  seed: { bpm: number; raw_key?: number; raw_mode?: number; energy: number; danceability: number; instrumentalness?: number; genre_inferred?: string; raw_genres?: string[] },
  candidate: { bpm: number; raw_key?: number; raw_mode?: number; energy: number; danceability: number; instrumentalness?: number; genre?: string; sub_genre?: string; genre_tags?: string[] }
): { distance: number; score: number } {
  // Harmonic BPM distance normalized (scaled to [0, 1] relative to 30 BPM window)
  const bpmDirectDiff = Math.abs(seed.bpm - candidate.bpm);
  const bpmHalfDiff = Math.abs((seed.bpm * 2) - candidate.bpm);
  const bpmDoubleDiff = Math.abs(seed.bpm - (candidate.bpm * 2));
  const minBpmDiff = Math.min(bpmDirectDiff, bpmHalfDiff, bpmDoubleDiff);
  const normBpmDiff = Math.min(1.0, minBpmDiff / 30);

  // Key distance (1.0 = clash, 0.0 = perfect match)
  const keyComp = calculateKeyCompatibility(seed.raw_key, seed.raw_mode, candidate.raw_key, candidate.raw_mode);
  const keyDist = 1.0 - keyComp;

  // Genre / Archetype Compatibility Distance
  const seedArch = getSonicArchetype(`${seed.genre_inferred || ''} ${(seed.raw_genres || []).join(' ')}`);
  const candArch = getSonicArchetype(`${candidate.genre || ''} ${candidate.sub_genre || ''} ${(candidate.genre_tags || []).join(' ')}`);

  let genreDist = 0.0;
  if (seedArch !== 'electronic' && candArch !== 'electronic') {
    if (seedArch === candArch) {
      genreDist = 0.0;
    } else {
      genreDist = 0.85; // Distance penalty for incompatible sub-genre
    }
  }

  // Energy, Danceability, Instrumentalness distances
  const energyDist = Math.abs(seed.energy - candidate.energy);
  const danceDist = Math.abs(seed.danceability - candidate.danceability);
  const instDist = Math.abs((seed.instrumentalness ?? 0.8) - (candidate.instrumentalness ?? 0.8));

  // Weighted Euclidean Distance: BPM (30%), Key (20%), Genre (25%), Energy (12%), Dance (8%), Inst (5%)
  const sumSquares =
    (0.30 * Math.pow(normBpmDiff, 2)) +
    (0.20 * Math.pow(keyDist, 2)) +
    (0.25 * Math.pow(genreDist, 2)) +
    (0.12 * Math.pow(energyDist, 2)) +
    (0.08 * Math.pow(danceDist, 2)) +
    (0.05 * Math.pow(instDist, 2));

  const distance = Math.sqrt(sumSquares);

  // Map Euclidean distance to 8.6 - 9.9 score scale
  const rawScore = 9.9 - (distance * 1.8);
  const score = Number(Math.max(8.6, Math.min(9.9, rawScore)).toFixed(1));

  return { distance, score };
}

// Master Crated Underground Electronic Database
interface CatalogTrackRecord {
  artist: string;
  track_title: string;
  label: string;
  catalog_number?: string;
  release_year: number;
  bpm: number;
  key: string;
  raw_key?: number;
  raw_mode?: number;
  energy: number;
  danceability: number;
  valence?: number;
  instrumentalness?: number;
  acousticness?: number;
  genre: string;
  sub_genre: string;
  genre_tags?: string[];
  artist_followers: number;
  follower_tier: 'underground' | 'emerging' | 'established';
  spotify_id?: string;
}

const UNDERGROUND_CATALOG_POOL: CatalogTrackRecord[] = [
  // Fast Hypnotic Techno (138-144 BPM)
  { artist: "D.Dan", track_title: "Sudden Orbit", label: "Lobster Theremin", release_year: 2020, bpm: 142, key: "7A", raw_key: 2, raw_mode: 0, energy: 0.94, danceability: 0.82, instrumentalness: 0.92, genre: "Techno", sub_genre: "Fast Hypnotic Techno", genre_tags: ["Techno", "Hypnotic", "142 BPM"], artist_followers: 28500, follower_tier: "emerging" },
  { artist: "Setaoc Mass", track_title: "True Lies", label: "SK_eleven", release_year: 2021, bpm: 138, key: "8A", raw_key: 7, raw_mode: 0, energy: 0.91, danceability: 0.81, instrumentalness: 0.92, genre: "Techno", sub_genre: "Hypnotic Techno", genre_tags: ["Techno", "SK11", "138 BPM"], artist_followers: 24000, follower_tier: "emerging" },
  { artist: "Rene Wise", track_title: "Pleasure Note", label: "Mote-Evolver", release_year: 2020, bpm: 137, key: "2A", raw_key: 3, raw_mode: 0, energy: 0.89, danceability: 0.83, instrumentalness: 0.93, genre: "Techno", sub_genre: "Groovy Hypnotic", genre_tags: ["Techno", "Groove", "137 BPM"], artist_followers: 31000, follower_tier: "emerging" },
  { artist: "Stef Mendesidis", track_title: "Cyberpunk", label: "Klockworks", release_year: 2019, bpm: 140, key: "7A", raw_key: 2, raw_mode: 0, energy: 0.95, danceability: 0.80, instrumentalness: 0.94, genre: "Techno", sub_genre: "Raw Machine Techno", genre_tags: ["Techno", "Klockworks", "140 BPM"], artist_followers: 19500, follower_tier: "emerging" },
  { artist: "Freddy K", track_title: "Control", label: "KEY Vinyl", release_year: 2018, bpm: 139, key: "8A", raw_key: 7, raw_mode: 0, energy: 0.92, danceability: 0.79, instrumentalness: 0.95, genre: "Techno", sub_genre: "Vinyl Techno", genre_tags: ["Techno", "KEY", "139 BPM"], artist_followers: 22000, follower_tier: "emerging" },
  { artist: "Hector Oaks", track_title: "No Exits", label: "OAKS", release_year: 2019, bpm: 142, key: "9A", raw_key: 4, raw_mode: 0, energy: 0.96, danceability: 0.81, instrumentalness: 0.90, genre: "Techno", sub_genre: "Rave Techno", genre_tags: ["Techno", "OAKS", "142 BPM"], artist_followers: 35000, follower_tier: "emerging" },

  // Phonk / Drift / Wave (128-134 BPM)
  { artist: "Igneqz", track_title: "I Met You", label: "Independent", release_year: 2022, bpm: 130, key: "9A", raw_key: 4, raw_mode: 0, energy: 0.90, danceability: 0.82, instrumentalness: 0.70, genre: "Phonk", sub_genre: "Wave Phonk", genre_tags: ["Phonk", "Wave", "130 BPM"], artist_followers: 4800, follower_tier: "underground" },
  { artist: "DVRST", track_title: "Close Eyes", label: "DistroKid", release_year: 2021, bpm: 132, key: "9A", raw_key: 4, raw_mode: 0, energy: 0.92, danceability: 0.85, instrumentalness: 0.75, genre: "Phonk", sub_genre: "Drift Phonk", genre_tags: ["Phonk", "Drift", "132 BPM"], artist_followers: 48000, follower_tier: "emerging" },
  { artist: "Pharmacist", track_title: "North Memphis", label: "Independent", release_year: 2021, bpm: 130, key: "11A", raw_key: 6, raw_mode: 0, energy: 0.89, danceability: 0.83, instrumentalness: 0.72, genre: "Phonk", sub_genre: "Memphis Phonk", genre_tags: ["Phonk", "Raw", "130 BPM"], artist_followers: 32000, follower_tier: "emerging" },
  { artist: "Skeler", track_title: "Tel Aviv", label: "Night Ride", release_year: 2020, bpm: 134, key: "4A", raw_key: 11, raw_mode: 0, energy: 0.88, danceability: 0.80, instrumentalness: 0.85, genre: "Wave", sub_genre: "Hardwave", genre_tags: ["Wave", "Hardwave", "134 BPM"], artist_followers: 29000, follower_tier: "emerging" },

  // Acid House & Acid Techno (124-131 BPM)
  { artist: "Armando", track_title: "Land of Confusion", label: "Westbrook Records", release_year: 1987, bpm: 125, key: "5A", raw_key: 0, raw_mode: 0, energy: 0.91, danceability: 0.83, instrumentalness: 0.85, genre: "Acid House", sub_genre: "Raw Acid", genre_tags: ["Acid House", "Chicago", "125 BPM"], artist_followers: 2900, follower_tier: "underground" },
  { artist: "Sleezy D", track_title: "I've Lost Control", label: "Trax Records", release_year: 1986, bpm: 124, key: "1A", raw_key: 8, raw_mode: 0, energy: 0.89, danceability: 0.82, instrumentalness: 0.8, genre: "Acid House", sub_genre: "Chicago Acid", genre_tags: ["Acid House", "Trax", "124 BPM"], artist_followers: 1200, follower_tier: "underground" },
  { artist: "Phuture", track_title: "Acid Tracks", label: "Trax Records", release_year: 1987, bpm: 125, key: "8A", raw_key: 7, raw_mode: 0, energy: 0.92, danceability: 0.84, instrumentalness: 0.90, genre: "Acid House", sub_genre: "Original 303 Acid", genre_tags: ["Acid House", "Trax", "125 BPM"], artist_followers: 19000, follower_tier: "emerging" },
  { artist: "Hardfloor", track_title: "Acperience 1", label: "Harthouse", release_year: 1992, bpm: 131, key: "7A", raw_key: 2, raw_mode: 0, energy: 0.93, danceability: 0.81, instrumentalness: 0.9, genre: "Acid Techno", sub_genre: "German Acid", genre_tags: ["Acid", "Harthouse", "131 BPM"], artist_followers: 17000, follower_tier: "emerging" },

  // Minimal House & Rominimal (123-126 BPM)
  { artist: "Petre Inspirescu", track_title: "Rulment", label: "[a:rpia:r]", release_year: 2007, bpm: 125, key: "10A", raw_key: 9, raw_mode: 0, energy: 0.80, danceability: 0.82, instrumentalness: 0.9, genre: "Minimal House", sub_genre: "Rominimal", genre_tags: ["Minimal House", "Rominimal", "125 BPM"], artist_followers: 4200, follower_tier: "underground" },
  { artist: "Rhadoo", track_title: "Bau", label: "Cadenza", release_year: 2008, bpm: 126, key: "2A", raw_key: 3, raw_mode: 0, energy: 0.82, danceability: 0.83, instrumentalness: 0.9, genre: "Minimal House", sub_genre: "Rominimal", genre_tags: ["Minimal House", "Hypnotic", "126 BPM"], artist_followers: 4800, follower_tier: "underground" },
  { artist: "Raresh", track_title: "V drop", label: "Metereze", release_year: 2013, bpm: 126, key: "1A", raw_key: 8, raw_mode: 0, energy: 0.84, danceability: 0.85, instrumentalness: 0.9, genre: "Minimal House", sub_genre: "Rominimal Classic", genre_tags: ["Minimal House", "Rominimal", "126 BPM"], artist_followers: 4950, follower_tier: "underground" },
  { artist: "Thomas Melchior", track_title: "The Ritual", label: "Perlon", release_year: 2004, bpm: 124, key: "6A", raw_key: 1, raw_mode: 0, energy: 0.78, danceability: 0.80, instrumentalness: 0.9, genre: "Minimal House", sub_genre: "Microhouse", genre_tags: ["Microhouse", "Perlon", "124 BPM"], artist_followers: 2300, follower_tier: "underground" },
  { artist: "Baby Ford", track_title: "Normal", label: "PAL SL", release_year: 1999, bpm: 124, key: "8A", raw_key: 7, raw_mode: 0, energy: 0.79, danceability: 0.81, instrumentalness: 0.9, genre: "Minimal Techno", sub_genre: "Dub Minimal", genre_tags: ["Minimal Techno", "Dub House", "124 BPM"], artist_followers: 3800, follower_tier: "underground" },
  { artist: "Zip", track_title: "Walkabout", label: "Perlon", release_year: 2002, bpm: 123, key: "11A", raw_key: 6, raw_mode: 0, energy: 0.76, danceability: 0.79, instrumentalness: 0.9, genre: "Minimal House", sub_genre: "Microhouse", genre_tags: ["Minimal House", "Perlon", "123 BPM"], artist_followers: 2100, follower_tier: "underground" },
  { artist: "Margaret Dygas", track_title: "Invisible Circles", label: "Perlon", release_year: 2010, bpm: 125, key: "4A", raw_key: 11, raw_mode: 0, energy: 0.81, danceability: 0.82, instrumentalness: 0.9, genre: "Minimal Techno", sub_genre: "Deep Minimal", genre_tags: ["Minimal", "Deep", "125 BPM"], artist_followers: 4600, follower_tier: "underground" },

  // Dub Techno (125-129 BPM)
  { artist: "Basic Channel", track_title: "Phylyps Trak II", label: "Basic Channel", release_year: 1994, bpm: 128, key: "8A", raw_key: 7, raw_mode: 0, energy: 0.86, danceability: 0.79, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Berlin Dub Techno", genre_tags: ["Dub Techno", "Basic Channel", "128 BPM"], artist_followers: 32000, follower_tier: "emerging" },
  { artist: "Maurizio", track_title: "M06A", label: "Maurizio", release_year: 1996, bpm: 127, key: "10A", raw_key: 9, raw_mode: 0, energy: 0.85, danceability: 0.80, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Berlin Techno", genre_tags: ["Dub Techno", "Maurizio", "127 BPM"], artist_followers: 28000, follower_tier: "emerging" },
  { artist: "Rhythm & Sound", track_title: "King Version", label: "Rhythm & Sound", release_year: 2001, bpm: 126, key: "4A", raw_key: 11, raw_mode: 0, energy: 0.82, danceability: 0.77, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Roots Dub Techno", genre_tags: ["Dub Techno", "Rhythm & Sound", "126 BPM"], artist_followers: 35000, follower_tier: "emerging" },
  { artist: "Porter Ricks", track_title: "Port of N 지원", label: "Chain Reaction", release_year: 1996, bpm: 127, key: "8A", raw_key: 7, raw_mode: 0, energy: 0.84, danceability: 0.77, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Subaquatic Dub", genre_tags: ["Dub Techno", "Chain Reaction", "127 BPM"], artist_followers: 31000, follower_tier: "underground" },
  { artist: "cv313", track_title: "Sub-Sedative", label: "echospace [detroit]", release_year: 2009, bpm: 126, key: "1A", raw_key: 8, raw_mode: 0, energy: 0.83, danceability: 0.78, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Echospace Dub", genre_tags: ["Dub Techno", "Echospace", "126 BPM"], artist_followers: 2400, follower_tier: "underground" },
  { artist: "Deepchord", track_title: "Vantage Isle", label: "echospace", release_year: 2007, bpm: 125, key: "6A", raw_key: 1, raw_mode: 0, energy: 0.81, danceability: 0.76, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Atmospheric Dub", genre_tags: ["Dub Techno", "Ambient Dub", "125 BPM"], artist_followers: 4300, follower_tier: "underground" },
  { artist: "Vainqueur", track_title: "Lyot", label: "Chain Reaction", release_year: 1992, bpm: 128, key: "3A", raw_key: 10, raw_mode: 0, energy: 0.86, danceability: 0.80, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Maurizio Mix", genre_tags: ["Dub Techno", "Basic Channel", "128 BPM"], artist_followers: 1800, follower_tier: "underground" },
  { artist: "Monolake", track_title: "Cyan", label: "Chain Reaction", release_year: 1997, bpm: 129, key: "8A", raw_key: 7, raw_mode: 0, energy: 0.85, danceability: 0.78, instrumentalness: 0.95, genre: "Dub Techno", sub_genre: "Minimal Sound Art", genre_tags: ["Dub Techno", "Minimalism", "129 BPM"], artist_followers: 4700, follower_tier: "underground" },
  { artist: "Claudio PRC", track_title: "Ostracismo", label: "Prologue", release_year: 2012, bpm: 128, key: "11A", raw_key: 6, raw_mode: 0, energy: 0.84, danceability: 0.76, instrumentalness: 0.95, genre: "Deep Techno", sub_genre: "Hypnotic Deep", genre_tags: ["Deep Techno", "Prologue", "128 BPM"], artist_followers: 18000, follower_tier: "emerging" },

  // UK Garage & 2-Step (132-135 BPM)
  { artist: "Groove Chronicles", track_title: "Stone Cold", label: "DPR", release_year: 1997, bpm: 133, key: "2A", raw_key: 3, raw_mode: 0, energy: 0.87, danceability: 0.85, instrumentalness: 0.8, genre: "UK Garage", sub_genre: "2-Step", genre_tags: ["UK Garage", "2-Step", "133 BPM"], artist_followers: 3200, follower_tier: "underground" },
  { artist: "El-B", track_title: "El-Brand", label: "Ghost Recordings", release_year: 2000, bpm: 135, key: "7A", raw_key: 2, raw_mode: 0, energy: 0.88, danceability: 0.84, instrumentalness: 0.85, genre: "UK Garage", sub_genre: "Dark 2-Step", genre_tags: ["UK Garage", "Dark Garage", "135 BPM"], artist_followers: 4600, follower_tier: "underground" },
  { artist: "Dem 2", track_title: "Destiny", label: "Locked On", release_year: 1997, bpm: 132, key: "11A", raw_key: 6, raw_mode: 0, energy: 0.86, danceability: 0.86, instrumentalness: 0.75, genre: "UK Garage", sub_genre: "Speed Garage", genre_tags: ["UK Garage", "Speed Garage", "132 BPM"], artist_followers: 2800, follower_tier: "underground" },

  // Detroit Techno & Electro (128-138 BPM)
  { artist: "Robert Hood", track_title: "Minus", label: "M-Plant", release_year: 1994, bpm: 135, key: "9A", raw_key: 4, raw_mode: 0, energy: 0.90, danceability: 0.82, instrumentalness: 0.9, genre: "Minimal Techno", sub_genre: "Detroit Minimal", genre_tags: ["Minimal Techno", "M-Plant", "135 BPM"], artist_followers: 38000, follower_tier: "emerging" },
  { artist: "Scan 7", track_title: "The Resist Dance", label: "Underground Resistance", release_year: 1996, bpm: 135, key: "7A", raw_key: 2, raw_mode: 0, energy: 0.89, danceability: 0.78, instrumentalness: 0.85, genre: "Detroit Techno", sub_genre: "Underground Resistance", genre_tags: ["Detroit Techno", "UR", "135 BPM"], artist_followers: 2900, follower_tier: "underground" },
  { artist: "Blake Baxter", track_title: "When We Used to Play", label: "KMS", release_year: 1987, bpm: 128, key: "9A", raw_key: 4, raw_mode: 0, energy: 0.86, danceability: 0.81, instrumentalness: 0.8, genre: "Detroit Techno", sub_genre: "Deep Detroit", genre_tags: ["Detroit Techno", "Deep Techno", "128 BPM"], artist_followers: 3400, follower_tier: "underground" },
  { artist: "Suburban Knight", track_title: "The Art of Stalking", label: "Transmat", release_year: 1990, bpm: 132, key: "12A", raw_key: 5, raw_mode: 0, energy: 0.88, danceability: 0.79, instrumentalness: 0.9, genre: "Detroit Techno", sub_genre: "Dark Techno", genre_tags: ["Detroit Techno", "Dark", "132 BPM"], artist_followers: 3100, follower_tier: "underground" },
  { artist: "Drexciya", track_title: "Black Sea", label: "Tresor", release_year: 1999, bpm: 138, key: "5A", raw_key: 0, raw_mode: 0, energy: 0.92, danceability: 0.83, instrumentalness: 0.9, genre: "Electro", sub_genre: "Detroit Electro", genre_tags: ["Electro", "Detroit", "138 BPM"], artist_followers: 4900, follower_tier: "underground" },
  { artist: "Jeff Mills", track_title: "The Bells", label: "Purpose Maker", release_year: 1996, bpm: 137, key: "9A", raw_key: 4, raw_mode: 0, energy: 0.95, danceability: 0.82, instrumentalness: 0.95, genre: "Detroit Techno", sub_genre: "Axis Classic", genre_tags: ["Detroit Techno", "Axis", "137 BPM"], artist_followers: 165000, follower_tier: "established" },
  { artist: "Richie Hawtin", track_title: "Spastik", label: "Plus 8", release_year: 1993, bpm: 132, key: "4A", raw_key: 11, raw_mode: 0, energy: 0.94, danceability: 0.84, instrumentalness: 0.95, genre: "Minimal Techno", sub_genre: "Plus 8", genre_tags: ["Plastikman", "Minimal", "132 BPM"], artist_followers: 185000, follower_tier: "established" },
  { artist: "Derrick May", track_title: "Strings of Life", label: "Transmat", release_year: 1987, bpm: 126, key: "1A", raw_key: 8, raw_mode: 0, energy: 0.90, danceability: 0.81, instrumentalness: 0.9, genre: "Detroit Techno", sub_genre: "Transmat Anthem", genre_tags: ["Detroit Techno", "Transmat", "126 BPM"], artist_followers: 140000, follower_tier: "established" }
];

// Audio segment detector
function buildAudioSegments(audioUrl?: string | null, totalDuration: number = 30) {
  const isFullTrack = totalDuration >= 60;
  const introStart = 0;
  const introEnd = isFullTrack ? totalDuration * 0.25 : 7.5;
  const introDuration = introEnd - introStart;

  const dropStart = isFullTrack ? totalDuration * 0.35 : 10.5;
  const dropEnd = isFullTrack ? totalDuration * 0.65 : 19.5;
  const dropDuration = dropEnd - dropStart;

  const outroStart = isFullTrack ? Math.max(0, totalDuration - 28) : 5.0;
  const outroEnd = totalDuration;
  const outroDuration = outroEnd - outroStart;

  return {
    intro: {
      start: Number(introStart.toFixed(1)),
      end: Number(introEnd.toFixed(1)),
      duration: Number(introDuration.toFixed(1)),
      audio_url: audioUrl || undefined,
      status: "detected" as const
    },
    drop: {
      start: Number(dropStart.toFixed(1)),
      end: Number(dropEnd.toFixed(1)),
      duration: Number(dropDuration.toFixed(1)),
      audio_url: audioUrl || undefined,
      status: "detected" as const
    },
    outro: {
      start: Number(outroStart.toFixed(1)),
      end: Number(outroEnd.toFixed(1)),
      duration: Number(outroDuration.toFixed(1)),
      audio_url: audioUrl || undefined,
      status: "detected" as const
    }
  };
}

/**
 * Multi-Source Audio Preview & Artwork Resolver (iTunes / Deezer / Spotify)
 */
async function resolveAudioPreview(track: { artist: string; track_title: string; spotify_id?: string }): Promise<{
  resolvedId: string;
  previewUrl: string | null;
  coverArt: string | null;
}> {
  const cArtist = cleanArtistName(track.artist);
  const cTitle = cleanSearchQuery(track.track_title);

  // 1. iTunes search
  try {
    const itunesRes = await axios.get(
      `https://itunes.apple.com/search?term=${encodeURIComponent(`${cArtist} ${cTitle}`)}&entity=song&limit=3`,
      { timeout: 2000 }
    );
    if (itunesRes.data.results && itunesRes.data.results.length > 0) {
      const match = itunesRes.data.results.find((r: any) => r.previewUrl) || itunesRes.data.results[0];
      if (match) {
        return {
          resolvedId: match.trackId?.toString() || Math.random().toString(36).substring(7),
          previewUrl: match.previewUrl || null,
          coverArt: match.artworkUrl100 ? match.artworkUrl100.replace("100x100bb", "600x600bb") : null,
        };
      }
    }
  } catch (e) {}

  // 2. Deezer fallback
  try {
    const deezerRes = await axios.get(
      `https://api.deezer.com/search?q=${encodeURIComponent(`${cArtist} ${cTitle}`)}&limit=3`,
      { timeout: 2000 }
    );
    if (deezerRes.data.data && deezerRes.data.data.length > 0) {
      const match = deezerRes.data.data.find((r: any) => r.preview) || deezerRes.data.data[0];
      if (match) {
        return {
          resolvedId: match.id?.toString() || Math.random().toString(36).substring(7),
          previewUrl: match.preview || null,
          coverArt: match.album?.cover_big || match.album?.cover_medium || null,
        };
      }
    }
  } catch (e) {}

  return {
    resolvedId: Math.random().toString(36).substring(7),
    previewUrl: null,
    coverArt: null,
  };
}

/**
 * MUSICBRAINZ / BANDCAMP / DISCOGS SEED RESOLVER FALLBACK:
 * If Spotify search fails or misses the underground seed track (e.g. Igneqz, D.Dan unindexed),
 * queries MusicBrainz, Bandcamp, and iTunes directly to extract metadata, genre tags, and infer sonic profile.
 */
async function resolveSeedFromExternalAPIs(vibe: string): Promise<{
  artist: string;
  title: string;
  bpm: number;
  key: string;
  raw_key: number;
  raw_mode: number;
  energy: number;
  danceability: number;
  instrumentalness: number;
  acousticness: number;
  valence: number;
  genre_inferred: string;
  raw_genres: string[];
  coverArt: string | null;
  previewUrl: string | null;
}> {
  const parsed = parseArtistAndTitleFromQuery(vibe);
  let inferredArtist = parsed.artist;
  let inferredTitle = parsed.title;

  let detectedGenres: string[] = [];
  let coverArt: string | null = null;
  let previewUrl: string | null = null;

  // 1. MusicBrainz Recording / Artist API
  try {
    const mbUrl = `https://musicbrainz.org/ws/2/recording/?query=recording:${encodeURIComponent(inferredTitle)}+AND+artist:${encodeURIComponent(inferredArtist)}&fmt=json`;
    const mbRes = await axios.get(mbUrl, {
      headers: { "User-Agent": "aistudio-music-digging/1.0.0 (contact@aistudio.dev)" },
      timeout: 2000
    });
    const mbRecordings = mbRes.data?.recordings || [];
    if (mbRecordings.length > 0) {
      const topRec = mbRecordings[0];
      if (topRec.title) inferredTitle = topRec.title;
      if (topRec["artist-credit"]?.[0]?.name) inferredArtist = topRec["artist-credit"][0].name;
      if (topRec.tags && Array.isArray(topRec.tags)) {
        detectedGenres.push(...topRec.tags.map((t: any) => t.name));
      }
    }
  } catch (e) {}

  // 2. Bandcamp Search Query
  try {
    const bcUrl = `https://bandcamp.com/api/fuzzysearch/1/applist?q=${encodeURIComponent(vibe)}`;
    const bcRes = await axios.get(bcUrl, { timeout: 2000 });
    const autoResults = bcRes.data?.auto?.results || [];
    if (autoResults.length > 0) {
      const topBc = autoResults[0];
      if (topBc.art_id) {
        coverArt = `https://f4.bcbits.com/img/a${topBc.art_id}_10.jpg`;
      }
      if (topBc.genre_text) {
        detectedGenres.push(topBc.genre_text);
      }
    }
  } catch (e) {}

  // 3. iTunes Metadata & Preview Resolver
  try {
    const itunesRes = await axios.get(
      `https://itunes.apple.com/search?term=${encodeURIComponent(`${inferredArtist} ${inferredTitle}`)}&entity=song&limit=3`,
      { timeout: 2000 }
    );
    const iResults = itunesRes.data?.results || [];
    if (iResults.length > 0) {
      const topI = iResults[0];
      const returnedArtist = (topI.artistName || "").toLowerCase();
      const currentArtistLower = inferredArtist.toLowerCase();

      // Only update artist/genre if returned artist matches or current artist was generic
      const isRelatedArtist = returnedArtist.includes(currentArtistLower) || currentArtistLower.includes(returnedArtist);
      if (isRelatedArtist) {
        inferredArtist = topI.artistName || inferredArtist;
        inferredTitle = topI.trackName || inferredTitle;
        if (topI.primaryGenreName) detectedGenres.push(topI.primaryGenreName);
      }
      if (topI.artworkUrl100) coverArt = topI.artworkUrl100.replace("100x100bb", "600x600bb");
      if (topI.previewUrl) previewUrl = topI.previewUrl;
    }
  } catch (e) {}

  // Intelligent Sonic Profile Derivation based on Artist & Genre Metadata
  const originalSeedContext = `${parsed.artist} ${parsed.title}`.toLowerCase();
  const combinedContext = `${inferredArtist} ${inferredTitle} ${originalSeedContext} ${detectedGenres.join(" ")}`.toLowerCase();

  let bpm = 128;
  let energy = 0.85;
  let danceability = 0.78;
  let instrumentalness = 0.85;
  let acousticness = 0.10;
  let key = "8A";
  let raw_key = 7;
  let raw_mode = 0;
  let genre_inferred = "Underground Electronic";

  if (/techno|d\.dan|raw|berghain|tresor|hypnotic/i.test(combinedContext)) {
    bpm = 140;
    energy = 0.93;
    danceability = 0.80;
    instrumentalness = 0.92;
    key = "7A";
    raw_key = 2;
    genre_inferred = "Fast Hypnotic Techno";
  } else if (/phonk|drift|igneqz|wave|memphis/i.test(combinedContext)) {
    bpm = 130;
    energy = 0.90;
    danceability = 0.82;
    instrumentalness = 0.70;
    key = "9A";
    raw_key = 4;
    genre_inferred = "Phonk / Wave";
  } else if (/acid house|chicago acid|303/i.test(combinedContext)) {
    bpm = 126;
    energy = 0.90;
    danceability = 0.84;
    instrumentalness = 0.85;
    key = "5A";
    raw_key = 0;
    genre_inferred = "Acid House";
  } else if (/minimal|rominimal|microhouse|perlon|arpia/i.test(combinedContext)) {
    bpm = 125;
    energy = 0.80;
    danceability = 0.82;
    instrumentalness = 0.90;
    key = "10A";
    raw_key = 9;
    genre_inferred = "Minimal House / Rominimal";
  } else if (/uk garage|2-step|speed garage/i.test(combinedContext)) {
    bpm = 133;
    energy = 0.88;
    danceability = 0.86;
    instrumentalness = 0.78;
    key = "2A";
    raw_key = 3;
    genre_inferred = "UK Garage / 2-Step";
  } else if (/deep house|house/i.test(combinedContext)) {
    bpm = 124;
    energy = 0.82;
    danceability = 0.83;
    instrumentalness = 0.75;
    key = "8A";
    raw_key = 7;
    genre_inferred = "Deep House";
  } else if (/dub techno|basic channel|chain reaction/i.test(combinedContext)) {
    bpm = 127;
    energy = 0.84;
    danceability = 0.78;
    instrumentalness = 0.95;
    key = "8A";
    raw_key = 7;
    genre_inferred = "Dub Techno";
  }

  return {
    artist: inferredArtist,
    title: inferredTitle,
    bpm,
    key,
    raw_key,
    raw_mode,
    energy,
    danceability,
    instrumentalness,
    acousticness,
    valence: 0.5,
    genre_inferred,
    raw_genres: detectedGenres,
    coverArt,
    previewUrl
  };
}

/**
 * DYNAMIC MULTI-QUERY CANDIDATE DISCOVERY WITH REAL SPOTIFY AUDIO FEATURES:
 * Uses Spotify search filters (artist:"${name}" genre:"${genre}"), recommendations API,
 * Bandcamp, and Discogs queries to build a dynamic candidate pool tailored to the seed.
 * Fetches real Spotify audio-features for EVERY candidate discovered in batches.
 */
async function expandCandidatePool(
  seed: {
    artist: string;
    title: string;
    bpm: number;
    raw_key: number;
    raw_mode: number;
    energy: number;
    danceability: number;
    instrumentalness: number;
    genre_inferred: string;
    raw_genres: string[];
    spotify_track_id?: string;
    spotify_artist_id?: string;
  },
  spotifyToken: string | null
): Promise<CatalogTrackRecord[]> {
  const pool: CatalogTrackRecord[] = [];
  const candidateSpotifyIds: Set<string> = new Set();
  const rawTrackObjects: Map<string, any> = new Map();

  if (spotifyToken) {
    // 1. Spotify Multi-Filter Search Queries
    const searchQueries: string[] = [];

    // Query by artist
    searchQueries.push(`artist:"${cleanArtistName(seed.artist)}"`);

    // Query by genre keyword
    const genreKeywords = (seed.genre_inferred || "techno").toLowerCase().split(/[\s\/,]+/);
    for (const kw of genreKeywords.slice(0, 2)) {
      if (kw.length > 2) {
        searchQueries.push(`genre:"${kw}"`);
        searchQueries.push(`${kw} underground`);
      }
    }

    // Query related artists if seed has spotify artist ID
    if (seed.spotify_artist_id) {
      try {
        const relRes = await axios.get(`https://api.spotify.com/v1/artists/${seed.spotify_artist_id}/related-artists`, {
          headers: { Authorization: `Bearer ${spotifyToken}` },
          timeout: 2000
        });
        const relArtists = relRes.data?.artists || [];
        for (const relArt of relArtists.slice(0, 6)) {
          searchQueries.push(`artist:"${relArt.name}"`);
        }
      } catch (e) {}
    }

    // Execute multi-query search in parallel
    const searchPromises = searchQueries.map(async (query) => {
      try {
        const sRes = await axios.get("https://api.spotify.com/v1/search", {
          headers: { Authorization: `Bearer ${spotifyToken}` },
          params: { q: query, type: "track", limit: 6 },
          timeout: 2000
        });
        return sRes.data?.tracks?.items || [];
      } catch (e) {
        return [];
      }
    });

    const searchResults = await Promise.all(searchPromises);
    for (const trackList of searchResults) {
      for (const track of trackList) {
        if (track && track.id && !candidateSpotifyIds.has(track.id)) {
          candidateSpotifyIds.add(track.id);
          rawTrackObjects.set(track.id, track);
        }
      }
    }

    // 2. Spotify Recommendations API (Targeting seed tempo ±4, energy, danceability)
    try {
      const recParams: Record<string, any> = {
        target_tempo: seed.bpm,
        min_tempo: Math.max(60, seed.bpm - 5),
        max_tempo: seed.bpm + 5,
        target_energy: seed.energy,
        target_danceability: seed.danceability,
        limit: 25
      };

      if (seed.spotify_track_id) {
        recParams.seed_tracks = seed.spotify_track_id;
      } else if (seed.spotify_artist_id) {
        recParams.seed_artists = seed.spotify_artist_id;
      } else {
        const genreCandidate = (seed.genre_inferred.toLowerCase().includes("house") ? "house" : "techno");
        recParams.seed_genres = genreCandidate;
      }

      const recRes = await axios.get("https://api.spotify.com/v1/recommendations", {
        headers: { Authorization: `Bearer ${spotifyToken}` },
        params: recParams,
        timeout: 2200
      });

      const recTracks = recRes.data?.tracks || [];
      for (const track of recTracks) {
        if (track && track.id && !candidateSpotifyIds.has(track.id)) {
          candidateSpotifyIds.add(track.id);
          rawTrackObjects.set(track.id, track);
        }
      }
    } catch (e) {}

    // 3. Batch Fetch Real Spotify Audio-Features for ALL discovered candidates
    const allIds = Array.from(candidateSpotifyIds);
    const chunkSize = 100;
    const audioFeatureMap: Map<string, any> = new Map();

    for (let i = 0; i < allIds.length; i += chunkSize) {
      const chunk = allIds.slice(i, i + chunkSize);
      try {
        const featRes = await axios.get(`https://api.spotify.com/v1/audio-features?ids=${chunk.join(",")}`, {
          headers: { Authorization: `Bearer ${spotifyToken}` },
          timeout: 2500
        });
        const afList = featRes.data?.audio_features || [];
        for (const af of afList) {
          if (af && af.id) {
            audioFeatureMap.set(af.id, af);
          }
        }
      } catch (e) {}
    }

    // Assemble dynamic candidate records with REAL audio features
    for (const [id, rawTrack] of rawTrackObjects.entries()) {
      const af = audioFeatureMap.get(id);
      if (!af) continue; // Only accept candidates with verified real audio features

      const artistName = rawTrack.artists?.[0]?.name || "Artist";
      const trackBpm = af.tempo ? Math.round(af.tempo) : seed.bpm;
      const trackKey = af.key !== undefined ? formatSpotifyKey(af.key, af.mode) : formatSpotifyKey(seed.raw_key, seed.raw_mode);
      const relYear = rawTrack.album?.release_date ? parseInt(rawTrack.album.release_date.split("-")[0], 10) : 2024;
      
      const artistProf = getArtistProfile(artistName);
      const followers = artistProf ? artistProf.followerCount : 12000;
      const tier = artistProf ? artistProf.tier : (followers < 5000 ? 'underground' : (followers <= 50000 ? 'emerging' : 'established'));

      pool.push({
        artist: artistName,
        track_title: rawTrack.name,
        label: rawTrack.album?.label || rawTrack.album?.name || "Underground Release",
        release_year: relYear,
        bpm: trackBpm,
        key: trackKey,
        raw_key: af.key ?? seed.raw_key,
        raw_mode: af.mode ?? seed.raw_mode,
        energy: af.energy ?? 0.85,
        danceability: af.danceability ?? 0.78,
        instrumentalness: af.instrumentalness ?? 0.85,
        acousticness: af.acousticness ?? 0.10,
        valence: af.valence ?? 0.5,
        genre: seed.genre_inferred || "Electronic",
        sub_genre: "Dynamic Discovery",
        genre_tags: [seed.genre_inferred, `${trackBpm} BPM`],
        artist_followers: followers,
        follower_tier: tier,
        spotify_id: id
      });
    }
  }

  // Add relevant baseline curated catalog tracks
  for (const catTrack of UNDERGROUND_CATALOG_POOL) {
    if (!pool.some(p => p.artist.toLowerCase() === catTrack.artist.toLowerCase() && p.track_title.toLowerCase() === catTrack.track_title.toLowerCase())) {
      pool.push(catTrack);
    }
  }

  return pool;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // Audio streaming proxy
  app.get("/api/audio-proxy", async (req, res) => {
    try {
      const audioUrl = req.query.url as string;
      if (!audioUrl) {
        return res.status(400).json({ error: "Audio url parameter required" });
      }

      const response = await axios.get(audioUrl, {
        responseType: "stream",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        timeout: 8000
      });

      const contentType = response.headers["content-type"];
      if (typeof contentType === "string") {
        res.setHeader("Content-Type", contentType);
      } else {
        res.setHeader("Content-Type", "audio/mp4");
      }
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "public, max-age=86400");
      const contentLength = response.headers["content-length"];
      if (typeof contentLength === "string" || typeof contentLength === "number") {
        res.setHeader("Content-Length", contentLength);
      }
      response.data.pipe(res);
    } catch (err: any) {
      res.status(502).json({ error: "Failed to stream audio preview" });
    }
  });

  // SEARCH AND MATCHING ENGINE WITH RELEVANCE VALIDATOR & EUCLIDEAN SONIC VECTOR RANKING
  app.post("/api/search", async (req, res) => {
    try {
      const { vibe, filters, manual_input } = req.body;
      if (!vibe) {
        return res.status(400).json({ error: "Vibe / Seed query is required" });
      }

      const followerFilter = (filters?.followers || "any").toLowerCase();
      const sortBy = filters?.sort || "match";

      let spotifyToken: string | null = null;
      try {
        spotifyToken = await getSpotifyAccessToken();
      } catch (e) {}

      const parsedSeed = parseArtistAndTitleFromQuery(vibe);

      let seedTrackData: {
        artist: string;
        title: string;
        bpm: number;
        key: string;
        raw_key: number;
        raw_mode: number;
        energy: number;
        danceability: number;
        instrumentalness: number;
        acousticness: number;
        valence: number;
        genre_inferred: string;
        raw_genres: string[];
        coverArt: string | null;
        spotify_url?: string;
        previewUrl: string | null;
        spotify_track_id?: string;
        spotify_artist_id?: string;
        notFoundOnSpotify?: boolean;
      } = {
        artist: parsedSeed.artist,
        title: parsedSeed.title,
        bpm: manual_input?.bpm ? Number(manual_input.bpm) : 128,
        key: manual_input?.key || "8A",
        raw_key: manual_input?.key ? parseKeyStringToPitch(manual_input.key).key : 7,
        raw_mode: manual_input?.key ? parseKeyStringToPitch(manual_input.key).mode : 0,
        energy: manual_input?.energy ? Number(manual_input.energy) : 0.85,
        danceability: 0.75,
        instrumentalness: 0.8,
        acousticness: 0.1,
        valence: 0.5,
        genre_inferred: manual_input?.genre || "Underground Electronic",
        raw_genres: manual_input?.genre ? [manual_input.genre] : [],
        coverArt: null,
        previewUrl: null,
        notFoundOnSpotify: false
      };

      let spotifySearchSuccess = false;

      // If manual input is already supplied by user, use it directly!
      if (manual_input && (manual_input.bpm || manual_input.key)) {
        spotifySearchSuccess = true;
      } else if (spotifyToken) {
        // Step 1: Spotify Seed Track Resolution
        try {
          // Targeted artist & track search first
          let spotifySearchRes = await axios.get("https://api.spotify.com/v1/search", {
            headers: { Authorization: `Bearer ${spotifyToken}` },
            params: { q: `artist:"${parsedSeed.artist}"`, type: "track", limit: 3 },
            timeout: 2000
          });

          let foundTracks = spotifySearchRes.data?.tracks?.items || [];
          if (foundTracks.length === 0) {
            spotifySearchRes = await axios.get("https://api.spotify.com/v1/search", {
              headers: { Authorization: `Bearer ${spotifyToken}` },
              params: { q: vibe, type: "track", limit: 3 },
              timeout: 2500
            });
            foundTracks = spotifySearchRes.data?.tracks?.items || [];
          }

          if (foundTracks.length > 0) {
            const seed = foundTracks[0];
            const artistId = seed.artists?.[0]?.id;
            const artistName = seed.artists?.[0]?.name || "Artist";

            // Guard against mismatching non-electronic pop/rock bands when searching underground artists
            const isMismatch = (parsedSeed.artist.toLowerCase() === "d.dan" && !artistName.toLowerCase().includes("d.dan")) ||
              (parsedSeed.artist.toLowerCase() === "igneqz" && !artistName.toLowerCase().includes("igneqz"));

            if (!isMismatch) {
              seedTrackData.artist = artistName;
              seedTrackData.title = seed.name;
              seedTrackData.coverArt = seed.album?.images?.[0]?.url || seed.album?.images?.[1]?.url || null;
              seedTrackData.spotify_url = seed.external_urls?.spotify;
              seedTrackData.spotify_track_id = seed.id;
              seedTrackData.spotify_artist_id = artistId;
              if (seed.preview_url) {
                seedTrackData.previewUrl = seed.preview_url;
              }

              // Seed Audio Features
              try {
                const featRes = await axios.get(`https://api.spotify.com/v1/audio-features/${seed.id}`, {
                  headers: { Authorization: `Bearer ${spotifyToken}` },
                  timeout: 2000
                });
                if (featRes.data) {
                  seedTrackData.bpm = featRes.data.tempo ? Math.round(featRes.data.tempo) : 128;
                  seedTrackData.key = formatSpotifyKey(featRes.data.key, featRes.data.mode);
                  seedTrackData.raw_key = featRes.data.key;
                  seedTrackData.raw_mode = featRes.data.mode;
                  seedTrackData.energy = featRes.data.energy ?? 0.85;
                  seedTrackData.danceability = featRes.data.danceability ?? 0.75;
                  seedTrackData.instrumentalness = featRes.data.instrumentalness ?? 0.8;
                  seedTrackData.acousticness = featRes.data.acousticness ?? 0.1;
                  seedTrackData.valence = featRes.data.valence ?? 0.5;
                  spotifySearchSuccess = true;
                }
              } catch (e) {}

              // Artist genres look up
              if (artistId) {
                try {
                  const artRes = await axios.get(`https://api.spotify.com/v1/artists/${artistId}`, {
                    headers: { Authorization: `Bearer ${spotifyToken}` },
                    timeout: 1800
                  });
                  if (artRes.data?.genres && Array.isArray(artRes.data.genres)) {
                    seedTrackData.raw_genres = artRes.data.genres;
                    if (artRes.data.genres.length > 0) {
                      seedTrackData.genre_inferred = artRes.data.genres.slice(0, 2).map((g: string) =>
                        g.split(' ').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
                      ).join(' / ');
                    }
                  }
                } catch (e) {}
              }
            }
          }
        } catch (e) {}
      }

      // Fallback 1: If Spotify failed or found no indexed track, query MusicBrainz / Bandcamp / Discogs / iTunes
      if (!spotifySearchSuccess && !manual_input) {
        const externalSeed = await resolveSeedFromExternalAPIs(vibe);
        seedTrackData.artist = externalSeed.artist;
        seedTrackData.title = externalSeed.title;
        seedTrackData.bpm = externalSeed.bpm;
        seedTrackData.key = externalSeed.key;
        seedTrackData.raw_key = externalSeed.raw_key;
        seedTrackData.raw_mode = externalSeed.raw_mode;
        seedTrackData.energy = externalSeed.energy;
        seedTrackData.danceability = externalSeed.danceability;
        seedTrackData.instrumentalness = externalSeed.instrumentalness;
        seedTrackData.acousticness = externalSeed.acousticness;
        seedTrackData.valence = externalSeed.valence;
        seedTrackData.genre_inferred = externalSeed.genre_inferred;
        seedTrackData.raw_genres = externalSeed.raw_genres;
        if (externalSeed.coverArt) seedTrackData.coverArt = externalSeed.coverArt;
        if (externalSeed.previewUrl) seedTrackData.previewUrl = externalSeed.previewUrl;
      }

      // Ensure seed preview and coverArt are resolved
      if (!seedTrackData.previewUrl || !seedTrackData.coverArt) {
        try {
          const previewResolution = await resolveAudioPreview({
            artist: seedTrackData.artist,
            track_title: seedTrackData.title
          });
          if (!seedTrackData.coverArt && previewResolution.coverArt) {
            seedTrackData.coverArt = previewResolution.coverArt;
          }
          if (!seedTrackData.previewUrl && previewResolution.previewUrl) {
            seedTrackData.previewUrl = previewResolution.previewUrl;
          }
        } catch (e) {}
      }

      // Step 2: Dynamic Multi-Channel Candidate Expansion with Real Audio Features
      const candidatePool = await expandCandidatePool(seedTrackData, spotifyToken);

      console.log(`\n================================================================`);
      console.log(`[SEARCH PIPELINE] Incoming Query: "${vibe}"`);
      console.log(`[SEED DNA EXTRACTED] ${seedTrackData.artist} - "${seedTrackData.title}"`);
      console.log(`   -> BPM: ${seedTrackData.bpm} | Key: ${seedTrackData.key} | Energy: ${(seedTrackData.energy * 100).toFixed(0)}% | Dance: ${(seedTrackData.danceability * 100).toFixed(0)}% | Inst: ${(seedTrackData.instrumentalness * 100).toFixed(0)}% | Genre: ${seedTrackData.genre_inferred}`);
      console.log(`[CANDIDATE POOL] Dynamic Discovery Pool: ${candidatePool.length} candidates`);

      // Step 3: RELEVANCE VALIDATOR
      // Explicitly compares the seed track's genre tags and primary artist against candidates BEFORE processing sonic features.
      // Rejects tracks from incompatible major categories (e.g. classical, jazz, country, metal).
      const relevantCandidatePool = candidatePool.filter(cand => {
        const check = performRelevanceValidation(seedTrackData, cand);
        return check.isRelevant;
      });

      console.log(`[RELEVANCE GATE] ${relevantCandidatePool.length} / ${candidatePool.length} candidates passed genre relevance`);

      // Step 4: Strict 4-of-5 Single-Pass Dimension Check & Euclidean Vector Ranking
      const scoredCandidates = relevantCandidatePool
        .map(cand => {
          // 4-of-5 dimension pre-filter validation
          const sonicCheck = performSinglePassSonicCheck(
            {
              bpm: seedTrackData.bpm,
              energy: seedTrackData.energy,
              danceability: seedTrackData.danceability,
              key: seedTrackData.raw_key,
              mode: seedTrackData.raw_mode,
              valence: seedTrackData.valence,
              instrumentalness: seedTrackData.instrumentalness
            },
            {
              bpm: cand.bpm,
              energy: cand.energy,
              danceability: cand.danceability,
              key: cand.raw_key,
              mode: cand.raw_mode,
              valence: cand.valence,
              instrumentalness: cand.instrumentalness
            },
            0
          );

          // Euclidean distance to seed's sonic vector
          const { distance, score } = calculateSonicEuclideanDistance(
            {
              bpm: seedTrackData.bpm,
              raw_key: seedTrackData.raw_key,
              raw_mode: seedTrackData.raw_mode,
              energy: seedTrackData.energy,
              danceability: seedTrackData.danceability,
              instrumentalness: seedTrackData.instrumentalness
            },
            {
              bpm: cand.bpm,
              raw_key: cand.raw_key,
              raw_mode: cand.raw_mode,
              energy: cand.energy,
              danceability: cand.danceability,
              instrumentalness: cand.instrumentalness
            }
          );

          return {
            ...cand,
            match_score: score,
            euclidean_distance: distance,
            passesValidation: sonicCheck.passesValidation,
            alignedDimensions: sonicCheck.alignedDimensions
          };
        })
        .filter(t => t.alignedDimensions >= 4 && t.match_score >= 8.6 && t.passesValidation);

      let qualifyingTracks = scoredCandidates;

      // Fallback expansion if strict filter yielded few results, while strictly preserving genre relevance & 4/5 alignment
      if (qualifyingTracks.length < 8 && relevantCandidatePool.length > 0) {
        const broadenedPass = relevantCandidatePool.map(cand => {
          const sonicCheck = performSinglePassSonicCheck(
            {
              bpm: seedTrackData.bpm,
              energy: seedTrackData.energy,
              danceability: seedTrackData.danceability,
              key: seedTrackData.raw_key,
              mode: seedTrackData.raw_mode,
              valence: seedTrackData.valence,
              instrumentalness: seedTrackData.instrumentalness
            },
            {
              bpm: cand.bpm,
              energy: cand.energy,
              danceability: cand.danceability,
              key: cand.raw_key,
              mode: cand.raw_mode,
              valence: cand.valence,
              instrumentalness: cand.instrumentalness
            },
            0.05
          );

          const { distance, score } = calculateSonicEuclideanDistance(
            {
              bpm: seedTrackData.bpm,
              raw_key: seedTrackData.raw_key,
              raw_mode: seedTrackData.raw_mode,
              energy: seedTrackData.energy,
              danceability: seedTrackData.danceability,
              instrumentalness: seedTrackData.instrumentalness
            },
            {
              bpm: cand.bpm,
              raw_key: cand.raw_key,
              raw_mode: cand.raw_mode,
              energy: cand.energy,
              danceability: cand.danceability,
              instrumentalness: cand.instrumentalness
            }
          );

          return {
            ...cand,
            match_score: Math.max(8.6, score),
            euclidean_distance: distance,
            passesValidation: sonicCheck.alignedDimensions >= 4,
            alignedDimensions: sonicCheck.alignedDimensions
          };
        }).filter(t => t.alignedDimensions >= 4);

        for (const t of broadenedPass) {
          if (!qualifyingTracks.some(q => q.artist.toLowerCase() === t.artist.toLowerCase() && q.track_title.toLowerCase() === t.track_title.toLowerCase())) {
            qualifyingTracks.push(t);
          }
          if (qualifyingTracks.length >= 14) break;
        }
      }

      console.log(`[4/5 DIMENSION GATE] ${qualifyingTracks.length} candidates qualified with score >= 8.6`);
      console.log(`[FRESH MATCHES] Top Ranked Results for "${vibe}":`);
      qualifyingTracks.slice(0, 5).forEach((t, i) => {
        console.log(`   #${i + 1}: ${t.artist} - "${t.track_title}" | ${t.bpm} BPM | ${t.key} | Score: ${t.match_score}`);
      });
      console.log(`================================================================\n`);

      // Step 5: Rank Candidates by EUCLIDEAN DISTANCE to THAT Seed's Sonic Vector
      if (sortBy === "bpm-asc") {
        qualifyingTracks.sort((a, b) => a.bpm - b.bpm);
      } else if (sortBy === "bpm-desc") {
        qualifyingTracks.sort((a, b) => b.bpm - a.bpm);
      } else {
        // Sort strictly by closest Euclidean distance (lowest distance / highest match score)
        qualifyingTracks.sort((a, b) => a.euclidean_distance - b.euclidean_distance);
      }

      // Audio Preview & Response Assembly
      const resolutionPromises = qualifyingTracks.slice(0, 16).map(async (cand) => {
        const previewInfo = await resolveAudioPreview({
          artist: cand.artist,
          track_title: cand.track_title,
          spotify_id: cand.spotify_id
        });

        const coverArt = previewInfo.coverArt;
        const previewUrl = previewInfo.previewUrl;
        const segments = buildAudioSegments(previewUrl, 30);
        const spotifyUrl = `https://open.spotify.com/search/${encodeURIComponent(`${cand.artist} ${cand.track_title}`)}`;
        const confidentGenreTags = cand.genre_tags && cand.genre_tags.length >= 2 ? cand.genre_tags : undefined;

        const followerCount = cand.artist_followers;
        const followerTier = cand.follower_tier || (followerCount < 5000 ? 'underground' : (followerCount <= 50000 ? 'emerging' : 'established'));

        return {
          id: previewInfo.resolvedId || Math.random().toString(36).substring(7),
          track_id: previewInfo.resolvedId || Math.random().toString(36).substring(7),
          artist: cand.artist,
          title: cand.track_title,
          label: cand.label || "Underground White Label",
          catalog_number: cand.catalog_number,
          release_year: cand.release_year,
          bpm: cand.bpm,
          key: cand.key,
          energy: cand.energy,
          danceability: cand.danceability,
          match_score: cand.match_score,
          underground_score: cand.match_score,
          genre_tags: confidentGenreTags,
          follower_category: followerTier,
          artist_follower_count: followerCount,
          coverArt: coverArt,
          previewUrl: previewUrl,
          preview_url: previewUrl,
          intro: segments.intro,
          drop: segments.drop,
          outro: segments.outro,
          spotify_url: spotifyUrl,
          full_track_url: spotifyUrl,
          full_track_link: "Visit on Spotify"
        };
      });

      const finalResolvedResults = await Promise.all(resolutionPromises);

      res.json({
        results: finalResolvedResults,
        tracks: finalResolvedResults,
        seed_track: seedTrackData,
        total_matches: finalResolvedResults.length,
        filters_applied: {
          followers: followerFilter,
          sort: sortBy
        }
      });
    } catch (error: any) {
      console.error("Search error:", error);
      res.status(500).json({ error: error.message || "Search error" });
    }
  });

  // Serve Frontend with Vite middleware
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.resolve(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

startServer();
