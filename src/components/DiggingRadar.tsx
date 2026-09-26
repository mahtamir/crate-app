import React, { useState, useMemo } from 'react';
import { Disc, AlertCircle, Sparkles, Sliders, ArrowRight } from 'lucide-react';
import { Track, QueryAnalysis, SeedTrackData } from '../types';
import { TrackCard } from './TrackCard';
import { SeedTrackHeader } from './SeedTrackHeader';
import { FollowerFilterOption, SortOption } from './CompactFilterBar';
import { getArtistFollowerCount } from '../data/undergroundArtists';

interface DiggingRadarProps {
  tracks: Track[];
  seedTrack: SeedTrackData | null;
  queryAnalysis: QueryAnalysis | null;
  isSearching: boolean;
  searchError: string | null;
  followerFilter: FollowerFilterOption;
  sortBy: SortOption;
  onSelectVibePreset: (vibe: string) => void;
  onShowToast: (message: string, type?: 'error' | 'success' | 'info') => void;
  playingTrackId: string | null;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onToggleAudition: (track: Track) => void;
  onToggleSeedAudition?: (seed: SeedTrackData) => void;
  onOpenFullScreen: (track: Track) => void;
  onSelectPhase?: (phase: 'intro' | 'drop' | 'outro', track: Track) => void;
  onManualSearch?: (query: string, manual: { bpm: number; key: string; genre: string }) => void;
}

