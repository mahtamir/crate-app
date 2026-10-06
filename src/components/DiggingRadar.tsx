import React, { useMemo, useEffect, useState } from 'react';
import { Disc, AlertCircle, Sparkles } from 'lucide-react';
import { Track, QueryAnalysis, SeedTrackData, TitleCandidate } from '../types';
import { TrackCard } from './TrackCard';
import { SeedTrackHeader } from './SeedTrackHeader';
import { FollowerFilterOption, SortOption } from './CompactFilterBar';
import { seedTrackToTrack } from '../lib/trackDisplay';

interface DiggingRadarProps {
  tracks: Track[];
  /** The search text currently active, e.g. "Ignez - Euphoria" - attached to anything saved from
   *  this list so the Saved view can later show what search led to it. */
  searchQuery: string;
  seedTrack: SeedTrackData | null;
  queryAnalysis: QueryAnalysis | null;
  isSearching: boolean;
  searchError: string | null;
  disambiguation: TitleCandidate[] | null;
  onSelectCandidate: (candidate: TitleCandidate) => void;
  followerFilter: FollowerFilterOption;
  sortBy: SortOption;
  onSelectVibePreset: (vibe: string) => void;
  onShowToast: (message: string, type?: 'error' | 'success' | 'info') => void;
  playingTrackId: string | null;
  loadingTrackId: string | null;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onToggleAudition: (track: Track) => void;
  onToggleSeedAudition?: (seed: SeedTrackData) => void;
  onOpenFullScreen: (track: Track) => void;
  onSelectPhase?: (phase: 'intro' | 'drop' | 'outro', track: Track) => void;
  /** How many matches the engine found in total, not just the ones sent over. */
  totalFound?: number;
  /** Matches per page. The server sends several pages at once so paging never waits on the network. */
  pageSize?: number;
  /** Fetches the next batch when the last loaded page runs out and more exist. */
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
}

