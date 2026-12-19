import express from "express";
import compression from "compression";
import path from "path";
import { createServer as createViteServer } from "vite";
import axios from "axios";
import dotenv from "dotenv";
import { analyzeArtistId, analyzeDeezerId, analyzeQuery, hasUpstreamError } from "./engine/analyze";
import { backfillPreviews, backfillReleases, growLibraryAround } from "./engine/discover";
import { describeSource, findMatches, lastSoundOutcome, toCamelot, toKeyName, trackConfidence, type MatchPriority } from "./engine/match";
import { SOUND_HEAD } from "./engine/sound";
import * as lab from "./engine/lab";
import * as insights from "./engine/insights";
import * as db from "./engine/db";
import * as deezer from "./engine/deezer";
import * as access from "./engine/access";
import * as feedback from "./engine/feedback";
import * as saved from "./engine/saved";
import * as playlists from "./engine/playlists";
import { likeCount } from "./engine/pickLikes";
import * as pickHearts from "./engine/pickHearts";
import * as artistList from "./engine/artistList";
import * as taste from "./engine/taste";
import { artistSize, filterByFollowers, parseTier } from "./engine/filter";
import { labelBio } from "./engine/labelBios";
import { getBrowsePayload, styleForDisplay } from "./engine/labelBrowse";
import { artistsOverlap } from "./engine/normalize";
import type { AnalyzedTrack } from "./engine/types";
import { MAX_QUERY_CHARS, cleanQuery } from "./engine/query";
import { slidingLimiter } from "./engine/limit";
import { guestLinkOn } from "./engine/guest";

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
/** What one page of matches holds - what the app shows before anyone taps "dig deeper". */
const PAGE_SIZE = 16;
/** Pages sent in one search, so paging is instant instead of a round trip over a slow connection. */
const MATCHES_SENT = PAGE_SIZE * 4;
/** How deep to rank before counting. Beyond this the count reads "200+" and nobody digs that far. */
const RANKED_CEILING = 400;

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

/** A stored track in the shape the app's Track type expects, with no match context (no score, no tempo relation). Used by the artist page. */
function plainApiTrack(t: AnalyzedTrack) {
  return {
    id: `db-${t.id}`,
    track_id: `db-${t.id}`,
    artist: t.artist,
    title: t.title,
    release_year: t.releaseDate ? Number(t.releaseDate.slice(0, 4)) || undefined : undefined,
    bpm: Math.round(t.bpm),
    key: orUndefined(toCamelot(t.pitch, t.mode)),
    key_name: orUndefined(toKeyName(t.pitch, t.mode)),
    energy: orUndefined(t.energy),
    danceability: orUndefined(t.danceability),
    valence: orUndefined(t.valence),
    acousticness: orUndefined(t.acousticness),
    instrumentalness: orUndefined(t.instrumentalness),
    loudness: orUndefined(t.loudness),
    album_title: orUndefined(t.albumTitle),
    label: orUndefined(t.label?.trim() || null),
    coverArt: t.coverUrl,
    previewUrl: t.previewUrl,
    preview_url: t.previewUrl,
    spotify_url: spotifyUrl(t),
    full_track_url: spotifyUrl(t),
    full_track_link: "Visit on Spotify",
    analysis_source: t.source,
    analyzed_at: t.analyzedAt,
  };
}

function spotifyUrl(t: AnalyzedTrack): string {
  return t.spotifyId
    ? `https://open.spotify.com/track/${t.spotifyId}`
    : `https://open.spotify.com/search/${encodeURIComponent(`${t.artist} ${t.title}`)}`;
}

