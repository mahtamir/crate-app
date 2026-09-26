import React, { useState, useCallback } from 'react';
import axios from 'axios';
import { Track, QueryAnalysis, SeedTrackData } from './types';
import { audioEngine } from './lib/audioEngine';
import { TopSearchBar } from './components/TopSearchBar';
import { CompactFilterBar, FollowerFilterOption, SortOption } from './components/CompactFilterBar';
import { DiggingRadar } from './components/DiggingRadar';
import { MiniPlayer } from './components/MiniPlayer';
import { FullScreenPlayer } from './components/FullScreenPlayer';
import { ToastContainer, ToastMessage } from './components/Toast';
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

  // Simplified DJ Horizontal Filters: Followers and Sort
  const [followerFilter, setFollowerFilter] = useState<FollowerFilterOption>('any');
  const [sortBy, setSortBy] = useState<SortOption>('match');
  const [looseMatches, setLooseMatches] = useState(false);

  // Main content: search/results, or the Saved list
  const [activeView, setActiveView] = useState<MainView>('search');

  // Audio Playback & Player Presentation State
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [auditionPhase, setAuditionPhase] = useState<'intro' | 'drop' | 'outro' | null>(null);
  const [auditionProgress, setAuditionProgress] = useState<number>(0);
  const [isFullScreenPlayerOpen, setIsFullScreenPlayerOpen] = useState<boolean>(false);

  // Notifications
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((message: string, type: 'error' | 'success' | 'info' = 'error') => {
    const id = Math.random().toString(36).substring(7);
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // Handle Search Flow
  const performSearch = useCallback(async (searchQuery: string, looseOverride?: boolean) => {
    const query = searchQuery.trim();
    if (!query) return;

    // Reset previous search results immediately to ensure zero DOM lingering
    setTracks([]);
    setSeedTrack(null);
    setQueryAnalysis(null);
    setIsSearching(true);
    setSearchError(null);

    try {
      const res = await axios.post('/api/search', {
        vibe: query,
        filters: {
          followers: followerFilter,
          sort: sortBy,
          looseMatches: looseOverride ?? looseMatches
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

      if (res.data.message) {
        addToast(res.data.message, "info");
      }
    } catch (err: any) {
      console.error("Search failed:", err);
      const msg = err.response?.data?.error || err.message || "Failed to fetch tracks. Please try again.";
      setSearchError(msg);
      addToast(msg, "error");
    } finally {
      setIsSearching(false);
    }
  }, [followerFilter, sortBy, looseMatches, addToast]);

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    performSearch(vibe);
  };

  // The match-score floor is enforced server-side (it decides which candidates are even
  // returned), so toggling it re-runs the last search immediately rather than just re-filtering
  // client-side, unlike the Followers/Sort controls.
  const handleToggleLooseMatches = useCallback((value: boolean) => {
    setLooseMatches(value);
    performSearch(vibe, value);
  }, [vibe, performSearch]);

  const handleSelectVibePreset = useCallback((presetVibe: string) => {
    setVibe(presetVibe);
    performSearch(presetVibe);
  }, [performSearch]);

  // Audio Playback: Full Audition for match tracks
  const toggleAudition = useCallback(async (track: Track) => {
    if (playingTrackId === track.id) {
      audioEngine.stop();
      setPlayingTrackId(null);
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
    setAuditionPhase('intro');
    setAuditionProgress(0);

    try {
      await audioEngine.playSmartAudition(track.previewUrl, {
        onProgress: (phase, progress) => {
          setAuditionPhase(phase);
          setAuditionProgress(progress);
        },
        onEnded: () => {
          setPlayingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
        },
        onError: (errMsg) => {
          setPlayingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
          addToast(errMsg || "Audio preview stream error.", "error");
        }
      });
    } catch (err: any) {
      console.error("Audition playback failed:", err);
      setPlayingTrackId(null);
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
    setAuditionPhase('intro');
    setAuditionProgress(0);

    try {
      await audioEngine.playContinuousTrack(seed.previewUrl, {
        onProgress: (progress) => {
          setAuditionProgress(progress);
        },
        onEnded: () => {
          setPlayingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
        },
        onError: (errMsg) => {
          setPlayingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
          addToast(errMsg || "Audio preview stream error.", "error");
        }
      });
    } catch (err: any) {
      console.error("Seed preview failed:", err);
      setPlayingTrackId(null);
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
    setAuditionPhase(phase);

    try {
      await audioEngine.playSegment(track.previewUrl, phase, {
        onProgress: (p, progress) => {
          setAuditionProgress(progress);
        },
        onEnded: () => {
          setPlayingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
        },
        onError: (errMsg) => {
          setPlayingTrackId(null);
          setAuditionPhase(null);
          setAuditionProgress(0);
          addToast(errMsg || "Segment preview failed.", "error");
        }
      });
    } catch (err: any) {
      console.error("Segment audition playback error:", err);
      setPlayingTrackId(null);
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

        {/* SIMPLIFIED HORIZONTAL FILTER ROW (only relevant to search results) */}
        {activeView === 'search' && (
          <CompactFilterBar
            followerFilter={followerFilter}
            setFollowerFilter={setFollowerFilter}
            sortBy={sortBy}
            setSortBy={setSortBy}
            looseMatches={looseMatches}
            onToggleLooseMatches={handleToggleLooseMatches}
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
              followerFilter={followerFilter}
              sortBy={sortBy}
              onSelectVibePreset={handleSelectVibePreset}
              onShowToast={addToast}
              playingTrackId={playingTrackId}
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