export const DiggingRadar: React.FC<DiggingRadarProps> = ({
  tracks,
  seedTrack,
  queryAnalysis,
  isSearching,
  searchError,
  followerFilter,
  sortBy,
  onSelectVibePreset,
  playingTrackId,
  auditionPhase,
  auditionProgress,
  onToggleAudition,
  onToggleSeedAudition,
  onOpenFullScreen,
  onSelectPhase,
  onManualSearch,
}) => {
  // Manual tuning form state
  const [manualBpm, setManualBpm] = useState<number>(seedTrack?.bpm || 130);
  const [manualKey, setManualKey] = useState<string>(seedTrack?.key || '8A');
  const [manualGenre, setManualGenre] = useState<string>(seedTrack?.genre_inferred || 'Techno');

  // Filter only by followers client-side
  const filteredTracks = useMemo(() => {
    return tracks.filter((t) => {
      if (followerFilter !== 'any') {
        const followerCount = t.artist_follower_count ?? getArtistFollowerCount(t.artist);
        const tier = t.follower_category;

        if (followerFilter === 'underground') {
          if (tier === 'underground') return true;
          if (followerCount !== undefined && followerCount < 5000) return true;
          return false;
        } else if (followerFilter === 'emerging') {
          if (tier === 'emerging') return true;
          if (followerCount !== undefined && followerCount >= 5000 && followerCount <= 50000) return true;
          return false;
        }
      }
      return true;
    });
  }, [tracks, followerFilter]);

  // Sort the results list
  const sortedTracks = useMemo(() => {
    console.log(`[DIGGING RADAR] Received ${tracks.length} tracks. Active sortBy: "${sortBy}", followerFilter: "${followerFilter}"`);
    const list = [...filteredTracks];
    let resultList = list;
    if (sortBy === 'match') {
      // Backend returns results strictly ordered by exact Euclidean vector distance.
      // Preserve the backend's exact ranking rather than re-sorting by rounded match_score and follower count.
      resultList = list;
    } else if (sortBy === 'bpm-asc') {
      resultList = list.sort((a, b) => (a.bpm || 0) - (b.bpm || 0));
    } else if (sortBy === 'bpm-desc') {
      resultList = list.sort((a, b) => (b.bpm || 0) - (a.bpm || 0));
    }
    console.log('[DIGGING RADAR] First 3 tracks AFTER sorting:', resultList.slice(0, 3).map(t => ({
      artist: t.artist,
      title: t.title,
      match_score: t.match_score ?? t.underground_score
    })));
    return resultList;
  }, [tracks, filteredTracks, sortBy, followerFilter]);

  // Exact 5 pre-curated starting options
  const curatedStartingOptions = [
    { title: "Detroit Techno 135 BPM", tag: "135 BPM • Roland 909 • Motor City", query: "Detroit Techno 135 BPM" },
    { title: "Acid House Classics", tag: "124-128 BPM • TB-303 • Chicago / UK", query: "Acid House Classics" },
    { title: "UK Garage 2-Step", tag: "134 BPM • Syncopated Swing • London", query: "UK Garage 2-Step" },
    { title: "Minimal Techno Berlin", tag: "126 BPM • Microhouse • Perlon / Basic Channel", query: "Minimal Techno Berlin" },
    { title: "Deep House Vibes", tag: "124 BPM • Warm Rhodes • Organic Low-End", query: "Deep House Vibes" }
  ];

  const isSeedPlaying = playingTrackId === 'seed-track-reference';

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!seedTrack) return;
    const query = `${seedTrack.artist} - ${seedTrack.title}`;
    if (onManualSearch) {
      onManualSearch(query, {
        bpm: Number(manualBpm) || 128,
        key: manualKey || '8A',
        genre: manualGenre || 'Techno'
      });
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#041208] overflow-y-auto px-3.5 py-2.5 select-none">
      {/* Search error notification */}
      {searchError && (
        <div className="p-3 bg-red-950/80 border-[1.5px] border-red-500/50 text-red-200 rounded-[4px] text-xs flex items-center gap-2 mb-3 font-sans">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <p className="leading-snug">{searchError}</p>
        </div>
      )}

      {/* Manual BPM & Key Prompt when unindexed on Spotify */}
      {seedTrack?.notFoundOnSpotify && (
        <div className="p-4 bg-[#1a1a2e] border-[1.5px] border-[#7424A9] rounded-[4px] mb-3 shadow-xl">
          <div className="flex items-center gap-2 text-[#2ebd54] mb-2 font-mono text-xs font-bold uppercase">
            <Sliders className="w-4 h-4 text-[#7424A9]" />
            <span>Manual Track DNA Input</span>
          </div>
          <p className="text-[13px] text-white font-sans font-bold leading-snug">
            Couldn't find <span className="text-[#2ebd54]">"{seedTrack.title}"</span> on Spotify.
          </p>
          <p className="text-[11.5px] text-[#A8A8B8] font-sans mt-0.5 mb-3 leading-relaxed">
            Please enter the BPM and key manually so I can find matches:
          </p>

          <form onSubmit={handleManualSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="text-[10px] font-mono text-[#A8A8B8] uppercase block mb-1">
                BPM (Tempo)
              </label>
              <input
                type="number"
                min="60"
                max="200"
                value={manualBpm}
                onChange={(e) => setManualBpm(Number(e.target.value))}
                className="w-full h-9 bg-[#041208] border border-[#47106B] rounded-[4px] px-2.5 text-xs text-white font-mono focus:outline-none focus:border-[#2ebd54]"
                placeholder="130"
              />
            </div>

            <div>
              <label className="text-[10px] font-mono text-[#A8A8B8] uppercase block mb-1">
                Harmonic Key (Camelot)
              </label>
              <select
                value={manualKey}
                onChange={(e) => setManualKey(e.target.value)}
                className="w-full h-9 bg-[#041208] border border-[#47106B] rounded-[4px] px-2 text-xs text-white font-mono focus:outline-none focus:border-[#2ebd54]"
              >
                {["1A", "2A", "3A", "4A", "5A", "6A", "7A", "8A", "9A", "10A", "11A", "12A",
                  "1B", "2B", "3B", "4B", "5B", "6B", "7B", "8B", "9B", "10B", "11B", "12B"].map(k => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-mono text-[#A8A8B8] uppercase block mb-1">
                Target Genre
              </label>
              <input
                type="text"
                value={manualGenre}
                onChange={(e) => setManualGenre(e.target.value)}
                className="w-full h-9 bg-[#041208] border border-[#47106B] rounded-[4px] px-2.5 text-xs text-white font-sans focus:outline-none focus:border-[#2ebd54]"
                placeholder="Techno / House"
              />
            </div>

            <div className="sm:col-span-3 mt-1">
              <button
                type="submit"
                className="w-full h-10 bg-[#1F6131] hover:bg-[#2ebd54] text-white text-xs font-sans font-black uppercase tracking-wider rounded-[4px] flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md active:scale-[0.99]"
              >
                <span>Find Matches for {seedTrack.title}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Startup Flow: 5 Pre-Curated Genre Entry Points */}
      {tracks.length === 0 && !isSearching && !searchError && !seedTrack?.notFoundOnSpotify && (
        <div className="flex-1 flex flex-col justify-center py-6 px-1 my-auto">
          {/* Header */}
          <div className="text-center mb-5">
            <div className="w-12 h-12 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center text-[#1F6131] mx-auto mb-2.5 shadow-md">
              <Disc className="w-6 h-6 stroke-[2.5]" />
            </div>
            <h2 className="text-[17px] font-black uppercase text-white tracking-tighter font-sans">
              Sonic Matchmaker
            </h2>
            <p className="text-[11.5px] text-[#A8A8B8] leading-relaxed max-w-xs mx-auto font-sans mt-0.5">
              Select a curated starting point or search any artist &amp; title to match sonic and emotional DNA.
            </p>
          </div>

          {/* Curated Starting Options Grid */}
          <div className="flex flex-col gap-2 w-full max-w-sm mx-auto">
            <div className="flex items-center justify-between px-1 mb-0.5">
              <span className="text-[10px] font-sans font-black uppercase tracking-wider text-[#A8A8B8]">
                Curated Starting Crates
              </span>
              <span className="text-[9.5px] font-mono text-[#1F6131] font-bold">
                8.6+ HIGH MATCH FLOOR
              </span>
            </div>

            {curatedStartingOptions.map((option, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectVibePreset(option.query)}
                className="group p-3 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 text-left transition-all cursor-pointer flex items-center justify-between shadow-sm active:scale-[0.99]"
              >
                <div className="flex flex-col min-w-0 pr-2">
                  <span className="text-xs font-sans font-black uppercase text-white group-hover:text-[#2ebd54] transition-colors truncate">
                    {option.title}
                  </span>
                  <span className="text-[10.5px] font-sans text-[#A8A8B8] truncate mt-0.5">
                    {option.tag}
                  </span>
                </div>
                <div className="w-6 h-6 rounded-[2px] bg-[#041208] border border-[#47106B] flex items-center justify-center text-[#A8A8B8] group-hover:text-white group-hover:border-[#1F6131] shrink-0">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Searching Skeleton / Indicator */}
      {isSearching && (
        <div className="flex-1 flex flex-col items-center justify-center py-12">
          <div className="relative w-12 h-12 mb-3">
            <div className="absolute inset-0 rounded-full border-[2px] border-[#47106B] border-t-[#1F6131] animate-spin" />
            <div className="absolute inset-2 rounded-full border-[1.5px] border-[#1F6131] border-b-transparent animate-spin-slow" />
          </div>
          <p className="text-xs font-sans font-bold uppercase tracking-widest text-white">
            Matching Sonic DNA
          </p>
          <p className="text-[10.5px] font-mono text-[#A8A8B8] mt-1">
            Analyzing BPM, Key, Energy &amp; Danceability
          </p>
        </div>
      )}

      {/* Search Results List */}
      {!isSearching && (tracks.length > 0 || seedTrack) && (
        <div className="flex flex-col gap-2 pb-24">
          {/* SEED TRACK CARD: Distinct Reference Display with Audio Preview */}
          {seedTrack && !seedTrack.notFoundOnSpotify && (
            <SeedTrackHeader
              seedTrack={seedTrack}
              isPlaying={isSeedPlaying}
              auditionProgress={isSeedPlaying ? auditionProgress : 0}
              onTogglePlay={() => onToggleSeedAudition?.(seedTrack)}
            />
          )}

          {/* Section Divider / Matches Header */}
          {tracks.length > 0 && (
            <div className="flex items-center justify-between px-1 my-1">
              <span className="text-[10.5px] font-sans font-black uppercase tracking-widest text-white">
                Matched Crates
              </span>
              <span className="px-2 py-0.5 rounded-[2px] bg-[#1F6131]/20 border border-[#1F6131] text-[9.5px] font-mono font-bold text-[#2ebd54]">
                {sortedTracks.length} REAL MATCHES
              </span>
            </div>
          )}

          {/* Render Track Cards */}
          {sortedTracks.map((track, idx) => (
            <TrackCard
              key={`${track.id || track.track_id || track.artist}-${track.title}-${track.bpm}-${idx}`}
              track={track}
              isPlaying={playingTrackId === track.id}
              auditionPhase={playingTrackId === track.id ? auditionPhase : null}
              auditionProgress={auditionProgress}
              onTapAudition={() => onToggleAudition(track)}
              onCardTap={() => onOpenFullScreen(track)}
              onSelectPhase={(phase) => onSelectPhase?.(phase, track)}
            />
          ))}

          {/* Empty filtered results indicator */}
          {sortedTracks.length === 0 && tracks.length > 0 && (
            <div className="text-center py-8 px-4 bg-[#1a1a2e]/60 rounded-[4px] border border-[#47106B]/50 my-2">
              <p className="text-xs text-white font-sans font-bold uppercase">
                No tracks match "{followerFilter}" follower filter
              </p>
              <p className="text-[11px] text-[#A8A8B8] mt-1 font-sans">
                Switch the follower filter to "Any" to view all {tracks.length} matched cuts.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