async function startServer() {
  const app = express();
  // Most hosting platforms assign their own port via this variable and route traffic to it;
  // a hardcoded port would mean the deployed app never receives any requests.
  const PORT = Number(process.env.PORT) || 3000;

  // The front end is 460KB of JavaScript and was going out uncompressed, which is most of what a
  // tester on a VPN waits for on their first visit; gzipped it is about 133KB. Audio and images are
  // already compressed formats and are skipped automatically, so this only touches text.
  app.use(compression());
  app.use(express.json({ limit: "10mb" })); // feedback attachments (photo/voice) ride in as base64 JSON

  // What the app should show, read once when it starts. Public and holds nothing secret; if it cannot be read the
  // app shows everything, as it always did. CRATE_HIDE_SCORES=1 stops the app SHOWING the match score: the score is
  // still worked out, stored and sent with every match, so nothing is lost and it can be switched back on.
  app.get("/api/ui-config", (_req, res) => {
    // CRATE_LABEL_PAGES=1 turns on tappable label names and the label page (artists on a label). Off, nothing is tappable
    // and the page's route answers 404.
    // CRATE_ARTIST_PAGES=1 turns on tappable artist names and the artist page (their tracks in Crate's library).
    // CRATE_COMFORT=1 turns on the bigger-text, bigger-tap-target look (a "comfort" class on the page; every comfort: size in the app starts to apply).
    // Off, the app looks exactly as before.
    // CRATE_PLAYLISTS=1 turns on playlists inside Saved (named, ordered lists of saved tracks). Off, Saved looks and works exactly as before
    // and the playlist routes answer 404.
    res.json({ hideScores: process.env.CRATE_HIDE_SCORES === "1", labelPages: process.env.CRATE_LABEL_PAGES === "1", artistPages: process.env.CRATE_ARTIST_PAGES === "1", newHome: process.env.CRATE_NEW_HOME === "1", playlists: process.env.CRATE_PLAYLISTS === "1", comfort: process.env.CRATE_COMFORT === "1" });
  });

  // THE DOOR. The invite screen only lives in the browser; these routes used to answer anyone who could
  // reach the server. Every call the app makes already carries the tester's device id, so the check is
  // "is this device one we issued?" - the same check the saved-tracks and taste-test routes make.
  //
  // It is OFF by default so that turning this code on changes nothing for anyone. It always writes one
  // "[GATE]" line when a call comes without a known device, so the log shows whether a real tester ever
  // hits it BEFORE it is switched on. CRATE_REQUIRE_DEVICE=1 refuses those calls. Only exactly "1"
  // counts: "0" or "true" do not switch it on.
  const deviceGateOn = () => process.env.CRATE_REQUIRE_DEVICE === "1";
  const passesGate = (deviceId: string, route: string): boolean => {
    const known = !!deviceId && !!access.findDevice(deviceId);
    if (!known) {
      console.log(`[GATE] ${route}: ${deviceId ? "device id not known to this server" : "no device id"} - ${deviceGateOn() ? "refused" : "allowed, CRATE_REQUIRE_DEVICE is off"}`);
    }
    return known || !deviceGateOn();
  };
  const NOT_SIGNED_IN = "This device isn't signed in. Open your invite link, or sign in with your pass.";
  // No tester writes ten feedback messages in ten minutes; a stuck button or a script does.
  const feedbackLimiter = slidingLimiter(10 * 60 * 1000, 10);

  // The label page: the artists who have playable tracks on a label, from what Crate holds (not the label's full catalogue),
  // with their fan count and newest release date where known. Read-only and never calls an outside service. Off unless
  // CRATE_LABEL_PAGES=1 (then 404, as if the route did not exist). A tap on a label is logged as "label_open" for known devices.
  app.get("/api/label", (req, res) => {
    if (process.env.CRATE_LABEL_PAGES !== "1") return res.status(404).json({ error: "Not available." });
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
    if (!passesGate(deviceId, "label")) return res.status(403).json({ error: NOT_SIGNED_IN });
    const name = typeof req.query.name === "string" ? req.query.name.trim().slice(0, 120) : "";
    if (!name) return res.status(400).json({ error: "Which label?" });
    const page = db.labelArtists(name);
    if (deviceId && access.findDevice(deviceId)) access.logEvent(deviceId, "label_open", name.slice(0, 100));
    // The fan count never leaves the server on this page: each artist carries a size title instead (hidden gem / rising /
    // established, or null when not known). No dates either: the page is a plain roster.
    res.json({
      label: name,
      // A short hand-written bio for the biggest labels (engine/labelBios.ts); null for every other label.
      bio: labelBio(name),
      // Where / since when / style from MusicBrainz, saved by `npm run labelinfo`; null unless that lookup passed every check.
      info: db.labelInfoGet(name),
      // What the library itself says about the label's music (genres, usual tempo, years): computed for every label.
      facts: page.facts,
      // CRATE_LABEL_BROWSER=1 (the same switch as the new Label Hunting list): the label's styles and home country from Discogs, under the same strong-match rule.
      ...(process.env.CRATE_LABEL_BROWSER === "1" ? styleForDisplay(db.labelStyleGet(name), process.env.CRATE_LABEL_STYLE_WEAK === "1") : {}),
      totalArtists: page.totalArtists,
      totalTracks: page.totalTracks,
      cover: page.cover,
      artists: page.artists.map((a) => ({ name: a.name, size: artistSize(a.fans), cover: a.cover })),
    });
  });

  // The artist page: one artist's playable tracks, from what Crate holds (not their full catalogue), with the labels they
  // appear on. An artist is a NAME (the first-named artist of a credit): found by `name` (the label page hands that over), from one of
  // their tracks (a card hands over its "db-<id>"), or by a Deezer artist id (older callers). Read-only; never calls an outside service. Off unless CRATE_ARTIST_PAGES=1 (then 404). A tap is logged as
  // "artist_open" for known devices.
  app.get("/api/artist", async (req, res) => {
    if (process.env.CRATE_ARTIST_PAGES !== "1") return res.status(404).json({ error: "Not available." });
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
    if (!passesGate(deviceId, "artist")) return res.status(403).json({ error: NOT_SIGNED_IN });
    const rawTrack = typeof req.query.trackId === "string" ? req.query.trackId : "";
    const rawArtist = typeof req.query.artistId === "string" ? req.query.artistId : "";
    const trackId = /^(db-)?\d{1,12}$/.test(rawTrack) ? Number(rawTrack.replace(/^db-/, "")) : undefined;
    const artistId = /^\d{1,12}$/.test(rawArtist) ? Number(rawArtist) : undefined;
    const name = typeof req.query.name === "string" ? req.query.name.trim().slice(0, 120) : "";
    if (trackId === undefined && artistId === undefined && !name) return res.status(400).json({ error: "Which artist?" });
    const page = db.artistPage({ name: name || undefined, trackId, artistId });
    if (!page) return res.status(404).json({ error: "No playable tracks from this artist are in Crate." });

    // CRATE_ARTIST_CATALOGUE=1: the profile shows the SAME list as the search screen (engine/artistList.ts) - Deezer's list for the artist plus
    // what Crate holds - with each song either "in Crate" (the tracks below) or "not analysed yet" (`catalogue.rows`). ?albumsOffset=10 asks for the
    // next, older ten albums. Deezer being slow, refusing, or failing never breaks the profile: it just comes back without the extra songs.
    const catalogueOn = artistList.catalogueOn();
    const rawOffset = Number(req.query.albumsOffset);
    const albumsOffset = catalogueOn && Number.isFinite(rawOffset) ? Math.max(0, Math.min(90, Math.floor(rawOffset / 10) * 10)) : 0;
    if (deviceId && albumsOffset === 0 && access.findDevice(deviceId)) access.logEvent(deviceId, "artist_open", page.name.slice(0, 100));
    let libraryTracks = page.tracks;
    let addedFromLibrary = 0;
    let catalogue: { rows: unknown[]; hasMore: boolean; offset: number } | null = null;
    let catalogueNote: "busy" | "unavailable" | null = null;
    if (catalogueOn && page.deezerArtistId !== null) {
      try {
        let timer: NodeJS.Timeout | undefined;
        const cat = await Promise.race([
          artistList.pageWithoutRepeats(page.deezerArtistId, page.name, albumsOffset),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Deezer took too long")), 6000); }),
        ]).finally(() => clearTimeout(timer));
        const m = artistList.matchLibrary(cat.rows, page.tracks, db.findByDeezerId);
        libraryTracks = [...page.tracks, ...m.added];
        addedFromLibrary = m.added.length;
        // A play link inside a kept list can be a day old; one that has run out is left off (the row is still there, just without its play button).
        catalogue = { rows: m.notYet.map((r) => ({ ...r, preview: deezer.previewExpired(r.preview) ? null : r.preview })), hasMore: cat.hasMore, offset: albumsOffset };
      } catch (e) {
        catalogueNote = e instanceof artistList.CatalogueBusy ? "busy" : "unavailable";
        console.log(`[CATALOGUE] ${page.name}: profile without Deezer's list (${catalogueNote}: ${e instanceof Error ? e.message : e})`);
      }
    } else if (catalogueOn) {
      catalogueNote = "unavailable";
    }
    res.json({
      name: page.name,
      size: artistSize(page.fans),
      // The raw follower count. Match cards deliberately never show this (STATE.md); the artist
      // page is a different context and Mahta asked for the real number here (2026-11-15).
      fans: page.fans,
      tags: page.tags,
      labels: page.labels.map((l) => l.name),
      totalTracks: page.totalTracks + addedFromLibrary + (catalogue?.rows.length ?? 0),
      tracks: libraryTracks.map(plainApiTrack),
      ...(catalogueOn ? { catalogue, catalogueNote } : {}),
    });
  });

  // Surprise Me / Shuffle - CRATE_NEW_HOME only (then 404, as if the route did not exist). One
  // random underground track, excluding whatever the client has already seen this session
  // (?exclude=db-1,db-2,...) so hitting Shuffle never repeats. A tap is logged as "surprise_open"
  // for known devices.
  app.get("/api/surprise", (req, res) => {
    if (process.env.CRATE_NEW_HOME !== "1") return res.status(404).json({ error: "Not available." });
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
    if (!passesGate(deviceId, "surprise")) return res.status(403).json({ error: NOT_SIGNED_IN });
    const rawExclude = typeof req.query.exclude === "string" ? req.query.exclude : "";
    const excludeIds = rawExclude.split(",")
      .map((s) => Number(s.replace(/^db-/, "")))
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 200);
    const track = db.surprisePick(excludeIds);
    if (!track) return res.status(404).json({ error: "Nothing to surprise you with right now." });
    if (deviceId && access.findDevice(deviceId)) access.logEvent(deviceId, "surprise_open", `db-${track.id}`);
    res.json({ track: plainApiTrack(track) });
  });

  // Browse Labels / Artists Crate Found (home doors) - CRATE_NEW_HOME only. Read-only, no outside calls.
  app.get("/api/labels", (req, res) => {
    if (process.env.CRATE_NEW_HOME !== "1") return res.status(404).json({ error: "Not available." });
    // CRATE_LABEL_BROWSER=1: the whole list with styles, country and artist counts (engine/labelBrowse.ts). Off: the old top-60 answer, unchanged.
    if (process.env.CRATE_LABEL_BROWSER === "1") {
      return res.json(getBrowsePayload(() => db.labelBrowseInputs(3), { includeWeak: process.env.CRATE_LABEL_STYLE_WEAK === "1" }));
    }
    res.json({ labels: db.labelsBrowse(3, 60) });
  });

  app.get("/api/home-artists", (req, res) => {
    if (process.env.CRATE_NEW_HOME !== "1") return res.status(404).json({ error: "Not available." });
    res.json({ artists: db.dailyArtistPicks(10) });
  });

  // Admin: the hand-picked artist pool. Always open (same reasoning as the daily-pick admin routes)
  // so Mahta can build the pool before turning CRATE_NEW_HOME on for testers.
  app.get("/api/admin/curated-artists", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json({ artists: db.listCuratedArtists() });
  });

  app.post("/api/admin/curated-artists", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const name = typeof req.body?.artist === "string" ? req.body.artist.trim().slice(0, 120) : "";
    const result = db.addCuratedArtist(name);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/admin/curated-artists/remove", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const name = typeof req.body?.artist === "string" ? req.body.artist.trim() : "";
    db.removeCuratedArtist(name);
    res.json({ ok: true });
  });

  // Mahta's Pick. The public read is CRATE_NEW_HOME only; the admin routes stay open so she can set
  // and check it from the dashboard before deciding to flip the switch on for testers.
  app.get("/api/daily-pick", (req, res) => {
    if (process.env.CRATE_NEW_HOME !== "1") return res.status(404).json({ error: "Not available." });
    const pick = db.getDailyPick();
    // `likes` is the small count under the heart (engine/pickLikes.ts). The viewer's own save is added by the app.
    const viewer = typeof req.query.deviceId === "string" && req.query.deviceId ? req.query.deviceId.slice(0, 100) : null;
    res.json({ pick: pick ? { track: plainApiTrack(pick.track), note: pick.note, setAt: pick.setAt, likes: likeCount(pick.setAt, `db-${pick.track.id}`, viewer, saved.countSavedSince) } : null });
  });

  app.get("/api/admin/daily-pick", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const pick = db.getDailyPick();
    res.json({ pick: pick ? { track: plainApiTrack(pick.track), note: pick.note, setAt: pick.setAt } : null });
  });

  // Resolves a typed "artist - title" through the same pipeline a search uses, then sets it as
  // today's pick - never used as a seed, just stored and shown. Overwrites whatever pick exists
  // and resets its 24h clock.
  app.post("/api/admin/daily-pick", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const query = typeof req.body?.query === "string" ? req.body.query.trim().slice(0, 200) : "";
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 140) || null : null;
    if (!query) return res.status(400).json({ error: "Type an artist and track title." });
    const outcome = await analyzeQuery(query);
    if (outcome.status !== "analyzed") return res.status(404).json({ error: "Couldn't find that track - try the exact artist and title." });
    db.setDailyPick(outcome.track.id, note);
    res.json({ ok: true, track: plainApiTrack(outcome.track) });
  });

  // Feedback tab, "Your pick": who has it hearted now, and every heart and un-heart since this was added.
  app.get("/api/admin/pick-hearts", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const p = db.getDailyPick();
    const pick = p ? { itemId: `db-${p.track.id}`, label: `${p.track.artist} \u2013 ${p.track.title}`, setAt: p.setAt } : null;
    const savers = pick ? saved.listSaversSince(pick.itemId, pick.setAt) : [];
    const events = access.listEventsOfTypes([pickHearts.PICK_HEART, pickHearts.PICK_UNHEART], 300);
    res.json(pickHearts.buildReport(pick, savers, events, (id) => access.findDevice(id)?.name ?? null));
  });

  app.post("/api/admin/daily-pick/clear", (req, res) => {
    if (!requireAdmin(req, res)) return;
    db.clearDailyPick();
    res.json({ ok: true });
  });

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

      // A Deezer preview link is signed and dies after a few hours, but a saved track keeps the link
      // it was saved with - so opening the Saved list the next day meant every clip 403'd, which the
      // app showed as "unavailable" sections that would not play. The signature expires; the path is
      // the file's own hash and never changes, so an expired link still says which track it belongs
      // to. Re-sign it here rather than at every call site: this proxy is the one door all audio goes
      // through, and only a clip somebody actually plays costs a lookup.
      let streamUrl = audioUrl;
      if (deezer.previewExpired(audioUrl)) {
        const known = db.findByPreviewPath(new URL(audioUrl).pathname);
        if (known) {
          const refreshed = await withPlayback(known);
          if (refreshed.previewUrl && !deezer.previewExpired(refreshed.previewUrl)) {
            streamUrl = refreshed.previewUrl;
            console.log(`[AUDIO] refreshed expired preview for ${refreshed.artist} - ${refreshed.title}`);
          }
        }
      }

      // Safari's <audio> element loads progressively via range requests, and expects a real 206
      // Partial Content reply - not forwarding the client's Range header (and always answering 200)
      // is exactly the kind of thing Safari on iOS silently refuses to play from, with no error
      // event fired: the element just never starts, which reads as "no sound" with nothing to debug.
      const range = req.headers.range;
      const response = await axios.get(streamUrl, {
        responseType: "stream",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          ...(typeof range === "string" ? { Range: range } : {}),
        },
        timeout: 8000,
        validateStatus: (status) => status === 200 || status === 206,
      });

      const contentType = response.headers["content-type"];
      if (typeof contentType === "string") {
        res.setHeader("Content-Type", contentType);
      } else {
        res.setHeader("Content-Type", "audio/mp4");
      }
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("Accept-Ranges", "bytes");
      const contentLength = response.headers["content-length"];
      if (typeof contentLength === "string" || typeof contentLength === "number") {
        res.setHeader("Content-Length", contentLength);
      }
      const contentRange = response.headers["content-range"];
      if (typeof contentRange === "string") {
        res.setHeader("Content-Range", contentRange);
      }
      res.status(response.status);
      response.data.pipe(res);
    } catch (err: any) {
      res.status(502).json({ error: "Failed to stream audio preview" });
    }
  });

  // BETA ACCESS: invite codes, anonymous devices, and referral invites. See engine/access.ts.
  app.post("/api/access/check-code", (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const row = access.findCode(code);
    if (!row) return res.json({ valid: false });
    // An already-redeemed code is still valid: it lets its owner back in on another browser.
    if (row.redeemed_device_id) return res.json({ valid: true, alreadyRedeemed: true, name: row.redeemed_name });
    // A personal code already has its owner's name attached at creation - no need to ask them for
    // it again. A referral code doesn't know who redeems it until they say, so it still asks.
    res.json({ valid: true, kind: row.kind, name: row.kind === "personal" ? row.label : undefined });
  });

  // THE PORTFOLIO LINK (/try): lets anyone in with no code, name or pass, as their own "Guest" device. Off unless
  // CRATE_GUEST_LINK=1 (then 404, and /try shows the normal invite screen). One cap for all guests together, not per
  // address, because behind a proxy every visitor can share one address: a script can't fill the devices table, and
  // real portfolio traffic is nowhere near it. See engine/guest.ts for everything a guest can and cannot do.
  const guestLimiter = slidingLimiter(60 * 60 * 1000, 30);
  app.post("/api/access/guest", (req, res) => {
    if (!guestLinkOn()) return res.status(404).json({ error: "Not available." });
    if (!guestLimiter.allow("all")) {
      console.log("[GUEST] new guest refused: 30 this hour already");
      return res.status(429).json({ error: "Lots of visitors right now. Try again in a little while." });
    }
    const guest = access.createGuestDevice();
    console.log(`[GUEST] new guest ${guest.deviceId.slice(0, 8)}`);
    res.json(guest);
  });

  app.post("/api/access/redeem", (req, res) => {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const deviceId = typeof req.body?.deviceId === "string" ? req.body.deviceId : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 40) : "";
    if (!code || !deviceId) {
      return res.status(400).json({ error: "Code and device id are required." });
    }
    const result = access.redeemCode(code, deviceId, name);
    if (result.status === "invalid") return res.status(404).json({ error: "That invite code isn't valid." });
    if (result.status === "needs_name") return res.status(400).json({ error: "A name is required." });
    res.json({ deviceId: result.deviceId, name: result.name, returning: result.returning });
  });

  // A 4-6 digit pass is short enough to guess by hand given unlimited tries, so wrong guesses are
  // capped per address. Only wrong ones count - a correct pass always gets in and also clears the
  // counter, so someone entering their own real pass a bunch of times across a few devices (which
  // is exactly what testing on a phone, a home-screen install, and a browser looks like) is never
  // the thing that trips this. In-memory is enough here: a restart clearing it is not worth a table.
  const failedPassAttempts = new Map<string, { count: number; firstAt: number }>();
  const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
  const MAX_FAILED_ATTEMPTS = 12;

  const isBlocked = (ip: string): boolean => {
    const seen = failedPassAttempts.get(ip);
    if (!seen) return false;
    if (Date.now() - seen.firstAt > ATTEMPT_WINDOW_MS) {
      failedPassAttempts.delete(ip);
      return false;
    }
    return seen.count >= MAX_FAILED_ATTEMPTS;
  };

  const recordFailedAttempt = (ip: string): void => {
    const now = Date.now();
    const seen = failedPassAttempts.get(ip);
    if (!seen || now - seen.firstAt > ATTEMPT_WINDOW_MS) {
      failedPassAttempts.set(ip, { count: 1, firstAt: now });
    } else {
      seen.count += 1;
    }
  };

  app.post("/api/access/set-pass", (req, res) => {
    const deviceId = typeof req.body?.deviceId === "string" ? req.body.deviceId : "";
    const pass = typeof req.body?.pass === "string" ? req.body.pass : "";
    const result = access.setDevicePass(deviceId, pass);
    if (result === "invalid") {
      return res.status(400).json({ error: "Pick 4-6 digits that aren't all the same or in a row." });
    }
    if (result === "taken") return res.status(409).json({ error: "Someone already uses that one. Try another." });
    if (result === "unknown_device") return res.status(404).json({ error: "Unknown device." });
    res.json({ ok: true });
  });

  app.post("/api/access/login-pass", (req, res) => {
    const pass = typeof req.body?.pass === "string" ? req.body.pass : "";
    const ip = req.ip || "unknown";
    if (isBlocked(ip)) {
      return res.status(429).json({ error: "Too many wrong tries. Wait a few minutes and try again." });
    }
    const device = access.findDeviceByPass(pass);
    if (!device) {
      recordFailedAttempt(ip);
      return res.status(404).json({ error: "That pass doesn't match anyone. Check it, or use your invite link." });
    }
    failedPassAttempts.delete(ip);
    access.touchDevice(device.device_id);
    res.json({ deviceId: device.device_id, name: device.name });
  });

  app.get("/api/access/my-pass", (req, res) => {
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
    if (!deviceId) return res.status(400).json({ error: "Device id required." });
    // guest: the portfolio link's visitors are never asked to set a pass (see engine/guest.ts).
    res.json({ pass: access.getDevicePass(deviceId), guest: access.isGuest(deviceId) });
  });

  app.post("/api/access/ping", (req, res) => {
    const deviceId = typeof req.body?.deviceId === "string" ? req.body.deviceId : "";
    if (deviceId) access.touchDevice(deviceId);
    res.json({ ok: true });
  });

  app.get("/api/access/invite-status", (req, res) => {
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
    const status = deviceId ? access.getInviteStatus(deviceId) : null;
    if (!status) return res.status(404).json({ error: "Unknown device." });
    res.json(status);
  });

  app.post("/api/access/generate-invite", (req, res) => {
    const deviceId = typeof req.body?.deviceId === "string" ? req.body.deviceId : "";
    const result = access.generateInviteCode(deviceId);
    if (result.status === "unknown_device") return res.status(404).json({ error: "Unknown device." });
    if (result.status === "no_slots") return res.status(409).json({ error: "No invites left." });
    res.json({ code: result.code });
  });

  // SAVED TRACKS: kept per device id on the server so they follow a tester's pass to any browser.
  // The device id is the identity here exactly as it is for every other beta endpoint (no accounts).
  const savedDevice = (req: express.Request, res: express.Response): string | null => {
    const raw = req.method === "GET" ? req.query.deviceId : req.body?.deviceId;
    const deviceId = typeof raw === "string" ? raw : "";
    if (!deviceId || !access.findDevice(deviceId)) {
      res.status(404).json({ error: "Unknown device." });
      return null;
    }
    return deviceId;
  };

  // A save or un-save that lands on the current pick is also written to the event log, so the admin can see who hearted it and who took it back.
  // Done here (not in the app) so it catches the heart from any screen, and costs nothing when the track is not the pick.
  const logPickHeart = (deviceId: string, itemId: string, type: string) => {
    try {
      const pick = db.getDailyPick();
      if (!pick || itemId !== `db-${pick.track.id}`) return;
      access.logEvent(deviceId, type, pickHearts.packDetail(itemId, `${pick.track.artist} \u2013 ${pick.track.title}`));
    } catch { /* logging never breaks a save */ }
  };

  app.get("/api/saved", (req, res) => {
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    // CRATE_PLAYLISTS=1 only: the order the tester dragged their Saved list into. Off, the list comes back newest first, exactly as before.
    const list = process.env.CRATE_PLAYLISTS === "1" ? saved.applySavedOrder(deviceId, saved.listSaved(deviceId)) : saved.listSaved(deviceId);
    res.json({ items: saved.fillLabels(list, db.labelsByTrackIds), dislikes: saved.listDislikes(deviceId) });
  });

  // Upload-and-union: used the first time a browser syncs, and to recover from changes that never arrived.
  app.post("/api/saved/merge", (req, res) => {
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const dislikes = Array.isArray(req.body?.dislikes) ? req.body.dislikes : [];
    const merged = saved.mergeFromClient(deviceId, items, dislikes);
    const ordered = process.env.CRATE_PLAYLISTS === "1" ? saved.applySavedOrder(deviceId, merged.items) : merged.items;
    res.json({ ...merged, items: saved.fillLabels(ordered, db.labelsByTrackIds) });
  });

  // CRATE_PLAYLISTS=1 only (404 otherwise): the order a tester dragged their Saved list into. Stored apart from the saved rows, which are not touched.
  app.post("/api/saved/order", (req, res) => {
    if (process.env.CRATE_PLAYLISTS !== "1") return res.status(404).json({ error: "Not available." });
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    const result = saved.setSavedOrder(deviceId, req.body?.itemIds, req.body?.updatedAt);
    if (result === "invalid") return res.status(400).json({ error: "That isn't an order." });
    res.json({ ok: true, ignored: result === "stale" });
  });

  app.post("/api/saved/add", (req, res) => {
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    const wasSaved = typeof req.body?.item?.id === "string" && saved.hasSaved(deviceId, req.body.item.id);
    const result = saved.addSaved(deviceId, req.body?.item);
    if (result === "ok" && !wasSaved) logPickHeart(deviceId, req.body.item.id, pickHearts.PICK_HEART);
    if (result === "invalid") return res.status(400).json({ error: "That isn't a track." });
    if (result === "full") return res.status(409).json({ error: "Saved list is full." });
    res.json({ ok: true });
  });

  app.post("/api/saved/remove", (req, res) => {
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    if (typeof req.body?.itemId !== "string") return res.status(400).json({ error: "Item id required." });
    const wasSaved = saved.hasSaved(deviceId, req.body.itemId);
    saved.removeSaved(deviceId, req.body.itemId);
    if (wasSaved) logPickHeart(deviceId, req.body.itemId, pickHearts.PICK_UNHEART);
    res.json({ ok: true });
  });

  app.post("/api/saved/dislike", (req, res) => {
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    if (typeof req.body?.key !== "string") return res.status(400).json({ error: "Key required." });
    saved.setDislike(deviceId, req.body.key, req.body?.on === true);
    res.json({ ok: true });
  });

  // PLAYLISTS - CRATE_PLAYLISTS=1 only (then 404, as if the routes did not exist). A playlist is a name and the ids of saved tracks in order;
  // the app sends a whole playlist each time and the server replaces its copy. Nothing here touches the Saved list.
  const playlistsOn = (res: express.Response): boolean => {
    if (process.env.CRATE_PLAYLISTS === "1") return true;
    res.status(404).json({ error: "Not available." });
    return false;
  };

  app.get("/api/playlists", (req, res) => {
    if (!playlistsOn(res)) return;
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    res.json({ playlists: playlists.listPlaylists(deviceId) });
  });

  app.post("/api/playlists/save", (req, res) => {
    if (!playlistsOn(res)) return;
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    const result = playlists.savePlaylist(deviceId, req.body?.playlist);
    if (result === "invalid") return res.status(400).json({ error: "That isn't a playlist." });
    if (result === "full") return res.status(409).json({ error: "Too many playlists." });
    res.json({ ok: true, stale: result === "stale" });
  });

  app.post("/api/playlists/delete", (req, res) => {
    if (!playlistsOn(res)) return;
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    if (typeof req.body?.id !== "string") return res.status(400).json({ error: "Playlist id required." });
    playlists.deletePlaylist(deviceId, req.body.id);
    res.json({ ok: true });
  });

  // Upload-and-union, like /api/saved/merge: used the first time a browser syncs, and after a change that never arrived.
  app.post("/api/playlists/merge", (req, res) => {
    if (!playlistsOn(res)) return;
    const deviceId = savedDevice(req, res);
    if (!deviceId) return;
    res.json({ playlists: playlists.mergeFromClient(deviceId, Array.isArray(req.body?.playlists) ? req.body.playlists : []) });
  });

  // ADMIN: a single shared password (env var), never the invite codes - kept fully separate so a
  // beta tester's code can never see anyone else's data.
  function requireAdmin(req: express.Request, res: express.Response): boolean {
    const provided = req.header("x-admin-key");
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected || provided !== expected) {
      res.status(401).json({ error: "Unauthorized" });
      return false;
    }
    return true;
  }

  app.post("/api/admin/login", (req, res) => {
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected || password !== expected) return res.status(401).json({ error: "Wrong password." });
    res.json({ ok: true });
  });

  app.get("/api/admin/overview", (req, res) => {
    if (!requireAdmin(req, res)) return;
    // ?range=week narrows each tester's counts to the last 7 days; anything else is everything.
    res.json(access.adminOverview(req.query.range === "week" ? "week" : "total"));
  });

  // ---- The listening lab (admin only): two lists for a library song, left/right at random, judged by ear.
  // It only reads the library and writes its own lab_* tables; it never calls an outside service. ----
  app.get("/api/admin/lab/seeds", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json({ seeds: lab.DEFAULT_SEEDS });
  });

  app.post("/api/admin/lab/round", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const query = typeof req.body?.query === "string" ? req.body.query.slice(0, 200) : "";
    const wantsRandom = req.body?.random === true;
    let seedId: number | undefined;
    if (wantsRandom) {
      const picked = lab.randomSeedId();
      if (picked === null) return res.status(404).json({ ok: false, error: "No fingerprinted song to pick." });
      seedId = picked;
    }
    const mode = req.body?.mode === "sound" ? "sound" : req.body?.mode === undefined || req.body?.mode === "cap" ? "cap" : null;
    if (mode === null) return res.status(400).json({ ok: false, error: "Unknown comparison." });
    const result = lab.generateRound(wantsRandom ? { seedId, mode } : { query, mode });
    if (!result.ok) return res.status(404).json(result);
    res.json({ ...result, marks: lab.roundMarks(result.round.id) });
  });

  app.post("/api/admin/lab/mark", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const verdict = req.body?.verdict === null ? null : req.body?.verdict;
    const result = lab.setMark(String(req.body?.roundId ?? ""), Number(req.body?.trackId), verdict);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/admin/lab/pick", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const result = lab.setPick(String(req.body?.roundId ?? ""), req.body?.pick);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get("/api/admin/lab/results", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json(lab.labResults(100, req.query.mode === "sound" ? "sound" : "cap"));
  });

  // ---- Growth and Outreach numbers (admin only). Reading creates nothing; saving a note or a test-device mark writes
  // to two small tables of their own. No phone numbers or emails anywhere. ----
  app.get("/api/admin/insights", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json(insights.insights());
  });

  app.post("/api/admin/internal", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const result = insights.setInternal(String(req.body?.deviceId ?? ""), req.body?.on === true);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get("/api/admin/outreach", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json({ rows: insights.outreachList(), stages: insights.STAGES, wouldPay: insights.WOULD_PAY });
  });

  app.post("/api/admin/outreach", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const b = req.body ?? {};
    const pick = (v: unknown) => (typeof v === "string" ? v : undefined);
    const result = insights.setOutreach(String(b.deviceId ?? ""), { stage: pick(b.stage), lastContacted: pick(b.lastContacted), wouldPay: pick(b.wouldPay), note: pick(b.note), quote: pick(b.quote) });
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get("/api/admin/numbers.csv", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="crate-weekly-numbers.csv"');
    res.send(insights.seriesCsv());
  });

  app.post("/api/admin/create-code", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const label = typeof req.body?.label === "string" ? req.body.label.trim().slice(0, 60) : "";
    if (!label) return res.status(400).json({ error: "A label (who this code is for) is required." });
    const code = access.createPersonalCode(label);
    res.json({ code });
  });

  app.post("/api/admin/reset-code", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const ok = access.resetCode(code);
    if (!ok) return res.status(404).json({ error: "That code isn't redeemed, or doesn't exist." });
    res.json({ ok: true });
  });

  app.post("/api/admin/delete-code", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    const result = access.deleteCode(code);
    if (result === "not_found") return res.status(404).json({ error: "That code doesn't exist." });
    res.json({ ok: true });
  });

  // FEEDBACK: in-app bug/idea/hello messages from testers, plus Mahta's replies to them
  app.post("/api/feedback", (req, res) => {
    const deviceId = typeof req.body?.deviceId === "string" ? req.body.deviceId : "";
    if (!passesGate(deviceId, "feedback")) return res.status(403).json({ error: NOT_SIGNED_IN });
    if (!feedbackLimiter.allow(deviceId || req.ip || "unknown")) {
      return res.status(429).json({ error: "That's a lot of messages at once. Try again in a few minutes." });
    }
    const category = typeof req.body?.category === "string" ? req.body.category : "";
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    const attachment =
      req.body?.attachment && typeof req.body.attachment.dataUrl === "string"
        ? { kind: req.body.attachment.kind === "voice" ? ("voice" as const) : ("photo" as const), dataUrl: req.body.attachment.dataUrl }
        : null;
    const result = feedback.submitFeedback(deviceId, category, message, attachment);
    if (result.status === "invalid") return res.status(400).json({ error: "Say a bit more, or attach something." });
    if (result.status === "too_large") return res.status(413).json({ error: "That attachment is too big." });
    res.json({ ok: true, id: result.id });
  });

  app.get("/api/feedback/mine", (req, res) => {
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
    if (!deviceId) return res.status(400).json({ error: "Missing deviceId" });
    res.json({ messages: feedback.myFeedback(deviceId) });
  });

  app.get("/api/admin/feedback", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json({ messages: feedback.listFeedback() });
  });

  // What testers said about matches: thumbs up and down, with the search each was a match for.
  app.get("/api/admin/votes", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json(access.voteSummary());
  });

  // Read-only view of the track library behind matching - how big it is, and how much of it
  // matching can actually reach.
  app.get("/api/admin/pool", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json(db.poolStats());
  });

  // Clears the preview backlog on demand. Searches only chip away at it a batch at a time, which is
  // far too slow for a library that has already built up thousands of unreachable tracks.
  app.post("/api/admin/backfill-previews", async (req, res) => {
    if (!requireAdmin(req, res)) return;
    // Capped low on purpose: a big batch is what exhausted Deezer's quota and left live searches
    // unable to identify anything. Clearing a backlog is a long job run in many small passes.
    const requested = Number(req.body?.batch);
    const batch = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 50) : 25;
    try {
      const kind = req.body?.kind === "labels" ? "labels" : "previews";
      const report = kind === "labels" ? await backfillReleases(batch) : await backfillPreviews(batch);
      const stats = db.poolStats();
      res.json({
        kind,
        ...report,
        remaining: kind === "labels" ? stats.labelBacklog : stats.previewBacklog,
        quotaCooldownSeconds: deezer.quotaCooldownSecondsLeft(),
      });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  // BROADCASTS: one message from Mahta to every tester at once, or to just one, shown on their bubble
  app.get("/api/broadcasts", (req, res) => {
    const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
    if (!deviceId) return res.status(400).json({ error: "Missing deviceId" });
    res.json({ broadcasts: feedback.messagesForDevice(deviceId) });
  });

  app.post("/api/admin/broadcast", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    const result = feedback.sendBroadcast(message);
    if (result.status === "invalid") return res.status(400).json({ error: "Write something first." });
    res.json({ ok: true, id: result.id });
  });

  app.get("/api/admin/broadcasts", (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.json({ broadcasts: feedback.listBroadcasts() });
  });

  app.post("/api/track-event", (req, res) => {
    const deviceId = typeof req.body?.deviceId === "string" ? req.body.deviceId : "";
    const eventType = req.body?.eventType;
    const VOTE_EVENTS = ["like", "unlike", "dislike", "undislike"];
    // copy_link and spotify_exit measure the two ways out of a match: taking the name away, or
    // leaving for Spotify. Both carry the track id so the dashboard can show which tracks get used.
    const DETAIL_EVENTS = [...VOTE_EVENTS, "dislike_reason", "copy_link", "spotify_exit", "audio_stuck"];
    if (!deviceId || ![...["save", "unsave", "play"], ...DETAIL_EVENTS].includes(eventType)) return res.status(400).end();
    if (!passesGate(deviceId, "track-event")) return res.status(403).end();
    // Only these carry detail, and it is capped: this endpoint is open to any tester, so it must
    // not be a way to write arbitrary text into the log.
    const detail = DETAIL_EVENTS.includes(eventType) && typeof req.body?.detail === "string"
      ? req.body.detail.slice(0, 300)
      : undefined;
    access.logEvent(deviceId, eventType, detail);
    res.json({ ok: true });
  });

  app.post("/api/admin/feedback/:id/seen", (req, res) => {
    if (!requireAdmin(req, res)) return;
    feedback.markSeen(req.params.id);
    res.json({ ok: true });
  });

  app.post("/api/admin/feedback/:id/reply", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const reply = typeof req.body?.reply === "string" ? req.body.reply : "";
    if (!reply.trim()) return res.status(400).json({ error: "Write a reply first." });
    const result = feedback.replyToFeedback(req.params.id, reply);
    if (result === "not_found") return res.status(404).json({ error: "That message doesn't exist." });
    res.json({ ok: true });
  });

  app.post("/api/admin/feedback/:id/status", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const status = req.body?.status;
    if (!["new", "seen", "done"].includes(status)) return res.status(400).json({ error: "Invalid status." });
    const result = feedback.setStatus(req.params.id, status);
    if (result === "not_found") return res.status(404).json({ error: "That message doesn't exist." });
    res.json({ ok: true });
  });

  app.post("/api/admin/feedback/:id/reply/clear", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const result = feedback.clearReply(req.params.id);
    if (result === "not_found") return res.status(404).json({ error: "That message doesn't exist." });
    res.json({ ok: true });
  });

  app.post("/api/admin/broadcast/:id/edit", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const message = typeof req.body?.message === "string" ? req.body.message : "";
    const result = feedback.editBroadcast(req.params.id, message);
    if (result === "invalid") return res.status(400).json({ error: "Write something first." });
    if (result === "not_found") return res.status(404).json({ error: "That announcement doesn't exist." });
    res.json({ ok: true });
  });

  app.post("/api/admin/broadcast/:id/delete", (req, res) => {
    if (!requireAdmin(req, res)) return;
    const result = feedback.deleteBroadcast(req.params.id);
    if (result === "not_found") return res.status(404).json({ error: "That announcement doesn't exist." });
    res.json({ ok: true });
  });

  app.get("/api/admin/feedback/:id/attachment", (req, res) => {
    // <a>/<audio> tags can't send a custom header, so this route also accepts the admin key as a
    // query param - still gated by the same secret, just carried a different way.
    const provided = req.header("x-admin-key") || (typeof req.query.key === "string" ? req.query.key : "");
    if (!process.env.ADMIN_PASSWORD || provided !== process.env.ADMIN_PASSWORD) return res.status(401).end();
    const messages = feedback.listFeedback();
    const msg = messages.find((m) => m.id === req.params.id);
    if (!msg?.attachmentUrl) return res.status(404).end();
    try {
      const filename = feedback.attachmentPathFor(req.params.id);
      if (!filename) return res.status(404).end();
      res.setHeader("Content-Type", feedback.getAttachmentMime(filename));
      res.sendFile(feedback.attachmentFilePath(filename));
    } catch {
      res.status(400).end();
    }
  });

  // TASTE TEST: the hidden blind quiz at /tastetest. See engine/taste.ts.
  //
  // Deliberately NOT served by /api/search, for two reasons that would each spoil the data: a
  // search writes a row into usage_events - which is where the quiz's own seed list comes from, so
  // the quiz would pollute its own source - and it kicks off library growth, which would move the
  // ranks mid-test. It also only sends 64 matches, and the deep band reaches rank 80.
  // These three routes log nothing, grow nothing, and make no network calls.
  const tasteDevice = (req: express.Request, res: express.Response): string | null => {
    const raw = req.method === "GET" ? req.query.deviceId : req.body?.deviceId;
    const deviceId = typeof raw === "string" ? raw : "";
    if (!deviceId || !access.findDevice(deviceId)) {
      res.status(404).json({ error: "Unknown device." });
      return null;
    }
    return deviceId;
  };

  app.get("/api/tastetest/seeds", (req, res) => {
    const deviceId = tasteDevice(req, res);
    if (!deviceId) return;
    // One list for everybody, so two people's answers about the same track can be compared
    // directly instead of only as averages. Built in engine/taste.ts. Seeds this person has
    // already answered are left out, so stopping halfway and coming back carries on rather than
    // asking the same track twice.
    const mode = taste.parseMode(req.query.mode);
    res.json({ seeds: taste.remainingSeeds(deviceId, mode), answered: taste.verdictCount(deviceId, mode) });
  });

  app.get("/api/tastetest/quiz", (req, res) => {
    const deviceId = tasteDevice(req, res);
    if (!deviceId) return;
    const seedTrackId = Number(req.query.seedTrackId);
    if (!Number.isInteger(seedTrackId) || seedTrackId <= 0) return res.status(400).json({ error: "Seed id required." });
    const quiz = taste.buildQuiz(deviceId, seedTrackId, taste.parseMode(req.query.mode));
    if (!quiz) return res.status(404).json({ error: "That one can't fill a quiz - pick another." });
    res.json(quiz);
  });

  app.post("/api/tastetest/verdict", (req, res) => {
    const deviceId = tasteDevice(req, res);
    if (!deviceId) return;
    const seedTrackId = Number(req.body?.seedTrackId);
    if (!Number.isInteger(seedTrackId) || seedTrackId <= 0) return res.status(400).json({ error: "Seed id required." });
    // null is a real answer here - "none of them" is the whole reason the option exists.
    const rawPick = Number(req.body?.pickedTrackId);
    const pickedTrackId = Number.isInteger(rawPick) && rawPick > 0 ? rawPick : null;
    const played = req.body?.playedMs && typeof req.body.playedMs === "object" ? req.body.playedMs : {};
    const mode = taste.parseMode(req.body?.mode);
    const result = taste.saveVerdict(deviceId, seedTrackId, pickedTrackId, Number(req.body?.seedPlayedMs) || 0, played, mode);
    if (result.status === "no_quiz") return res.status(409).json({ error: "That round expired - start the seed again." });
    // The reveal is deliberately NOT sent. Mahta asked for no results on screen, and it is the
    // safer choice anyway: learning what rank won round three would colour round four. What each
    // track was is in the stored row, and `npm run verdicts` prints it afterwards.
    res.json({ ok: true, answered: taste.verdictCount(deviceId, mode) });
  });

  // SEARCH: analyze the seed (database first), grow the library around it, match against the library
  app.post("/api/search", async (req, res) => {
    try {
      const rawVibe = typeof req.body?.vibe === "string" ? req.body.vibe.trim() : "";
      const query = cleanQuery(rawVibe);
      if (rawVibe.length > MAX_QUERY_CHARS) console.log(`[SEARCH] text of ${rawVibe.length} characters cut to ${MAX_QUERY_CHARS}`);
      if (!query) {
        return res.status(400).json({ error: "Type an artist and track title to search." });
      }
      const sortBy = req.body?.filters?.sort || "match";
      const followerFilter = (req.body?.filters?.followers || "any").toLowerCase();
      const matchPriority: MatchPriority = ["balanced", "bpm", "energy", "vibe", "danceability"].includes(req.body?.filters?.priority)
        ? req.body.filters.priority
        : "balanced";
      // Tracks already used as a seed this session, so following a match doesn't hand back the song
      // it was picked from. Sent as the "db-<id>" ids the client holds; anything else is ignored.
      const alreadyDug: number[] = Array.isArray(req.body?.alreadyDug)
        ? req.body.alreadyDug
            .map((v: unknown) => Number(String(v).replace(/^db-/, "")))
            .filter((n: number) => Number.isInteger(n) && n > 0)
            // Enough for a dig that has paged through several batches, each excluding the last.
            .slice(0, 500)
        : [];
      const deviceId = typeof req.body?.deviceId === "string" ? req.body.deviceId : null;
      if (!passesGate(deviceId ?? "", "search")) return res.status(403).json({ error: NOT_SIGNED_IN });
      if (deviceId) access.logEvent(deviceId, "search", query);

      console.log(`\n[SEARCH] "${query}"`);
      // Tapping an artist in the "which did you mean" list names the artist outright - no guessing from the text.
      const pickedArtistId = Number(req.body?.artistId);
      // Tapping a track in that artist's catalogue names the exact recording. Deezer's text search
      // cannot find back the titles its own album pages hand out ("Catch Me (Demo Version)" returns
      // nothing), so the id travels with the tap instead of the name.
      const pickedTrackId = Number(req.body?.deezerId);
      const outcome = Number.isInteger(pickedArtistId) && pickedArtistId > 0
        ? await analyzeArtistId(pickedArtistId)
        : Number.isInteger(pickedTrackId) && pickedTrackId > 0
          ? await analyzeDeezerId(pickedTrackId)
          : await analyzeQuery(query);
      for (const a of outcome.attempts) {
        console.log(`   ${a.step.padEnd(26)} ${a.outcome}${a.detail ? `  (${a.detail})` : ""}`);
      }

      if (outcome.status === "ambiguous") {
        const artistName = outcome.candidates[0]?.catalogArtist;
        const message = outcome.notFoundFallback
          ? `Couldn't find that exact track. Here's what ${artistName ?? "this artist"} has:`
          : "Pick the track you meant:";
        console.log(outcome.notFoundFallback
          ? `   -> exact track not found, offering ${artistName}'s catalogue instead (CRATE_NOTFOUND_FALLBACK)`
          : `   -> ${outcome.candidates.length} artists share this title, asking which one`);
        return res.json({
          results: [],
          tracks: [],
          seed_track: null,
          total_matches: 0,
          disambiguation: outcome.candidates,
          artist_options: outcome.artistOptions ?? [],
          message,
          not_found_fallback: !!outcome.notFoundFallback,
          analysis_attempts: outcome.attempts,
        });
      }

      if (outcome.status !== "analyzed") {
        // A data source erroring out (e.g. ReccoBeats unreachable) is a temporary outage, not a
        // missing track - telling someone "couldn't find this one" when the real cause is on our
        // side reads as the app being broken, when it's just a partner hiccup that clears on its own.
        const message = hasUpstreamError(outcome.attempts)
          ? "Having trouble right now — try again in a bit 🔧"
          : "Not gonna fake a match — couldn't find this one. Try another 🤷‍♀️";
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

      // A guest from the portfolio link searches what the library already holds and changes nothing in it: no growth,
      // no preview or label backfill (those spend Deezer allowance testers need). Testers' searches are unchanged.
      const guestSearch = !!deviceId && access.isGuest(deviceId);
      if (guestSearch) console.log("   guest search: library left as it is (no growth, no backfill)");
      else {
        // Grow the library in the background rather than blocking this response on it - ReccoBeats'
        // rate limits can make growth take many seconds, and the newly added tracks help future
        // searches regardless of whether this exact search waits for them.
        growLibraryAround(seed).then((growth) => {
          console.log(`   library growth: ${growth.skipped ?? `+${growth.added} new, ${growth.addedPlayable} playable (${growth.tracksSeen} seen from ${growth.artistsScanned} artists, ${growth.alreadyStored} already stored, ${growth.deferred} deferred, ${growth.withoutData} without data)`}`);
          for (const err of growth.errors) console.log(`   growth error: ${err}`);
        }).catch((e) => console.log(`   growth error: ${e.message}`));

        // Growth stores most tracks without a preview clip, and matching skips those - so without this
        // the library grows but the matchable share of it does not. Runs after growth, in the
        // background, a small batch at a time.
        backfillPreviews().then((pv) => {
          if (pv.stoppedForQuota && pv.attempted === 0) {
            console.log(`   previews: skipped, leaving Deezer quota for searches (${deezer.quotaCooldownSecondsLeft()}s left)`);
          } else if (pv.attempted > 0) {
            console.log(`   previews: +${pv.attached} playable of ${pv.attempted} tried (${pv.unavailable} none on Deezer, ${pv.mismatched} different recording)${pv.stoppedForQuota ? " - stopped early for quota" : ""}`);
            for (const err of pv.errors) console.log(`   preview error: ${err}`);
          }
        }).catch((e) => console.log(`   preview error: ${e.message}`));

        // Labels: what lets scoring tell a scene apart from a coincidence of tempo.
        backfillReleases().then((rl) => {
          if (rl.attempted > 0) {
            console.log(`   labels: +${rl.labelled} of ${rl.attempted} tried (${rl.noLabel} no label)${rl.stoppedForQuota ? " - stopped early for quota" : ""}`);
            for (const err of rl.errors) console.log(`   label error: ${err}`);
          }
        }).catch((e) => console.log(`   label error: ${e.message}`));
      }

      // The whole ranked list, not just the page being shown. The limit only trims findMatches'
      // final loop - scoring costs the same either way - so this is free, and it is the only way to
      // tell a DJ how deep the crate actually goes ("17-32 of 214") instead of just handing them 16.
      const ranked = findMatches(seed, sortBy, matchPriority, RANKED_CEILING, alreadyDug);
      // The follower filter on the server, where it can reach past the 64 the browser receives. Off
      // unless CRATE_SERVER_FILTER is set; with it off the browser filters as it always did. See
      // engine/filter.ts for why it never pads and never re-sorts.
      const serverFiltered = !!process.env.CRATE_SERVER_FILTER && parseTier(followerFilter) !== "any";
      const pool = serverFiltered ? filterByFollowers(ranked, parseTier(followerFilter)) : ranked;
      const matches = pool.slice(0, MATCHES_SENT);
      const librarySize = db.countTracks();
      if (process.env.CRATE_SOUND_RERANK === "1") {
        const bySound = matches.filter((m) => m.soundSimilarity !== undefined).length;
        // One self-contained line: the reason and the seed ride with the count, because the `seed:` line
        // below prints after this one and neighbouring searches interleave in the log.
        const why = lastSoundOutcome();
        const whyText = !why ? "unknown"
          : why.reason === "head too thin" ? `head too thin (${why.withVector} of ${why.head} have a vector)`
          : why.reason;
        console.log(`   sound order: ${bySound} of ${matches.length} sent ordered by sound${bySound === 0 ? " (fell back to the usual order)" : ""} | why: ${whyText}${why?.cap ? ` | cap-by-sound: ${why.cap.swapped} places changed (${why.cap.headSwapped} in the first ${SOUND_HEAD}), ${why.cap.examined} tracks examined, ${why.cap.ms} ms` : ""} | seed: ${seed.artist} - ${seed.title} (id ${seed.id}, source ${seed.source}, key ${toCamelot(seed.pitch, seed.mode) ?? "unknown"})`);
      }
      console.log(`   seed: ${seed.artist} - ${seed.title} | ${seed.bpm} BPM | key ${toCamelot(seed.pitch, seed.mode) ?? "unknown"} | energy ${seed.energy ?? "unknown"} | source ${seed.source}`);
      console.log(`   ${matches.length} matches sent of ${pool.length} found${serverFiltered ? ` (${followerFilter} filter on the server, ${ranked.length} before it)` : ""}, from a library of ${librarySize} tracks`);

      // withPlayback can cost a Deezer call per track, so refreshing all 64 would make every search
      // four times slower and eat the quota the preview job needs. Only the first page is refreshed
      // up front; the rest travel with their stored clip, and the audio proxy re-signs an expired one
      // if and when it is actually played. So sending four pages costs exactly what sending one did.
      const [seedTrackRow, ...freshRows] = await Promise.all(
        [seed, ...matches.slice(0, PAGE_SIZE).map((m) => m.track)].map(withPlayback)
      );
      const matchRows = [...freshRows, ...matches.slice(PAGE_SIZE).map((m) => m.track)];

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
          key_name: orUndefined(toKeyName(t.pitch, t.mode)),
          energy: orUndefined(t.energy),
          danceability: orUndefined(t.danceability),
          valence: orUndefined(t.valence),
          acousticness: orUndefined(t.acousticness),
          instrumentalness: orUndefined(t.instrumentalness),
          loudness: orUndefined(t.loudness),
          album_title: orUndefined(t.albumTitle),
          // The record label, when it has been looked up (null until then, and then it is simply not sent). The cards show it
          // when scores are hidden, and the full-screen view has always had a place for it.
          label: orUndefined(t.label?.trim() || null),
          match_score: m.score,
          underground_score: m.score,
          confidence: m.confidence,
          tempo_relation: m.tempoRelation,
          match_reasoning: `Compared on ${m.compared.join(", ")}; ${m.bpmDelta.toFixed(1)} BPM apart.${m.soundSimilarity !== undefined ? ` Ordered by sound: ${m.soundSimilarity.toFixed(2)} similar.` : ""}`,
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
        key_name: orUndefined(toKeyName(seed.pitch, seed.mode)),
        energy: orUndefined(seed.energy),
        danceability: orUndefined(seed.danceability),
        valence: orUndefined(seed.valence),
        instrumentalness: orUndefined(seed.instrumentalness),
        loudness: orUndefined(seed.loudness),
        album_title: orUndefined(seed.albumTitle),
        // Same as on the matches: sent when looked up and non-blank, trimmed.
        label: orUndefined(seed.label?.trim() || null),
        coverArt: seedTrackRow.coverUrl,
        previewUrl: seedTrackRow.previewUrl,
        spotify_url: seed.spotifyId ? spotifyUrl(seed) : undefined,
        analysis_source: seed.source,
        analyzed_at: seed.analyzedAt,
        from_cache: outcome.fromCache,
        confidence: trackConfidence(seed, matchPriority),
        confidence_reasoning: `Measured: ${["BPM", seed.pitch !== null ? "key" : null, seed.energy !== null ? "energy" : null, seed.danceability !== null ? "danceability" : null].filter(Boolean).join(", ")}. Data: ${describeSource(seed.source)}.`,
        best_match_score: matches.length > 0 ? Math.max(...matches.map((m) => m.score)) : undefined,
      };

      res.json({
        results,
        tracks: results,
        seed_track: seedTrack,
        total_matches: results.length,
        total_found: pool.length,
        page_size: PAGE_SIZE,
        library_size: librarySize,
        message: results.length === 0
          ? "No matches yet for this one — try again shortly, or try another track 🤷‍♀️"
          : undefined,
        analysis_attempts: outcome.attempts,
        filters_applied: { followers: followerFilter, sort: sortBy, priority: matchPriority },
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
    // Link previews (Telegram, WhatsApp, iMessage) are built by crawlers that never run
    // JavaScript, so anything they should show has to already be in the HTML the server sends.
    // Two things have to be rewritten per request:
    //   - the absolute URLs, which are baked into index.html as https://<canonical host>. Serving
    //     over plain http means a crawler fetching that https image URL gets a TLS failure and
    //     silently shows no banner, so they're rewritten to whatever scheme/host actually served
    //     this request (and keep working unchanged once the site moves to https).
    //   - the title/description on an /invite/<code> link, so the invite code itself shows up in
    //     the preview rather than the same generic text on every link.
    const CANONICAL_ORIGIN = "https://crate-ai.duckdns.org";
    let cachedIndexHtml: string | null = null;

    const escapeAttr = (value: string) =>
      value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const setMeta = (html: string, selector: string, value: string) =>
      html.replace(
        new RegExp(`(<meta\\s+(?:property|name)="${selector}"\\s+content=")[^"]*(")`),
        `$1${escapeAttr(value)}$2`
      );

    const renderIndexHtml = (req: express.Request, rawCode?: string, guestLink = false): string => {
      if (cachedIndexHtml === null) {
        cachedIndexHtml = require("fs").readFileSync(path.resolve(__dirname, "index.html"), "utf8");
      }
      const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0] || req.protocol;
      const origin = `${proto}://${req.get("host")}`;
      let html = cachedIndexHtml!.split(CANONICAL_ORIGIN).join(origin);

      // Only ever interpolate a code that looks like one of ours - never raw URL text, which would
      // otherwise let anyone inject markup into the page by crafting a link.
      const code = rawCode && /^[A-Za-z0-9]{1,32}$/.test(rawCode) ? rawCode.toUpperCase() : null;
      if (code) {
        const title = `Crate — You're Invited · ${code}`;
        const description = `Your invite code is ${code}. A private beta for DJs who dig deeper — real sound matching by tempo, key and energy.`;
        html = setMeta(html, "og:title", title);
        html = setMeta(html, "twitter:title", title);
        html = setMeta(html, "og:description", description);
        html = setMeta(html, "twitter:description", description);
        html = setMeta(html, "description", description);
        html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeAttr(title)}</title>`);
      } else if (guestLink) {
        // The portfolio link's preview card says what it is: open to anyone, no invite.
        const title = "Crate — Try It, No Invite Needed";
        const description = "Sound matching for DJs who dig deeper. Search a track you love and hear what matches it by tempo, key and energy. No sign-up.";
        html = setMeta(html, "og:title", title);
        html = setMeta(html, "twitter:title", title);
        html = setMeta(html, "og:description", description);
        html = setMeta(html, "twitter:description", description);
        html = setMeta(html, "description", description);
        html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeAttr(title)}</title>`);
      }
      return html;
    };

    const sendIndexHtml = (req: express.Request, res: express.Response, code?: string, guestLink = false) => {
      res.setHeader("Cache-Control", "no-store");
      res.type("html").send(renderIndexHtml(req, code, guestLink));
    };

    // Registered before the static middleware so these win over the plain index.html on disk.
    app.get("/", (req, res) => sendIndexHtml(req, res));
    app.get("/invite/:code", (req, res) => sendIndexHtml(req, res, req.params.code));
    app.get("/try", (req, res) => sendIndexHtml(req, res, undefined, guestLinkOn()));

    // The build bundles this file itself into dist/server.cjs, so __dirname at runtime is
    // already the dist folder (not the project root) - the built frontend sits right beside it.
    // Hashed assets (assets/*.js, *.css) are safe to cache forever - a content change always gets
    // a new filename. index.html is not hashed, so it must never be cached: a stale cached copy
    // would keep pointing at an old, since-deleted asset filename forever, showing an old build
    // that never updates no matter how many times the server is redeployed.
    //
    // This folder is the build folder, so it also holds the server's own program (server.cjs) and its source map
    // (server.cjs.map), which carries the original TypeScript and every comment in it. Only the browser's files are
    // meant to be public. The address is decoded before it is tested because the static handler below decodes it too:
    // "/server.cjs.m%61p" is the map. Answering 404 here (not calling next) matters: next would reach the home-page
    // catch-all below and answer 200. A bad encoding is passed on and refused further down with a 400, as before.
    app.use((req, res, next) => {
      let decoded: string;
      try { decoded = decodeURIComponent(req.path); } catch { return next(); }
      if (/\.(cjs|map)$/i.test(decoded)) return res.status(404).end();
      next();
    });
    app.use(express.static(__dirname, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith("index.html")) {
          res.setHeader("Cache-Control", "no-store");
        } else if (filePath.endsWith(`${path.sep}sw.js`)) {
          // Home-screen (PWA) installs only ever learn about a new build through this file - if a
          // browser or iOS's own cache serves a stale copy of it, the update check never even sees
          // the new bytes and silently skips the update, sometimes for up to a day.
          res.setHeader("Cache-Control", "no-store");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    }));
    app.get("*", (req, res) => sendIndexHtml(req, res));
  }

  app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

startServer();
