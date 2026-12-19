import React, { useState, useCallback, useEffect, useRef } from 'react';
import axios from 'axios';
import { Track, QueryAnalysis, SeedTrackData, TitleCandidate, ArtistOption } from './types';
import { audioEngine } from './lib/audioEngine';
import { TopSearchBar } from './components/TopSearchBar';
import { addSearch } from './lib/searchHistory';
import { CompactFilterBar, FollowerFilterOption, SortOption, MatchPriorityOption } from './components/CompactFilterBar';
import { DiggingRadar } from './components/DiggingRadar';
import { MiniPlayer } from './components/MiniPlayer';
import { FullScreenPlayer } from './components/FullScreenPlayer';
import { ToastContainer, ToastMessage } from './components/Toast';
import { SaveOfferBar } from './components/SaveOfferBar';
import { InstallBanner } from './components/InstallBanner';
import { ViewTabs, MainView } from './components/ViewTabs';
import { SavedView } from './components/SavedView';
import { AccessGate } from './components/AccessGate';
import { SetPassScreen } from './components/SetPassScreen';
import { Onboarding, hasSeenOnboarding } from './components/Onboarding';
import { InvitePanel } from './components/InvitePanel';
import { AdminDashboard } from './components/AdminDashboard';
import { StartTest } from './components/StartTest';
import { TasteTest } from './components/TasteTest';
import { FeedbackBubble } from './components/FeedbackBubble';
import { WhatsNewSheet } from './components/WhatsNewSheet';
import { SignOutDialog } from './components/SignOutDialog';
import { hasUnreadNews } from './lib/whatsNew';
import { getStoredDevice, pingDevice, fetchPassStatus, isGuestLinkUrl, startGuest, DeviceInfo } from './lib/access';
import { syncSavedWithServer } from './lib/savedSync';
import { syncPlaylistsWithServer, useOpenPlaylistId, setOpenPlaylistId } from './lib/playlists';
import { seedTrackToTrack } from './lib/trackDisplay';
import { logTrackEvent } from './lib/tracking';
import { loadUiFlags, useArtistPages, usePlaylistsOn } from './lib/uiFlags';
import { useSheetStack, closeTopSheet, closeAllSheets, openArtistPage } from './lib/browse';
import { LabelSheet } from './components/LabelSheet';
import { ArtistSheet } from './components/ArtistSheet';

export default function App() {
  if (window.location.pathname === '/admin') {
    return <AdminDashboard />;
  }
  // Hidden listening test for where a match's clip should start - see closestStart.ts
  if (window.location.pathname === '/starttest') {
    return <StartTest />;
  }
  // Hidden blind taste quiz - see engine/taste.ts. Like /starttest it sits outside the access gate
  // and outside the app itself: no search, no filters, no way back into Crate, and nothing in the
  // app links to it.
  if (window.location.pathname === '/tastetest') {
    return <TasteTest />;
  }
  return <AccessGatedApp />;
}

