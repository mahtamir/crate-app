import React, { useState, useCallback } from 'react';
import axios from 'axios';
import { Track, QueryAnalysis, SeedTrackData, TitleCandidate } from './types';
import { audioEngine } from './lib/audioEngine';
import { TopSearchBar } from './components/TopSearchBar';
import { CompactFilterBar, FollowerFilterOption, SortOption, MatchPriorityOption } from './components/CompactFilterBar';
import { DiggingRadar } from './components/DiggingRadar';
import { MiniPlayer } from './components/MiniPlayer';
import { FullScreenPlayer } from './components/FullScreenPlayer';
import { ToastContainer, ToastMessage } from './components/Toast';
import { InstallBanner } from './components/InstallBanner';
import { ViewTabs, MainView } from './components/ViewTabs';
import { SavedView } from './components/SavedView';

export default function App() {
  // Core Search & Match State - starts empty to show curated genre starting points
  const [vibe, setVibe] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [seedTrack, setSeedTrack] = useState<SeedTrackData | null>(null);
  const [queryAnalysis, setQueryAnalysis] = useState<QueryAnalysis | null>(null);
  const [disambiguation, setDisambiguation] = useState<TitleCandidate[] | null>(null);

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

  // Handle Search Flow
  const performSearch = useCallback(async (searchQuery: string, priorityOverride?: MatchPriorityOption) => {
    const query = searchQuery.trim();
    if (!query) return;

    // Reset previous search results immediately to ensure zero DOM lingering
    setTracks([]);
    setSeedTrack(null);
    setQueryAnalysis(null);
    setDisambiguation(null);
    setIsSearching(true);
    setSearchError(null);

    try {
      const res = await axios.post('/api/search', {
        vibe: query,
        filters: {
          followers: followerFilter,
          sort: sortBy,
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
      setSeedTrack(fetchedSeed ? { ...fetchedSeed } : null);
      setQueryAnalysis(res.data.queryAnalysis ? { ...res.data.queryAnalysis } : null);

      if (res.data.disambiguation && res.data.disambiguation.length > 0) {
        setDisambiguation(res.data.disambiguation);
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
  }, [followerFilter, sortBy, matchPriority, addToast]);

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    performSearch(vibe);
  };

  const handleSelectVibePreset = useCallback((presetVibe: string) => {
    setVibe(presetVibe);
    performSearch(presetVibe);
  }, [performSearch]);

  const handleSelectCandidate = useCallback((candidate: TitleCandidate) => {
    const query = `${candidate.artist} - ${candidate.title}`;
    setVibe(query);
    performSearch(query);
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

  // Audio Playback: Full Audition for match tracks
  const toggleAudition = useCallback(async (track: Track) => {
    if (playingTrackId === track.id) {
      audioEngine.stop();
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionProgress(0);
      return;
    }

    if (!track.previewUrl) {
      addToast("Audio preview stream unavailable for this cut.", "error");
      return;
    }

    setCurrentTrack(track);
    setPlayingTrackId(track.id);
    setLoadingTrackId(track.id);
    setAuditionPhase('intro');
    setAuditionProgress(0);

    try {
      await audioEngine.playSmartAudition(track.previewUrl, {
        onProgress: (phase, progress, currentTime, duration) => {
          setLoadingTrackId(null);
          setAuditionPhase(phase);
          // Same fix as manual segment selection: position the playhead against the full-track
          // waveform using the segment's real absolute position, not its own 0-1 clip progress.
          setAuditionProgress(duration ? (currentTime ?? 0) / duration : progress);
        },
        onEnded: () => {
          setPlayingTrackId(null);
          setLoadingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
        },
        onError: (errMsg) => {
          setPlayingTrackId(null);
          setLoadingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
          addToast(errMsg || "Audio preview stream error.", "error");
        }
      });
    } catch (err: any) {
      console.error("Audition playback failed:", err);
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionProgress(0);
      addToast("Failed to stream audio preview.", "error");
    }
  }, [playingTrackId, addToast]);

  // Audio Playback: Reference Seed Track Audition
  const toggleSeedAudition = useCallback(async (seed: SeedTrackData) => {
    const seedId = 'seed-track-reference';
    if (playingTrackId === seedId) {
      audioEngine.stop();
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionProgress(0);
      return;
    }

    if (!seed.previewUrl) {
      addToast("Preview stream unavailable for reference track.", "info");
      return;
    }

    // Wrap seed into Track representation
    const seedAsTrack: Track = {
      id: seedId,
      track_id: seedId,
      artist: seed.artist,
      title: seed.title,
      label: "",
      bpm: seed.bpm,
      key: seed.key,
      energy: seed.energy,
      danceability: seed.danceability,
      coverArt: seed.coverArt || null,
      previewUrl: seed.previewUrl,
      preview_url: seed.previewUrl,
      spotify_url: seed.spotify_url,
      full_track_url: seed.spotify_url
    };

    setCurrentTrack(seedAsTrack);
    setPlayingTrackId(seedId);
    setLoadingTrackId(seedId);
    setAuditionPhase('intro');
    setAuditionProgress(0);

    try {
      await audioEngine.playContinuousTrack(seed.previewUrl, {
        onProgress: (progress) => {
          setLoadingTrackId(null);
          setAuditionProgress(progress);
        },
        onEnded: () => {
          setPlayingTrackId(null);
          setLoadingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
        },
        onError: (errMsg) => {
          setPlayingTrackId(null);
          setLoadingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
          addToast(errMsg || "Audio preview stream error.", "error");
        }
      });
    } catch (err: any) {
      console.error("Seed preview failed:", err);
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionProgress(0);
      addToast("Failed to stream reference audio preview.", "error");
    }
  }, [playingTrackId, addToast]);

  // Handle Specific Segment Playback (Intro, Drop, Outro)
  const handleSelectPhase = useCallback(async (phase: 'intro' | 'drop' | 'outro', trackOverride?: Track) => {
    const track = trackOverride || currentTrack;
    if (!track || !track.previewUrl) {
      addToast("Audio preview stream unavailable for this cut.", "error");
      return;
    }

    setCurrentTrack(track);
    setPlayingTrackId(track.id);
    setLoadingTrackId(track.id);
    setAuditionPhase(phase);

    try {
      await audioEngine.playSegment(track.previewUrl, phase, {
        onProgress: (p, progress, currentTime, duration) => {
          setLoadingTrackId(null);
          // The waveform always shows the whole track, so the playhead needs the segment's real
          // position within it (currentTime/duration) - progress alone is relative to just the
          // segment's own clip and would sweep the full bar no matter which section is playing.
          setAuditionProgress(duration > 0 ? currentTime / duration : progress);
        },
        onEnded: () => {
          setPlayingTrackId(null);
          setLoadingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
        },
        onError: (errMsg) => {
          setPlayingTrackId(null);
          setLoadingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
          addToast(errMsg || "Segment preview failed.", "error");
        }
      });
    } catch (err: any) {
      console.error("Segment audition playback error:", err);
      setPlayingTrackId(null);
      setLoadingTrackId(null);
      setAuditionPhase(null);
      setAuditionProgress(0);
      addToast("Failed to preview segment.", "error");
    }
  }, [currentTrack, addToast]);

  return (
    <div className="flex justify-center min-h-screen bg-[#020904] text-white antialiased font-sans">
      {/* 390px Mobile Viewport Container */}
      <div className="w-full max-w-[390px] h-[100dvh] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] relative overflow-hidden shadow-2xl">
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
            onClear={() => {
              setVibe('');
              setTracks([]);
              setSeedTrack(null);
              setQueryAnalysis(null);
            }}
          />
        </header>

        {/* SEARCH RESULTS / SAVED TRACKS TAB SWITCH */}
        <ViewTabs active={activeView} onChange={setActiveView} />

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
              seedTrack={seedTrack}
              queryAnalysis={queryAnalysis}
              isSearching={isSearching}
              searchError={searchError}
              disambiguation={disambiguation}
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
            />
          ) : (
            <SavedView
              onOpenTrack={(track) => {
                setCurrentTrack(track);
                setIsFullScreenPlayerOpen(true);
              }}
            />
          )}
        </main>

        {/* MINI PLAYER (Docked at the bottom when previewing) */}
        {currentTrack && (
          <MiniPlayer
            track={currentTrack}
            isPlaying={playingTrackId === currentTrack.id}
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
          />
        )}

        {/* FULL SCREEN PLAYER MODAL */}
        <FullScreenPlayer
          track={currentTrack}
          isOpen={isFullScreenPlayerOpen}
          isPlaying={currentTrack ? playingTrackId === currentTrack.id : false}
          isLoading={currentTrack ? loadingTrackId === currentTrack.id : false}
          auditionPhase={auditionPhase}
          auditionProgress={auditionProgress}
          onClose={() => setIsFullScreenPlayerOpen(false)}
          onTogglePlay={() => {
            if (currentTrack?.id === 'seed-track-reference' && seedTrack) {
              toggleSeedAudition(seedTrack);
            } else if (currentTrack) {
              toggleAudition(currentTrack);
            }
          }}
          onSelectPhase={(phase) => handleSelectPhase(phase)}
          saveId={currentTrack?.id === 'seed-track-reference' ? seedTrack?.id : undefined}
        />
      </div>
    </div>
  );
}