export const DiggingRadar: React.FC<DiggingRadarProps> = ({
  tracks,
  searchQuery,
  seedTrack,
  queryAnalysis,
  isSearching,
  searchError,
  disambiguation,
  onSelectCandidate,
  followerFilter,
  sortBy,
  onSelectVibePreset,
  playingTrackId,
  loadingTrackId,
  auditionPhase,
  auditionProgress,
  onToggleAudition,
  onToggleSeedAudition,
  onOpenFullScreen,
  onSelectPhase,
  totalFound,
  pageSize = 16,
  onLoadMore,
  isLoadingMore = false,
}) => {
  // Which page of the loaded matches is on screen. A DJ digs through a few hundred tracks that all
  // score above 7 (rank 64 still averages 8.9), and showing only the first 16 of them hid the rest
  // entirely. Paging keeps the screen one phone-length instead of growing to an unusable scroll.
  const [page, setPage] = useState(0);
  // A new search starts at the top; loading more does not, because the query has not changed.
  useEffect(() => { setPage(0); }, [searchQuery]);
  // Filter by the artist's real Deezer fan count. A track whose fan count is unknown
  // is not assumed to be in any tier, so it only shows under "Any".
  const filteredTracks = useMemo(() => {
    if (followerFilter === 'any') return tracks;
    return tracks.filter((t) => {
      const fans = t.artist_follower_count;
      if (typeof fans !== 'number') return false;
      if (followerFilter === 'underground') return fans < 5000;
      if (followerFilter === 'emerging') return fans >= 5000 && fans <= 50000;
      return true;
    });
  }, [tracks, followerFilter]);

  // Real counts behind the empty-filter message below: this scene may just be genuinely
  // underground (most artists under 5k fans), not a bug in the filter.
  const tierCounts = useMemo(() => {
    let underground = 0, emerging = 0, established = 0, unknown = 0;
    for (const t of tracks) {
      const fans = t.artist_follower_count;
      if (typeof fans !== 'number') unknown++;
      else if (fans < 5000) underground++;
      else if (fans <= 50000) emerging++;
      else established++;
    }
    return { underground, emerging, established, unknown };
  }, [tracks]);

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

  // Starting points: one well-known track per genre, searched by artist + title through the same
  // engine as any other search. Each was checked to resolve to a fully measured track.
  const curatedStartingOptions = [
    { title: "Detroit Techno", artist: "Rhythim Is Rhythim", track: "Strings Of Life" },
    { title: "Acid House", artist: "Phuture", track: "Acid Tracks" },
    { title: "UK Garage 2-Step", artist: "Groove Chronicles", track: "Stone Cold" },
    { title: "Minimal Techno Berlin", artist: "Basic Channel", track: "Phylyps Trak" },
    { title: "Deep House", artist: "Mr. Fingers", track: "Can You Feel It" }
  ];

  // The filter can shrink the list under the current page (switch to "Underground" on page 3), which
  // would otherwise leave the screen blank with a pager pointing nowhere.
  const pageCount = Math.max(1, Math.ceil(sortedTracks.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageTracks = sortedTracks.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const firstShown = sortedTracks.length === 0 ? 0 : safePage * pageSize + 1;
  const lastShown = safePage * pageSize + pageTracks.length;
  // More exist on the server than have been fetched, so the last loaded page is not the end of the dig.
  const moreOnServer = typeof totalFound === 'number' && totalFound > tracks.length;
  const onLastLoadedPage = safePage >= pageCount - 1;
  const canDigDeeper = !onLastLoadedPage || (moreOnServer && !!onLoadMore);

  const digDeeper = () => {
    if (!onLastLoadedPage) {
      setPage(safePage + 1);
      return;
    }
    // Out of loaded pages: fetch the next batch, and step forward so the new one lands in view.
    if (moreOnServer && onLoadMore) {
      onLoadMore();
      setPage(safePage + 1);
    }
  };

  const isSeedPlaying = playingTrackId === 'seed-track-reference';
  const isSeedLoading = loadingTrackId === 'seed-track-reference';

  const CANDIDATE_PREVIEW_COUNT = 6;
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  useEffect(() => {
    setShowAllCandidates(false);
  }, [disambiguation]);
  const visibleCandidates = showAllCandidates ? disambiguation : disambiguation?.slice(0, CANDIDATE_PREVIEW_COUNT);
  const hiddenCandidateCount = disambiguation ? disambiguation.length - CANDIDATE_PREVIEW_COUNT : 0;
  // An artist search lists one artist's tracks: say the name once up top and show where each track
  // is from, instead of repeating the name on every row.
  const singleArtist = disambiguation && disambiguation.length > 0 && disambiguation.every((c) => c.artist === disambiguation[0].artist)
    ? disambiguation[0].artist
    : null;

  return (
    <div className="flex-1 flex flex-col h-full bg-[#041208] overflow-y-auto px-3.5 py-2.5 select-none">
      {/* Search error notification */}
      {searchError && !disambiguation && (
        <div className="p-3 bg-[#2A0F14] border-[1.5px] border-[#7A2E38] text-white/90 rounded-[4px] text-xs flex items-center gap-2 mb-3 font-sans">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#C96470]" />
          <p className="leading-snug">{searchError}</p>
        </div>
      )}

      {/* Several different songs share the searched title - pick the right one instead of guessing */}
      {disambiguation && disambiguation.length > 0 && (
        <div className="mb-3">
          <div className="p-3 bg-[#1a1a2e] border-[1.5px] border-[#7424A9]/50 text-white/90 rounded-[4px] text-xs flex items-center gap-2 mb-2 font-sans">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#9b39df]" />
            <p className="leading-snug">
              {singleArtist ? <>{disambiguation?.length} tracks by <span className="font-bold text-white">{singleArtist}</span> · pick one to dig from</> : 'Pick the track you meant:'}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            {visibleCandidates?.map((candidate, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectCandidate(candidate)}
                className="group p-2.5 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 text-left transition-all cursor-pointer flex items-center gap-2.5 shadow-sm active:scale-[0.99]"
              >
                <div className="w-10 h-10 rounded-[3px] overflow-hidden bg-[#041208] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
                  {candidate.coverArt ? (
                    <img src={candidate.coverArt} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <Disc className="w-4 h-4 text-[#A8A8B8]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-sans font-bold text-white group-hover:text-[#2ebd54] transition-colors truncate">
                    {candidate.artist}
                  </p>
                  <p className="text-[11px] font-sans text-white/80 truncate">
                    {candidate.title}
                  </p>
                  {(candidate.album || candidate.year) && (
                    <p className="text-[10px] font-sans text-[#A8A8B8] truncate">
                      {candidate.album ? `from ${candidate.album}` : ''}{candidate.album && candidate.year ? ' · ' : ''}{candidate.year ? `released ${candidate.year}` : ''}
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>
          {!showAllCandidates && hiddenCandidateCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllCandidates(true)}
              className="w-full mt-1.5 py-2 rounded-[4px] border-[1.5px] border-dashed border-[#47106B] text-[11px] font-sans font-bold uppercase tracking-wider text-[#A8A8B8] hover:text-white hover:border-[#7424A9] transition-colors"
            >
              Show {hiddenCandidateCount} more
            </button>
          )}
        </div>
      )}

      {/* Startup Flow: 5 Pre-Curated Genre Entry Points - also shown below a "not found" message so the page never goes empty */}
      {tracks.length === 0 && !isSearching && !disambiguation && (
        <div className="flex-1 flex flex-col justify-center py-6 px-1 my-auto">
          {/* Header */}
          <div className="text-center mb-5">
            <div className="w-12 h-12 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center text-[#1F6131] mx-auto mb-2.5 shadow-md">
              <Disc className="w-6 h-6 stroke-[2.5]" />
            </div>
            <p className="text-[11.5px] text-[#A8A8B8] leading-relaxed max-w-xs mx-auto font-sans mt-0.5">
              Search an artist and song to find its most related vibe — underground gems, hidden picks, and tracks that'll mix right in.
            </p>
          </div>

          {/* Curated Starting Options Grid */}
          <div className="flex flex-col gap-2 w-full max-w-sm mx-auto">
            <div className="flex items-center justify-between px-1 mb-0.5">
              <span className="text-[10px] font-sans font-black uppercase tracking-wider text-[#A8A8B8]">
                Curated Starting Crates
              </span>
            </div>

            {curatedStartingOptions.map((option, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectVibePreset(`${option.artist} - ${option.track}`)}
                className="group p-3 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 text-left transition-all cursor-pointer flex items-center justify-between shadow-sm active:scale-[0.99]"
              >
                <div className="flex flex-col min-w-0 pr-2">
                  <span className="text-xs font-sans font-black uppercase text-white group-hover:text-[#2ebd54] transition-colors truncate">
                    {option.title}
                  </span>
                  <span className="text-[10.5px] font-sans text-[#A8A8B8] truncate mt-0.5">
                    {option.artist} — {option.track}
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
      {isSearching && <SearchingIndicator />}

      {/* Search Results List */}
      {!isSearching && (tracks.length > 0 || seedTrack) && (
        <div className="flex flex-col gap-2 pb-24">
          {/* SEED TRACK CARD: Distinct Reference Display with Audio Preview */}
          {seedTrack && (
            <SeedTrackHeader
              seedTrack={seedTrack}
              isPlaying={isSeedPlaying}
              isLoading={isSeedLoading}
              auditionProgress={isSeedPlaying ? auditionProgress : 0}
              onTogglePlay={() => onToggleSeedAudition?.(seedTrack)}
              onOpenFullScreen={() => onOpenFullScreen(seedTrackToTrack(seedTrack))}
            />
          )}

          {/* Section Divider / Matches Header */}
          {tracks.length > 0 && (
            <div className="flex items-center justify-between px-1 my-1">
              <span className="text-[10.5px] font-sans font-black uppercase tracking-widest text-white">
                Matched Tracks
              </span>
              <span className="px-2 py-0.5 rounded-[2px] bg-[#1F6131]/20 border border-[#1F6131] text-[9.5px] font-mono font-bold text-[#2ebd54]">
                {sortedTracks.length > pageSize
                  ? `${firstShown}-${lastShown} OF ${totalFound && totalFound > sortedTracks.length ? totalFound : sortedTracks.length}`
                  : `${sortedTracks.length} MATCHES`}
              </span>
            </div>
          )}

          {/* Render Track Cards */}
          {pageTracks.map((track, idx) => (
            <TrackCard
              key={`${track.id || track.track_id || track.artist}-${track.title}-${track.bpm}-${idx}`}
              track={track}
              searchQuery={searchQuery}
              isPlaying={playingTrackId === track.id}
              isLoading={loadingTrackId === track.id}
              auditionPhase={playingTrackId === track.id ? auditionPhase : null}
              auditionProgress={auditionProgress}
              onTapAudition={() => onToggleAudition(track)}
              onCardTap={() => onOpenFullScreen(track)}
              onSelectPhase={(phase) => onSelectPhase?.(phase, track)}
            />
          ))}

          {/* Dig deeper: the matches past rank 16. They score barely lower than the first page, so
              the only thing that was ever hiding them was the size of the list. Back keeps every
              page one tap away, which is why nothing has to be saved before moving on. */}
          {sortedTracks.length > pageSize && (
            <div className="pt-1 pb-2">
              <div className="flex items-stretch gap-2">
                <button
                  onClick={() => setPage(Math.max(0, safePage - 1))}
                  disabled={safePage === 0}
                  className={`flex-1 py-3 rounded-[4px] text-[11px] font-sans font-black uppercase tracking-widest transition-colors ${
                    safePage === 0
                      ? 'bg-[#1a1a2e] text-[#5b5b6e] border border-[#47106B]/50 cursor-default'
                      : 'bg-[#1a1a2e] text-[#c99ee8] border border-[#47106B] active:bg-[#47106B]/40'
                  }`}
                >
                  ◀ Back
                </button>
                <button
                  onClick={digDeeper}
                  disabled={!canDigDeeper || isLoadingMore}
                  className={`flex-[1.4] py-3 rounded-[4px] text-[11px] font-sans font-black uppercase tracking-widest text-white transition-opacity ${
                    canDigDeeper && !isLoadingMore
                      ? 'bg-gradient-to-r from-[#47106B] to-[#7424A9] active:opacity-80'
                      : 'bg-[#1a1a2e] text-[#5b5b6e] border border-[#47106B]/50 cursor-default'
                  }`}
                >
                  {isLoadingMore ? 'Digging…' : canDigDeeper ? 'Dig deeper ▶' : 'That\u2019s the lot'}
                </button>
              </div>
              <p className="text-center text-[9.5px] font-sans text-[#A8A8B8] pt-2 tracking-wide">
                Page {safePage + 1} of {pageCount}
                {typeof totalFound === 'number' && totalFound > lastShown
                  ? ` · ${totalFound - lastShown} more matches below this one`
                  : ''}
              </p>
            </div>
          )}

          {/* Empty filtered results indicator */}
          {sortedTracks.length === 0 && tracks.length > 0 && (
            <div className="text-center py-8 px-4 bg-[#1a1a2e]/60 rounded-[4px] border border-[#47106B]/50 my-2">
              <p className="text-xs text-white font-sans font-bold uppercase">
                No tracks match the "{followerFilter}" fan-count filter
              </p>
              <p className="text-[11px] text-[#A8A8B8] mt-1 font-sans">
                Of these {tracks.length} matches: {tierCounts.underground} Underground (&lt;5k fans),{' '}
                {tierCounts.emerging} Emerging (5k–50k), {tierCounts.established} Established (50k+)
                {tierCounts.unknown > 0 ? `, ${tierCounts.unknown} with an unknown fan count` : ''}.
                Related artists in a search can genuinely skew this way — switch to "Any" to see them all.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** Shows a reassuring second line if a search runs long, so it never reads as stuck. */
const SearchingIndicator: React.FC = () => {
  const [showReassurance, setShowReassurance] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShowReassurance(true), 4000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="flex-1 flex flex-col items-center justify-center py-12">
      <div className="relative w-12 h-12 mb-3">
        <div className="absolute inset-0 rounded-full border-[2px] border-[#47106B] border-t-[#1F6131] animate-spin" />
        <div className="absolute inset-2 rounded-full border-[1.5px] border-[#1F6131] border-b-transparent animate-spin-slow" />
      </div>
      <p className="text-xs font-sans font-bold uppercase tracking-widest text-white">
        Digging For Matches
      </p>
      <p className="text-[10.5px] font-mono text-[#A8A8B8] mt-1">
        Analyzing BPM, Key, Energy &amp; Danceability
      </p>
      {showReassurance && (
        <p className="text-[10.5px] font-sans text-[#A8A8B8]/70 mt-3 px-8 text-center leading-relaxed">
          Still working — a track we haven't seen before takes a bit longer to analyze.
        </p>
      )}
    </div>
  );
};