function AccessGatedApp() {
  const [device, setDevice] = useState<DeviceInfo | null>(() => getStoredDevice());
  const [showOnboarding, setShowOnboarding] = useState(false);
  // null while unknown - the app waits rather than flashing the pass screen at someone who has one.
  const [needsPass, setNeedsPass] = useState<boolean | null>(null);
  // The portfolio link (/try): someone with no login there is let straight in as a guest. If the server says no (the
  // link is switched off, or too busy) the normal invite screen shows instead. Someone already signed in keeps their login.
  const [guestStarting, setGuestStarting] = useState(() => !device && isGuestLinkUrl());

  useEffect(() => {
    if (!guestStarting) return;
    startGuest()
      .then((guest) => setDevice(guest))
      .catch(() => {})
      .finally(() => setGuestStarting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (device && !hasSeenOnboarding()) setShowOnboarding(true);
  }, [device]);

  // Which parts of the screen the server wants shown (see /api/ui-config). Read once; failure shows everything.
  useEffect(() => { loadUiFlags(); }, []);

  // Everyone without a pass is asked for one on their next visit, which is also how the testers
  // who joined before passes existed get theirs. A failed lookup never blocks the app.
  useEffect(() => {
    if (!device) return;
    let cancelled = false;
    fetchPassStatus(device.deviceId)
      .then(({ pass, guest }) => { if (!cancelled) setNeedsPass(!pass && !guest); })
      .catch(() => { if (!cancelled) setNeedsPass(false); });
    return () => { cancelled = true; };
  }, [device]);

  // Once a /invite/CODE link has been read (by AccessGate, or ignored because this device is
  // already in), drop the path back to / - it has no other meaning and shouldn't stick around.
  useEffect(() => {
    if (/^\/invite\//.test(window.location.pathname) || isGuestLinkUrl()) {
      window.history.replaceState(null, '', '/');
    }
  }, []);

  if (!device && guestStarting) {
    return null;
  }
  if (!device) {
    return <AccessGate onDone={setDevice} />;
  }
  // Wait for the pass check before showing anything past this point - otherwise onboarding can
  // mount for an instant and then get yanked away the moment the check resolves and turns out to
  // need a pass, which reads as a flash/glitch rather than a deliberate screen.
  if (needsPass === null) {
    return null;
  }
  if (needsPass) {
    return <SetPassScreen device={device} onDone={() => setNeedsPass(false)} />;
  }
  if (showOnboarding) {
    return <Onboarding onDone={() => setShowOnboarding(false)} />;
  }
  return <MainApp device={device} />;
}

function MainApp({ device }: { device: DeviceInfo }) {
  const [isInvitePanelOpen, setIsInvitePanelOpen] = useState(false);
  const [isWhatsNewOpen, setIsWhatsNewOpen] = useState(false);
  const [isSignOutOpen, setIsSignOutOpen] = useState(false);
  // The label and artist pages that are open, bottom first (set by tapping a label or artist name; see lib/browse).
  const sheets = useSheetStack();
  const artistPagesOn = useArtistPages();
  const [hasUnread, setHasUnread] = useState(false);

  useEffect(() => {
    pingDevice(device.deviceId);
    setHasUnread(hasUnreadNews());
    // Saved tracks live on the server under this login, so they show up on any browser
    void syncSavedWithServer(device.deviceId);
  }, [device.deviceId]);

  // Playlists (only when the server has them switched on): copied to and from the server the same way, once the switch is known.
  const playlistsOn = usePlaylistsOn();
  const openPlaylistId = useOpenPlaylistId();
  useEffect(() => {
    if (playlistsOn) void syncPlaylistsWithServer(device.deviceId);
  }, [playlistsOn, device.deviceId]);

  // Core Search & Match State - starts empty to show curated genre starting points
  const [vibe, setVibe] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  // How many matches the engine found in all, not just the pages fetched - what "17-32 of 214" reads from.
  const [totalFound, setTotalFound] = useState(0);
  const [pageSize, setPageSize] = useState(16);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [seedTrack, setSeedTrack] = useState<SeedTrackData | null>(null);
  const [queryAnalysis, setQueryAnalysis] = useState<QueryAnalysis | null>(null);
  const [disambiguation, setDisambiguation] = useState<TitleCandidate[] | null>(null);
  const [artistOptions, setArtistOptions] = useState<ArtistOption[]>([]);
  // CRATE_NOTFOUND_FALLBACK: true when `disambiguation` is an artist's catalogue offered because
  // the exact track wasn't found, not a genuine "which did you mean" - changes the banner wording.
  const [notFoundFallback, setNotFoundFallback] = useState(false);
  useEffect(() => { if (!disambiguation) { setArtistOptions([]); setNotFoundFallback(false); } }, [disambiguation]);

  // Simplified DJ Horizontal Filters: Followers and Sort
  const [followerFilter, setFollowerFilter] = useState<FollowerFilterOption>('any');
  const [sortBy, setSortBy] = useState<SortOption>('match');
  const [matchPriority, setMatchPriority] = useState<MatchPriorityOption>('balanced');

  // Main content: search/results, or the Saved list
  const [activeView, setActiveView] = useState<MainView>('search');

  // Audio Playback & Player Presentation State
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  // Set the moment a track is tapped, cleared once real audio actually starts (or fails) -
  // decoding a preview we haven't cached yet can take a couple of seconds, and without this the
  // UI looked "playing" with no sound during that gap.
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [auditionPhase, setAuditionPhase] = useState<'intro' | 'drop' | 'outro' | null>(null);
  const [auditionProgress, setAuditionProgress] = useState<number>(0);
  const [auditionMode, setAuditionMode] = useState<'segments' | 'continuous' | null>(null);
  // Only meaningful for 'continuous' playback - segmented (intro/drop/outro) playback has no real
  // pause, tapping it again just stops.
  const [isPaused, setIsPaused] = useState(false);
  const [isFullScreenPlayerOpen, setIsFullScreenPlayerOpen] = useState<boolean>(false);

  // Notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((message: string, type: 'error' | 'success' | 'info' = 'error') => {
    const id = Math.random().toString(36).substring(7);
    setToasts(prev => [...prev, { id, type, message }]);
    // Longer messages get more time on screen instead of a fixed duration that can cut them off mid-read.
    const duration = Math.min(9000, Math.max(3500, message.length * 60));
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, duration);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // Tracks already dug from in this session. Following a match used to hand the previous song back
  // as the top result, because matching works both ways - this keeps each step moving forward.
  // A ref rather than state: it feeds the next search, and changing it should not re-render.
  const dugTrail = useRef<string[]>([]);

  /**
   * Fetches the next batch of matches for the search already on screen, without disturbing it.
   * The engine is asked again with everything already loaded excluded, so the new batch carries on
   * where the last one stopped rather than repeating it. Appended, never replaced: pressing Back
   * has to still reach the earlier pages.
   */
  const loadMoreMatches = useCallback(async () => {
    const query = vibe.trim();
    if (!query || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const seen = [...dugTrail.current];
      for (const t of tracks) if (t.id && !seen.includes(t.id)) seen.push(t.id);
      const res = await axios.post('/api/search', {
        vibe: query,
        deviceId: device.deviceId,
        alreadyDug: seen,
        filters: { followers: followerFilter, sort: 'match', priority: matchPriority },
      });
      const more: Track[] = res.data.results || res.data.tracks || [];
      if (more.length > 0) {
        const have = new Set(tracks.map((t) => t.id));
        setTracks((prev) => [...prev, ...more.filter((t) => !have.has(t.id))]);
      }
    } catch {
      addToast("Couldn't load more matches - check your connection.", 'error');
    } finally {
      setIsLoadingMore(false);
    }
  }, [vibe, tracks, isLoadingMore, device.deviceId, followerFilter, sortBy, matchPriority]);

  // Digging replaces one set of results with the next, so without this Back had nothing between the
  // current results and the start screen: following three matches and pressing Back dropped you home
  // instead of to where you came from. Each search stores the view it is replacing, and Back puts it
  // straight back - no re-fetch, so it is instant and returns the SAME list, not a fresh one.
  interface SearchSnapshot {
    vibe: string;
    tracks: Track[];
    totalFound: number;
    pageSize: number;
    seedTrack: SeedTrackData | null;
    queryAnalysis: QueryAnalysis | null;
    disambiguation: TitleCandidate[] | null;
    artistOptions: ArtistOption[];
    notFoundFallback: boolean;
    searchError: string | null;
    dugTrail: number[];
  }
  // Bounded: a long dig should not hold every list it ever showed in memory.
  const MAX_BACK_STEPS = 10;
  const searchStack = useRef<SearchSnapshot[]>([]);
  // Only to make Back re-render when the stack changes; the stack itself lives in the ref.
  const [backSteps, setBackSteps] = useState(0);

  const snapshotRef = useRef<SearchSnapshot | null>(null);
  snapshotRef.current = {
    vibe, tracks, totalFound, pageSize, seedTrack, queryAnalysis, disambiguation, artistOptions, notFoundFallback, searchError,
    dugTrail: [...dugTrail.current],
  };

  const pushSearchSnapshot = useCallback(() => {
    const snap = snapshotRef.current;
    // Nothing on screen yet is not a step worth returning to.
    if (!snap || (snap.tracks.length === 0 && !snap.seedTrack && !snap.disambiguation)) return;
    searchStack.current = [...searchStack.current, snap].slice(-MAX_BACK_STEPS);
    setBackSteps(searchStack.current.length);
  }, []);

  const popSearchSnapshot = useCallback(() => {
    const snap = searchStack.current[searchStack.current.length - 1];
    if (!snap) return;
    searchStack.current = searchStack.current.slice(0, -1);
    setBackSteps(searchStack.current.length);
    dugTrail.current = [...snap.dugTrail];
    setVibe(snap.vibe);
    setTracks(snap.tracks);
    setTotalFound(snap.totalFound);
    setPageSize(snap.pageSize);
    setSeedTrack(snap.seedTrack);
    setQueryAnalysis(snap.queryAnalysis);
    setDisambiguation(snap.disambiguation);
    setArtistOptions(snap.artistOptions);
    setNotFoundFallback(snap.notFoundFallback);
    setSearchError(snap.searchError);
  }, []);

  const clearSearch = useCallback(() => {
    dugTrail.current = []; // back to the start screen is a fresh dig
    searchStack.current = [];
    setBackSteps(0);
    setVibe('');
    setTracks([]);
    setTotalFound(0);
    setSeedTrack(null);
    setQueryAnalysis(null);
    setDisambiguation(null);
    setNotFoundFallback(false);
    setSearchError(null);
  }, []);

  // The browser's Back button. Without this the app has a single history entry, so Back leaves the
  // site from anywhere inside it - and coming back re-mounts from scratch, which reads as "it
  // restarted". Instead Back peels off one layer at a time (player, panel, tab, results) and only
  // leaves once there is nothing left to close.
  //
  // How it works: while something is closable an extra "trap" entry is pushed, so the first Back
  // lands on it instead of leaving. Closing that layer from the UI instead leaves the trap behind
  // harmlessly - it is simply used up by the next Back, which is why this never locks anyone in.
  // Outermost first, so the last one is what Back closes first.
  const backLayers: (() => void)[] = [];
  if (seedTrack || tracks.length > 0 || disambiguation || searchError || vibe) backLayers.push(clearSearch);
  // One layer per stored search, so Back walks the dig backwards before it reaches the start screen.
  for (let i = 0; i < backSteps; i++) backLayers.push(popSearchSnapshot);
  if (activeView !== 'search') backLayers.push(() => setActiveView('search'));
  // An open playlist closes before the Saved tab does
  if (activeView === 'saved' && playlistsOn && openPlaylistId) backLayers.push(() => setOpenPlaylistId(null));
  if (isInvitePanelOpen) backLayers.push(() => setIsInvitePanelOpen(false));
  if (isWhatsNewOpen) backLayers.push(() => setIsWhatsNewOpen(false));
  if (isSignOutOpen) backLayers.push(() => setIsSignOutOpen(false));
  // One layer per open label/artist page, so Back peels them off one at a time.
  for (let i = 0; i < sheets.length; i++) backLayers.push(closeTopSheet);
  // The full-screen view is always the top layer when it is open: it closes itself when a page opens from inside it, and when
  // it is opened from a page it sits above that page (see `elevated` below).
  if (isFullScreenPlayerOpen) backLayers.push(() => setIsFullScreenPlayerOpen(false));

  // A label or artist page opened from inside the full-screen view would sit underneath it, so the full-screen view closes.
  // (A track opened FROM a page does not change the number of pages, so it is left alone and sits above them.)
  const prevSheetCount = useRef(0);
  useEffect(() => {
    if (sheets.length > prevSheetCount.current && isFullScreenPlayerOpen) setIsFullScreenPlayerOpen(false);
    prevSheetCount.current = sheets.length;
  }, [sheets.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const depth = backLayers.length;
  // Read by the popstate listener, which is registered once - so it always sees the current layers
  // rather than the ones from the render that attached it.
  const backRef = useRef<{ depth: number; closeTop: () => void }>({ depth: 0, closeTop: () => {} });
  const trapPushed = useRef(false);

  useEffect(() => {
    backRef.current = { depth, closeTop: () => backLayers[backLayers.length - 1]?.() };
    if (depth > 0 && !trapPushed.current) {
      window.history.pushState({ crateTrap: true }, '');
      trapPushed.current = true;
    }
  });

  useEffect(() => {
    const onPopState = () => {
      trapPushed.current = false;
      const { depth: open, closeTop } = backRef.current;
      if (open === 0) return; // nothing left to close - let the browser leave
      closeTop();
      if (open > 1) {
        // More layers underneath: keep a trap so the next Back also stays in the app.
        window.history.pushState({ crateTrap: true }, '');
        trapPushed.current = true;
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Handle Search Flow
  // `continuingDig` is set only when following a match; typing a new search starts a fresh trail, so
  // an unrelated search is never filtered by where a previous dig happened to go.
  const performSearch = useCallback(async (searchQuery: string, priorityOverride?: MatchPriorityOption, continuingDig = false, artistId?: number, deezerId?: number) => {
    const query = searchQuery.trim();
    if (!query) return;
    // A search from anywhere (a label or artist page, the full-screen view) lands on the results, so any open page closes.
    closeAllSheets();
    // Stored BEFORE anything is cleared, so Back can put this exact list back rather than re-running it.
    pushSearchSnapshot();
    if (!continuingDig) dugTrail.current = [];

    addSearch(query);

    // A search always means "show me results for this" - switch off the Saved tab if it's active,
    // so the new results are actually visible instead of running invisibly behind Saved.
    setActiveView('search');

    // Reset previous search results immediately to ensure zero DOM lingering
    setTracks([]);
    setTotalFound(0);
    setSeedTrack(null);
    setQueryAnalysis(null);
    setDisambiguation(null);
    setIsSearching(true);
    setSearchError(null);

    try {
      const res = await axios.post('/api/search', {
        vibe: query,
        deviceId: device.deviceId,
        alreadyDug: dugTrail.current,
        artistId,
        deezerId,
        filters: {
          followers: followerFilter,
          sort: 'match',
          priority: priorityOverride ?? matchPriority
        }
      });

      const fetchedTracks: Track[] = res.data.results || res.data.tracks || [];
      const fetchedSeed: SeedTrackData | null = res.data.seed_track || null;

      console.log(`[FRONTEND FETCH] /api/search returned ${fetchedTracks.length} tracks for query: "${query}"`);
      console.log('[FRONTEND FETCH] First 3 results received from API:', fetchedTracks.slice(0, 3).map(t => ({
        artist: t.artist,
        title: t.title,
        match_score: t.match_score ?? t.underground_score
      })));

      // Update state with fresh new array and object references
      setTracks([...fetchedTracks]);
      setTotalFound(typeof res.data.total_found === 'number' ? res.data.total_found : fetchedTracks.length);
      if (typeof res.data.page_size === 'number') setPageSize(res.data.page_size);
      setSeedTrack(fetchedSeed ? { ...fetchedSeed } : null);
      setQueryAnalysis(res.data.queryAnalysis ? { ...res.data.queryAnalysis } : null);

      const options: ArtistOption[] = res.data.artist_options || [];
      if ((res.data.disambiguation && res.data.disambiguation.length > 0) || options.length > 0) {
        setArtistOptions(options);
        setDisambiguation(res.data.disambiguation || []);
        setNotFoundFallback(!!res.data.not_found_fallback);
      } else if (res.data.message) {
        setSearchError(res.data.message);
      }
    } catch (err: any) {
      console.error("Search failed:", err);
      const msg = err.response?.data?.error || err.message || "Failed to fetch tracks. Please try again.";
      setSearchError(msg);
      addToast(msg, "error");
    } finally {
      setIsSearching(false);
    }
  }, [followerFilter, sortBy, matchPriority, addToast, pushSearchSnapshot]);

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    performSearch(vibe);
  };

  const handleSelectVibePreset = useCallback((presetVibe: string) => {
    setVibe(presetVibe);
    performSearch(presetVibe);
  }, [performSearch]);

  const handleSelectArtist = useCallback((artist: ArtistOption) => {
    setVibe(artist.name);
    performSearch(artist.name, undefined, false, artist.id);
  }, [performSearch]);

  const handleSelectCandidate = useCallback((candidate: TitleCandidate) => {
    // An artist's list shows every credited name, but the track is found under its main artist.
    const query = `${candidate.queryArtist ?? candidate.artist} - ${candidate.title}`;
    setVibe(query);
    // A track picked out of an artist's catalogue carries Deezer's id for that exact recording, so
    // the server never has to search for it by name. It could not find some of them: Deezer's own
    // search returns nothing for "Substaat - Catch Me (Demo Version)", a title its album pages
    // handed us, so tapping that row used to come back empty. The text is still sent for the search
    // box and the history; the id is what finds the track.
    performSearch(query, undefined, false, undefined, candidate.deezerId);
  }, [performSearch]);

  // Followers/Sort re-filter the already-fetched results instantly on the client, but Match
  // Priority changes how the server itself scores and orders tracks - it has to re-fetch to take
  // effect. Re-running the same search automatically here keeps all three filters feeling live.
  const handleSetMatchPriority = useCallback((priority: MatchPriorityOption) => {
    setMatchPriority(priority);
    if (vibe.trim() && (seedTrack || tracks.length > 0)) {
      performSearch(vibe, priority);
    }
  }, [vibe, seedTrack, tracks.length, performSearch]);

  // Audio Playback: Full Audition for match tracks. 'continuous' plays the whole 30-second preview
  // straight through and is the default everywhere, for the seed and for matches alike. 'segments'
  // is the drop -> intro -> outro auto-cycle, now only reached by tapping a section button: it
  // plays the clip OUT OF ORDER (loudest stretch first, then back to the start), which on a clip
  // with no real internal shape meant two audible jump-cuts at points chosen by a coin toss. That
  // is what testers were reporting as a misplaced drop.
  const toggleAudition = useCallback(async (track: Track, mode: 'segments' | 'continuous' = 'continuous', startRatio?: number) => {
    // A start position means "play from here", never "stop" - see handleSeekTrack.
    if (playingTrackId === track.id && startRatio === undefined) {
      // Continuous playback has a real pause/resume (position is preserved); segmented playback
      // doesn't, so tapping it again just stops. Whether it's actually playing continuous or
      // segmented right now is whatever auditionMode already is - the caller's own `mode` default
      // doesn't matter once something is already playing.
      if (auditionMode === 'continuous') {
        if (isPaused) {
          audioEngine.resumeActiveClip();
          setIsPaused(false);
        } else {
          audioEngine.pauseActiveClip();
          setIsPaused(true);
        }
        return;
      }
      audioEngine.stop();
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionMode(null);
      setAuditionProgress(0);
      setIsPaused(false);
      return;
    }

    if (!track.previewUrl) {
      addToast("Audio preview stream unavailable for this cut.", "error");
      return;
    }

    setCurrentTrack(track);
    setPlayingTrackId(track.id);
    setLoadingTrackId(track.id);
    // Segmented playback leads with the drop (see playSmartAudition), so the label starts there
    // too - otherwise the card flashes INTRO for a moment before the engine reports the real phase.
    setAuditionPhase(mode === 'continuous' ? null : 'drop');
    setAuditionMode(mode);
    setAuditionProgress(0);
    setIsPaused(false);
    logTrackEvent('play');

    const resetPlaybackState = () => {
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionMode(null);
      setAuditionProgress(0);
      setIsPaused(false);
    };

    try {
      if (mode === 'continuous') {
        await audioEngine.playContinuousTrack(track.previewUrl, {
          startRatio,
          onProgress: (progress) => {
            setLoadingTrackId(null);
            setAuditionProgress(progress);
          },
          onEnded: resetPlaybackState,
          onError: (errMsg) => {
            resetPlaybackState();
            addToast(errMsg || "Audio preview stream error.", "error");
          }
        });
      } else {
        await audioEngine.playSmartAudition(track.previewUrl, {
          onProgress: (phase, progress) => {
            setLoadingTrackId(null);
            setAuditionPhase(phase);
            // The waveform shown during a phase is zoomed to that phase's own section (see
            // WaveformPlayhead usage in TrackCard/MiniPlayer/FullScreenPlayer), so progress here
            // is relative to that section's own clip, not the full track.
            setAuditionProgress(progress);
          },
          onEnded: resetPlaybackState,
          onError: (errMsg) => {
            resetPlaybackState();
            addToast(errMsg || "Audio preview stream error.", "error");
          }
        });
      }
    } catch (err: any) {
      console.error("Audition playback failed:", err);
      resetPlaybackState();
      addToast("Failed to stream audio preview.", "error");
    }
  }, [playingTrackId, auditionMode, isPaused, addToast]);

  // A clip from Deezer for a song Crate has not analysed yet (the artist page's "not analysed yet" rows). It goes through the same engine and the same
  // playing/loading state as a track, under its own key, so any other play replaces it and the two can never both look "playing". No mini player: it
  // is not a measured track.
  const playClip = useCallback(async (key: string, url: string) => {
    const reset = () => {
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionMode(null);
      setAuditionProgress(0);
      setIsPaused(false);
    };
    if (playingTrackId === key) {
      audioEngine.stop();
      reset();
      return;
    }
    setPlayingTrackId(key);
    setLoadingTrackId(key);
    setAuditionPhase(null);
    setAuditionMode('continuous');
    setAuditionProgress(0);
    setIsPaused(false);
    try {
      await audioEngine.playContinuousTrack(url, {
        onProgress: (progress) => { setLoadingTrackId(null); setAuditionProgress(progress); },
        onEnded: reset,
        onError: (errMsg) => { reset(); addToast(errMsg || "Audio preview stream error.", "error"); },
      });
    } catch {
      reset();
      addToast("Failed to stream audio preview.", "error");
    }
  }, [playingTrackId, addToast]);

  // A tap on any waveform - card, bottom bar or full-screen player. The track that is already
  // playing (or paused) jumps there and plays; any other track starts playing from that spot, so a
  // tap is never wasted on a track that happens not to be loaded yet. Capped just short of the end
  // so a tap on the last sliver still plays something.
  const handleSeekTrack = useCallback((track: Track, ratio: number) => {
    const at = Math.max(0, Math.min(0.97, ratio));
    if (playingTrackId === track.id && auditionMode === 'continuous') {
      audioEngine.seekActiveClip(at);
      if (isPaused) {
        audioEngine.resumeActiveClip();
        setIsPaused(false);
      }
      return;
    }
    void toggleAudition(track, 'continuous', at);
  }, [playingTrackId, auditionMode, isPaused, toggleAudition]);

  // Audio Playback: Reference Seed Track Audition - always the full continuous preview, since
  // there's no separate list card for it to offer a quick segment preview from.
  const toggleSeedAudition = useCallback((seed: SeedTrackData) => {
    if (!seed.previewUrl) {
      addToast("Preview stream unavailable for reference track.", "info");
      return;
    }

    return toggleAudition(seedTrackToTrack(seed), 'continuous');
  }, [toggleAudition, addToast]);

  // Handle Specific Segment Playback (Intro, Drop, Outro)
  const handleSelectPhase = useCallback(async (phase: 'intro' | 'drop' | 'outro', trackOverride?: Track) => {
    const track = trackOverride || currentTrack;
    if (!track || !track.previewUrl) {
      addToast("Audio preview stream unavailable for this cut.", "error");
      return;
    }

    // Tapping the same phase that's already loaded for this track toggles pause/resume in place,
    // instead of restarting that clip from the beginning.
    if (playingTrackId === track.id && auditionPhase === phase) {
      if (isPaused) {
        audioEngine.resumeActiveClip();
        setIsPaused(false);
      } else {
        audioEngine.pauseActiveClip();
        setIsPaused(true);
      }
      return;
    }

    setCurrentTrack(track);
    setPlayingTrackId(track.id);
    setLoadingTrackId(track.id);
    setAuditionPhase(phase);
    setAuditionMode('segments');
    setIsPaused(false);

    const resetPlaybackState = () => {
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionMode(null);
      setAuditionProgress(0);
    };

    try {
      await audioEngine.playSegment(track.previewUrl, phase, {
        onProgress: (p, progress) => {
          setLoadingTrackId(null);
          // The waveform shown during a phase is zoomed to that phase's own section, so progress
          // here is relative to that section's own clip, not the full track.
          setAuditionProgress(progress);
        },
        onEnded: resetPlaybackState,
        onError: (errMsg) => {
          resetPlaybackState();
          addToast(errMsg || "Segment preview failed.", "error");
        }
      });
    } catch (err: any) {
      console.error("Segment audition playback error:", err);
      resetPlaybackState();
      addToast("Failed to preview segment.", "error");
    }
  }, [currentTrack, playingTrackId, auditionPhase, isPaused, addToast]);

  return (
    <div className="flex justify-center h-[100dvh] overflow-hidden bg-[#020904] text-white antialiased font-sans">
      {/* 390px Mobile Viewport Container */}
      {/* 390px is the phone. On a laptop that left Crate as a narrow strip down the middle of an
            empty screen - himan digs on a laptop and asked for a desktop version, and this is most of
            what he meant. The app is ONE design at every size: a phone-width column, and a tablet-size
            frame (680px) from md up - a laptop gets that same frame, centred, not a wider or different
            layout (Mahta, 2026-11-18). Nothing below md moves at all. */}
      <div className="w-full max-w-[390px] md:max-w-[680px] h-[100dvh] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] relative overflow-hidden shadow-2xl">
        {/* Toast notifications */}
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />

        {/* ADD TO HOME SCREEN HINT (dismissible, shown once) */}
        <InstallBanner />

        {/* TOP SEARCH & BRAND HEADER */}
        <header className="shrink-0 bg-[#041208] border-b-[1.5px] border-[#47106B]/40">
          <TopSearchBar
            vibe={vibe}
            setVibe={setVibe}
            isSearching={isSearching}
            onSearch={handleSearch}
            onSelectHistory={(query) => {
              setVibe(query);
              performSearch(query);
            }}
            onClear={clearSearch}
          />
        </header>

        {/* SEARCH RESULTS / SAVED TRACKS TAB SWITCH */}
        <ViewTabs
          active={activeView}
          onChange={setActiveView}
          onInvite={device.guest ? undefined : () => setIsInvitePanelOpen(true)}
          // A guest has no pass to come back with, so signing out would only lose their saves: no button for them.
          onSignOut={device.guest ? undefined : () => setIsSignOutOpen(true)}
          onWhatsNew={() => {
            // Only the star's badge clears here. Marking the entries read is left to the sheet, on
            // close - otherwise they are already "seen" by the time it renders and it can never show
            // which lines are new to this tester.
            setIsWhatsNewOpen(true);
            setHasUnread(false);
          }}
          hasUnreadNews={hasUnread}
        />

        {/* Filters only appear once there's something to filter - kept off the empty start screen */}
        {/* Hidden during the disambiguation picker - nothing there is analyzed yet, so filters have nothing to act on */}
        {activeView === 'search' && (tracks.length > 0 || seedTrack || isSearching) && !disambiguation && (
          <CompactFilterBar
            followerFilter={followerFilter}
            setFollowerFilter={setFollowerFilter}
            sortBy={sortBy}
            setSortBy={setSortBy}
            matchPriority={matchPriority}
            setMatchPriority={handleSetMatchPriority}
          />
        )}

        {/* MAIN BODY VIEWPORT (Curated Starting Screen -> Digging Radar, or Saved) */}
        <main className="flex-1 flex min-h-0 overflow-hidden relative">
          {activeView === 'search' ? (
            <DiggingRadar
              tracks={tracks}
              searchQuery={vibe}
              seedTrack={seedTrack}
              queryAnalysis={queryAnalysis}
              isSearching={isSearching}
              searchError={searchError}
              disambiguation={disambiguation}
              artistOptions={artistOptions}
              notFoundFallback={notFoundFallback}
              onSelectArtist={handleSelectArtist}
              onSelectCandidate={handleSelectCandidate}
              followerFilter={followerFilter}
              sortBy={sortBy}
              onSelectVibePreset={handleSelectVibePreset}
              onShowToast={addToast}
              playingTrackId={playingTrackId}
              loadingTrackId={loadingTrackId}
              auditionPhase={auditionPhase}
              auditionProgress={auditionProgress}
              onToggleAudition={(track) => toggleAudition(track)}
              onToggleSeedAudition={(seed) => toggleSeedAudition(seed)}
              onOpenFullScreen={(track) => {
                setCurrentTrack(track);
                setIsFullScreenPlayerOpen(true);
              }}
              onSelectPhase={(phase, track) => handleSelectPhase(phase, track)}
              onSeekTrack={handleSeekTrack}
              totalFound={totalFound}
              pageSize={pageSize}
              onLoadMore={loadMoreMatches}
              isLoadingMore={isLoadingMore}
            />
          ) : (
            <SavedView
              onOpenTrack={(track) => {
                setCurrentTrack(track);
                setIsFullScreenPlayerOpen(true);
              }}
            />
          )}
          {/* Bottom fade, so the list dissolves under the bubble instead of being hard-clipped. It lives
              inside <main> because main ends exactly where the mini player begins: anchored to the
              whole screen instead, it lay across the player and washed it out. */}
          <div
            className="absolute left-0 right-0 bottom-0 pointer-events-none z-40"
            style={{
              height: currentTrack ? 96 : 110,
              background: 'linear-gradient(to bottom, rgba(4,18,8,0) 0%, rgba(4,18,8,0.75) 55%, rgba(4,18,8,0.96) 100%)',
            }}
          />
        </main>

        {/* MINI PLAYER (Docked at the bottom when previewing) */}
        {currentTrack && (
          <MiniPlayer
            track={currentTrack}
            isPlaying={playingTrackId === currentTrack.id && !isPaused}
            isLoading={loadingTrackId === currentTrack.id}
            auditionPhase={auditionPhase}
            auditionProgress={auditionProgress}
            onTogglePlay={() => {
              if (currentTrack.id === 'seed-track-reference' && seedTrack) {
                toggleSeedAudition(seedTrack);
              } else {
                toggleAudition(currentTrack);
              }
            }}
            onExpand={() => setIsFullScreenPlayerOpen(true)}
            onSeek={(ratio) => handleSeekTrack(currentTrack, ratio)}
          />
        )}

        {/* FULL SCREEN PLAYER MODAL */}
        <FullScreenPlayer
          track={currentTrack}
          searchQuery={vibe}
          isOpen={isFullScreenPlayerOpen}
          isPlaying={currentTrack ? playingTrackId === currentTrack.id && !isPaused : false}
          isLoading={currentTrack ? loadingTrackId === currentTrack.id : false}
          auditionPhase={auditionPhase}
          auditionProgress={auditionProgress}
          elevated={sheets.length > 0}
          // Compare with the searched track only when this one is one of its matches on screen (not a saved or artist-page track).
          against={currentTrack && seedTrack && tracks.some((t) => t.id === currentTrack.id) ? seedTrack : null}
          onClose={() => setIsFullScreenPlayerOpen(false)}
          onTogglePlay={() => {
            if (currentTrack?.id === 'seed-track-reference' && seedTrack) {
              toggleSeedAudition(seedTrack);
            } else if (currentTrack) {
              // Plays/pauses whichever section is currently loaded; with nothing loaded it plays
              // the clip start to finish, which is what a play button should mean.
              if (auditionPhase) handleSelectPhase(auditionPhase, currentTrack);
              else toggleAudition(currentTrack, 'continuous');
            }
          }}
          onSeek={(ratio) => { if (currentTrack) handleSeekTrack(currentTrack, ratio); }}
          onSelectPhase={(phase) => handleSelectPhase(phase)}
          onPlayFullClip={() => {
            if (currentTrack?.id === 'seed-track-reference' && seedTrack) toggleSeedAudition(seedTrack);
            else if (currentTrack) toggleAudition(currentTrack, 'continuous');
          }}
          saveId={currentTrack?.id === 'seed-track-reference' ? seedTrack?.id : undefined}
          onFindMatches={(track) => {
            const query = `${track.artist} - ${track.title}`;
            // Everything this step has already offered: the seed, the track being dug into, and the
            // rest of the list on screen. Two tracks a few BPM apart share most of their candidates,
            // so carrying only the seed forward still returned two thirds of the same list - digging
            // has to move somewhere new, and anything skipped here is still one Back away.
            const trail = dugTrail.current;
            for (const id of [seedTrack?.id, track.id, ...tracks.map((t) => t.id)]) {
              if (id && !trail.includes(id)) trail.push(id);
            }
            setIsFullScreenPlayerOpen(false);
            setVibe(query);
            performSearch(query, undefined, true);
          }}
        />

        {isInvitePanelOpen && (
          <InvitePanel deviceId={device.deviceId} onClose={() => setIsInvitePanelOpen(false)} />
        )}

        {isWhatsNewOpen && <WhatsNewSheet onClose={() => setIsWhatsNewOpen(false)} />}

        {isSignOutOpen && (
          <SignOutDialog
            device={device}
            onClose={() => setIsSignOutOpen(false)}
            onSignedOut={() => {
              audioEngine.stop();
              // A full reload, not a state reset: it drops every in-memory list and lands on the sign-in screen
              window.location.replace('/');
            }}
          />
        )}

        {sheets.map((sheet, i) => {
          // Only the top page answers Esc, and not while the full-screen view (which answers it) is open.
          const active = i === sheets.length - 1 && !isFullScreenPlayerOpen;
          return sheet.kind === 'label' ? (
            <LabelSheet
              key={`${i}-label-${sheet.name}`}
              label={sheet.name}
              deviceId={device.deviceId}
              active={active}
              onClose={closeTopSheet}
              onPickArtist={(a) => {
                if (artistPagesOn) {
                  openArtistPage({ name: a.name });
                } else {
                  // Artist pages are off: a tap is a fresh search for them, as typing the name would be.
                  setVibe(a.name);
                  performSearch(a.name);
                }
              }}
            />
          ) : (
            <ArtistSheet
              key={`${i}-artist-${sheet.artistId ?? sheet.trackId}`}
              name={sheet.name}
              artistId={sheet.artistId}
              trackId={sheet.trackId}
              deviceId={device.deviceId}
              active={active}
              onClose={closeTopSheet}
              onOpenTrack={(track) => {
                // The track opens full-screen above the page; closing it returns to the page.
                setCurrentTrack(track);
                setIsFullScreenPlayerOpen(true);
              }}
              playingTrackId={playingTrackId}
              loadingTrackId={loadingTrackId}
              isPaused={isPaused}
              onTogglePlay={(track) => toggleAudition(track)}
              onPlayClip={playClip}
              onDigFrom={(row) => {
                // Same as tapping that song in the search list: close the pages and dig from it (Crate analyses it if it has not yet).
                closeAllSheets();
                handleSelectCandidate({ artist: row.artists.join(', '), title: row.title, coverArt: row.cover, queryArtist: row.queryArtist, deezerId: row.deezerId });
              }}
            />
          );
        })}

        <SaveOfferBar hasDockedPlayer={!!currentTrack} />

        <FeedbackBubble deviceId={device.deviceId} hasDockedPlayer={!!currentTrack} />
      </div>
    </div>
  );
}
