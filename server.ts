import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import dotenv from "dotenv";
import { analyzeQuery } from "./engine/analyze";
import { growLibraryAround } from "./engine/discover";
import { findMatches, toCamelot } from "./engine/match";
import * as db from "./engine/db";
import * as deezer from "./engine/deezer";
import { artistsOverlap } from "./engine/normalize";
import type { AnalyzedTrack } from "./engine/types";

dotenv.config();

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

      const matches = findMatches(seed, sortBy);
      const librarySize = db.countTracks();
      console.log(`   seed: ${seed.artist} - ${seed.title} | ${seed.bpm} BPM | key ${toCamelot(seed.pitch, seed.mode) ?? "unknown"} | energy ${seed.energy ?? "unknown"} | source ${seed.source}`);
      console.log(`   ${matches.length} matches from a library of ${librarySize} tracks`);

      const [seedTrackRow, ...matchRows] = await Promise.all([seed, ...matches.map((m) => m.track)].map(withPlayback));

      const results = matches.map((m, i) => {
        const t = matchRows[i];
        const previewUrl = t.previewUrl;
        const segments = buildAudioSegments(previewUrl, 30);
        return {
          id: `db-${t.id}`,
          track_id: `db-${t.id}`,
          artist: t.artist,
          title: t.title,
          label: "",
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
          match_reasoning: `Compared on ${m.compared.join(", ")}; ${m.bpmDelta.toFixed(1)} BPM apart.`,
          follower_category: followerTier(t.artistFans),
          artist_follower_count: orUndefined(t.artistFans),
          coverArt: t.coverUrl,
          previewUrl,
          preview_url: previewUrl,
          intro: segments.intro,
          drop: segments.drop,
          outro: segments.outro,
          spotify_url: spotifyUrl(t),
          full_track_url: spotifyUrl(t),
          full_track_link: "Visit on Spotify",
          analysis_source: t.source,
          analyzed_at: t.analyzedAt,
        };
      });

      const seedTrack = {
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
      };

      res.json({
        results,
        tracks: results,
        seed_track: seedTrack,
        total_matches: results.length,
        library_size: librarySize,
        message: results.length === 0
          ? `Analyzed "${seed.artist} - ${seed.title}" (${Math.round(seed.bpm)} BPM), but nothing in the library (${librarySize} tracks) is within mixing range yet. The library grows with every search.`
          : undefined,
        analysis_attempts: outcome.attempts,
        library_growth: growth,
        filters_applied: { followers: followerFilter, sort: sortBy },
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
