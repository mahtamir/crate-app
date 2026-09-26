import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import dotenv from "dotenv";
import { analyzeQuery } from "./engine/analyze";
import { growLibraryAround } from "./engine/discover";
import { describeSource, findMatches, LOOSE_MIN_SCORE, STRICT_MIN_SCORE, toCamelot, trackConfidence } from "./engine/match";
import * as db from "./engine/db";
import * as deezer from "./engine/deezer";
import { artistsOverlap } from "./engine/normalize";
import type { AnalyzedTrack } from "./engine/types";

dotenv.config();

function followerTier(fans: number | null): "underground" | "emerging" | "established" | undefined {
  if (fans === null) return undefined;
  return fans < 5000 ? "underground" : fans <= 50000 ? "emerging" : "established";
}

function orUndefined<T>(v: T | null): T | undefined {
  return v === null ? undefined : v;
}

/**
 * Makes sure a track has a playable preview and cover art. Deezer preview links expire after about
 * a day, and tracks added from the ReccoBeats catalog get their Deezer link (by ISRC) the first time
 * they are shown. Returns the track unchanged if Deezer doesn't have it.
 */
async function withPlayback(t: AnalyzedTrack): Promise<AnalyzedTrack> {
  if (t.deezerId && !deezer.previewExpired(t.previewUrl)) return t;
  try {
    const dz = t.deezerId
      ? await deezer.getTrack(t.deezerId)
      : t.isrc ? await deezer.getTrackByIsrc(t.isrc) : null;
    const credited = [dz?.artist.name ?? "", ...(dz?.contributors ?? []).map((c) => c.name)];
    if (!dz || (!t.deezerId && !artistsOverlap(t.artist, credited))) return t;
    return db.attachDeezer(t.id, dz.id, dz.artist.id, dz.preview || null, deezer.coverOf(dz));
  } catch {
    return t;
  }
}

function spotifyUrl(t: AnalyzedTrack): string {
  return t.spotifyId
    ? `https://open.spotify.com/track/${t.spotifyId}`
    : `https://open.spotify.com/search/${encodeURIComponent(`${t.artist} ${t.title}`)}`;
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
      // Only Deezer's preview CDN: otherwise this route would fetch any URL for anyone who can reach the server
      let host: string;
      try {
        const parsed = new URL(audioUrl);
        if (parsed.protocol !== "https:") throw new Error("not https");
        host = parsed.hostname;
      } catch {
        return res.status(400).json({ error: "Invalid audio url" });
      }
      if (!host.endsWith(".dzcdn.net")) {
        return res.status(403).json({ error: "Audio host not allowed" });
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

  // SEARCH: analyze the seed (database first), grow the library around it, match against the library
  app.post("/api/search", async (req, res) => {
    try {
      const query = typeof req.body?.vibe === "string" ? req.body.vibe.trim() : "";
      if (!query) {
        return res.status(400).json({ error: "Type an artist and track title to search." });
      }
      const sortBy = req.body?.filters?.sort || "match";
      const followerFilter = (req.body?.filters?.followers || "any").toLowerCase();
      const looseMatches = Boolean(req.body?.filters?.looseMatches);
      const minScore = looseMatches ? LOOSE_MIN_SCORE : STRICT_MIN_SCORE;

      console.log(`\n[SEARCH] "${query}"`);
      const outcome = await analyzeQuery(query);
      for (const a of outcome.attempts) {
        console.log(`   ${a.step.padEnd(26)} ${a.outcome}${a.detail ? `  (${a.detail})` : ""}`);
      }

      if (outcome.status !== "analyzed") {
        const message = outcome.status === "not-found"
          ? `No data available for "${query}" yet.`
          : `No data available for "${outcome.artist} - ${outcome.title}" yet.`;
        console.log(`   -> ${message}`);
        return res.json({
          results: [],
          tracks: [],
          seed_track: null,
          total_matches: 0,
          message,
          analysis_attempts: outcome.attempts,
        });
      }

      const seed = outcome.track;
      const growth = await growLibraryAround(seed);
      console.log(`   library growth: ${growth.skipped ?? `+${growth.added} new (${growth.tracksSeen} seen from ${growth.artistsScanned} artists, ${growth.alreadyStored} already stored, ${growth.withoutData} without data)`}`);
      for (const err of growth.errors) console.log(`   growth error: ${err}`);

      // The match-score floor exists to hide weak matches, not to hide the search entirely: on a
      // young or thin part of the library (e.g. right after this artist's first-ever search), even
      // the loose floor can have nothing above it yet. Fall back to the best available candidates in
      // the BPM window rather than showing nothing, and say plainly that they're below the usual bar.
      let matches = findMatches(seed, sortBy, minScore);
      let belowUsualBar = false;
      if (matches.length === 0) {
        matches = findMatches(seed, sortBy, 0);
        belowUsualBar = matches.length > 0;
      }
      const librarySize = db.countTracks();
      console.log(`   seed: ${seed.artist} - ${seed.title} | ${seed.bpm} BPM | key ${toCamelot(seed.pitch, seed.mode) ?? "unknown"} | energy ${seed.energy ?? "unknown"} | source ${seed.source}`);
      console.log(`   ${matches.length} matches (min score ${minScore}${looseMatches ? ", loose" : ""}${belowUsualBar ? ", fell back below floor" : ""}) from a library of ${librarySize} tracks`);

      const [seedTrackRow, ...matchRows] = await Promise.all([seed, ...matches.map((m) => m.track)].map(withPlayback));

      const results = matches.map((m, i) => {
        const t = matchRows[i];
        const previewUrl = t.previewUrl;
        return {
          id: `db-${t.id}`,
          track_id: `db-${t.id}`,
          artist: t.artist,
          title: t.title,
          release_year: t.releaseDate ? Number(t.releaseDate.slice(0, 4)) : undefined,
          bpm: Math.round(t.bpm),
          key: orUndefined(toCamelot(t.pitch, t.mode)),
          energy: orUndefined(t.energy),
          danceability: orUndefined(t.danceability),
          valence: orUndefined(t.valence),
          acousticness: orUndefined(t.acousticness),
          instrumentalness: orUndefined(t.instrumentalness),
          match_score: m.score,
          underground_score: m.score,
          confidence: m.confidence,
          match_reasoning: `Compared on ${m.compared.join(", ")}; ${m.bpmDelta.toFixed(1)} BPM apart.`,
          confidence_reasoning: `Measured on both: ${m.compared.join(", ")}. Data: ${describeSource(t.source)} (this track), ${describeSource(seed.source)} (your search).`,
          follower_category: followerTier(t.artistFans),
          artist_follower_count: orUndefined(t.artistFans),
          coverArt: t.coverUrl,
          previewUrl,
          preview_url: previewUrl,
          spotify_url: spotifyUrl(t),
          full_track_url: spotifyUrl(t),
          full_track_link: "Visit on Spotify",
          analysis_source: t.source,
          analyzed_at: t.analyzedAt,
        };
      });

      const seedTrack = {
        id: `db-${seed.id}`,
        artist: seed.artist,
        title: seed.title,
        bpm: Math.round(seed.bpm),
        key: orUndefined(toCamelot(seed.pitch, seed.mode)),
        energy: orUndefined(seed.energy),
        danceability: orUndefined(seed.danceability),
        valence: orUndefined(seed.valence),
        instrumentalness: orUndefined(seed.instrumentalness),
        coverArt: seedTrackRow.coverUrl,
        previewUrl: seedTrackRow.previewUrl,
        spotify_url: seed.spotifyId ? spotifyUrl(seed) : undefined,
        analysis_source: seed.source,
        analyzed_at: seed.analyzedAt,
        from_cache: outcome.fromCache,
        confidence: trackConfidence(seed),
        confidence_reasoning: `Measured: ${["BPM", seed.pitch !== null ? "key" : null, seed.energy !== null ? "energy" : null, seed.danceability !== null ? "danceability" : null].filter(Boolean).join(", ")}. Data: ${describeSource(seed.source)}.`,
        best_match_score: matches.length > 0 ? Math.max(...matches.map((m) => m.score)) : undefined,
      };

      res.json({
        results,
        tracks: results,
        seed_track: seedTrack,
        total_matches: results.length,
        library_size: librarySize,
        message: results.length === 0
          ? `Analyzed "${seed.artist} - ${seed.title}" (${Math.round(seed.bpm)} BPM), but nothing in the library (${librarySize} tracks) is within mixing range yet. The library grows with every search.`
          : belowUsualBar
            ? `These are the closest tracks found for "${seed.artist} - ${seed.title}" - weaker than the usual ${minScore}+ match quality, since the library around this artist is still small. Search it again later as the library grows.`
            : undefined,
        analysis_attempts: outcome.attempts,
        library_growth: growth,
        filters_applied: { followers: followerFilter, sort: sortBy, loose_matches: looseMatches, min_match_score: belowUsualBar ? 0 : minScore },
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
