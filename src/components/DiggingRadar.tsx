import React, { useMemo, useEffect, useState } from 'react';
import { Disc, AlertCircle, Sparkles, Search } from 'lucide-react';
import { Track, QueryAnalysis, SeedTrackData, TitleCandidate, ArtistOption } from '../types';
import { TrackCard } from './TrackCard';
import { CandidatePicker } from './CandidatePicker';
import { SeedTrackHeader } from './SeedTrackHeader';
import { SurpriseMe } from './SurpriseMe';
import { TodaysPick } from './TodaysPick';
import { ArtistsFoundRow } from './ArtistsFoundRow';
import { LabelsDoor } from './LabelsDoor';
import { FollowerFilterOption, SortOption } from './CompactFilterBar';
import { seedTrackToTrack } from '../lib/trackDisplay';
import { artistSize, SIZE_RANGE } from '../lib/artistSize';
import { useHideScores, useNewHome, useLabelPages, useArtistPages, useComfort } from '../lib/uiFlags';
import { TONE_DOT, pitchGap } from '../lib/mix';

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
  artistOptions: ArtistOption[];
  /** CRATE_NOTFOUND_FALLBACK only: `disambiguation` is a fallback (exact track not found) rather
   *  than a genuine "which did you mean" - changes the banner CandidatePicker shows. */
  notFoundFallback?: boolean;
  onSelectArtist: (artist: ArtistOption) => void;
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
  /** A tap on a card's waveform: jump there, or start that track from there. */
  onSeekTrack?: (track: Track, ratio: number) => void;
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
  artistOptions,
  notFoundFallback = false,
  onSelectArtist,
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
  onSeekTrack,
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
    const want = followerFilter === 'underground' ? 'hidden_gem' : followerFilter === 'emerging' ? 'rising' : 'established';
    return tracks.filter((t) => artistSize(t.artist_follower_count) === want);
  }, [tracks, followerFilter]);

  // Real counts behind the empty-filter message below: this scene may just be genuinely
  // underground (most artists under 5k fans), not a bug in the filter.
  const tierCounts = useMemo(() => {
    let underground = 0, emerging = 0, established = 0, unknown = 0;
    for (const t of tracks) {
      const size = artistSize(t.artist_follower_count);
      if (size === null) unknown++;
      else if (size === 'hidden_gem') underground++;
      else if (size === 'rising') emerging++;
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
    } else if (sortBy === 'tempo' && seedTrack) {
      // Smallest pitch change to the searched track first. Array.sort is stable, so ties keep Crate's own order.
      const gap = (t: Track) => { const g = pitchGap(seedTrack.bpm, t.bpm, t.tempo_relation); return g ? Math.abs(g.pct) : Infinity; };
      resultList = list.sort((a, b) => gap(a) - gap(b));
    } else if (sortBy === 'energy-high' || sortBy === 'energy-low') {
      // Highest or lowest energy first; a track with no energy measured goes last either way. Ties keep Crate's own order.
      const up = sortBy === 'energy-high';
      const e = (t: Track) => (typeof t.energy === 'number' ? t.energy : null);
      resultList = list.sort((a, b) => { const x = e(a), y = e(b); if (x === null && y === null) return 0; if (x === null) return 1; if (y === null) return -1; return up ? y - x : x - y; });
    }
    console.log('[DIGGING RADAR] First 3 tracks AFTER sorting:', resultList.slice(0, 3).map(t => ({
      artist: t.artist,
      title: t.title,
      match_score: t.match_score ?? t.underground_score
    })));
    return resultList;
  }, [tracks, filteredTracks, sortBy, followerFilter, seedTrack]);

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

  const hideScores = useHideScores();
  const newHome = useNewHome();
  // Comfort mode draws the searched track as the same card a match is (see TrackCard's `seed`); off, it is the reference header it always was.
  const comfort = useComfort();
  // The doors only work if their destination is also on - no point pointing at a page that 404s.
  const labelPagesOn = useLabelPages();
  const artistPagesOn = useArtistPages();
  const [homeSearch, setHomeSearch] = useState('');
  const submitHomeSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = homeSearch.trim();
    if (q) onSelectVibePreset(q);
  };
  const isSeedPlaying = playingTrackId === 'seed-track-reference';
  const isSeedLoading = loadingTrackId === 'seed-track-reference';

  return (
    <div className="flex-1 flex flex-col h-full bg-[#041208] overflow-y-auto overscroll-contain px-3.5 py-2.5 select-none">
      {/* Search error notification */}
      {searchError && !disambiguation && (
        <div className="p-3 bg-[#2A0F14] border-[1.5px] border-[#7A2E38] text-white/90 rounded-[4px] text-xs comfort:text-[13px] flex items-center gap-2 mb-3 font-sans">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#C96470]" />
          <p className="leading-snug">{searchError}</p>
        </div>
      )}

      {/* Several songs share the searched title, or an artist was searched: pick the track instead of guessing */}
      {disambiguation && (disambiguation.length > 0 || artistOptions.length > 0) && (
        <CandidatePicker candidates={disambiguation} artistOptions={artistOptions} notFoundFallback={notFoundFallback} onSelectArtist={onSelectArtist} onSelect={onSelectCandidate} />
      )}

      {/* CRATE_NEW_HOME, the home wireframe: the search, Mahta's pick, Artists in Rotation, Label Hunting - all in ONE column, every block exactly as
          wide as the column so their edges line up (and with the track cards on the results screen, which use the same side padding). */}
      {newHome && tracks.length === 0 && !isSearching && !disambiguation && (
        <div className="flex-1 flex flex-col py-2.5">
          {/* In the tablet frame (md and up) the blocks fill the frame, as they fill the phone, so their edges line up with the track cards below. */}
          <div className="w-full max-w-sm md:max-w-none mx-auto flex flex-col gap-6 pb-24">
            {/* Mahta's pick: a banner that is only there while she has one set, so it sits above the search */}
            <TodaysPick
              playingTrackId={playingTrackId}
              loadingTrackId={loadingTrackId}
              auditionProgress={auditionProgress}
              onToggleAudition={onToggleAudition}
              onOpenFullScreen={onOpenFullScreen}
            />

            {/* The search, with Surprise Me under it (full width, as before). What Surprise Me reveals opens under its button. */}
            <div data-home="search" className="w-full flex flex-col gap-2">
              <form onSubmit={submitHomeSearch} className="w-full flex items-center gap-2.5 bg-[#1a1a2e]/70 border-[1.5px] border-[#7424A9] rounded-[4px] px-4 py-3.5 comfort:py-1.5">
                <Search className="w-5 h-5 text-[#2ebd54] shrink-0" />
                <input
                  type="text"
                  value={homeSearch}
                  onChange={(e) => setHomeSearch(e.target.value)}
                  placeholder="Artist and track title…"
                  // 16px so a phone does not zoom the page when this is tapped (anything smaller makes iOS zoom in)
                  className="flex-1 min-w-0 comfort:min-h-[40px] bg-transparent outline-none text-[16px] font-sans text-white placeholder:text-[#6f7f75]"
                />
              </form>
              <div data-home="surprise" className="w-full">
                <SurpriseMe
                  playingTrackId={playingTrackId}
                  loadingTrackId={loadingTrackId}
                  auditionPhase={auditionPhase}
                  auditionProgress={auditionProgress}
                  onToggleAudition={onToggleAudition}
                  onOpenFullScreen={onOpenFullScreen}
                  onSeekTrack={onSeekTrack}
                />
              </div>
            </div>

            {artistPagesOn && <ArtistsFoundRow />}
            {labelPagesOn && <LabelsDoor />}
          </div>
        </div>
      )}

      {/* Startup Flow: 5 Pre-Curated Genre Entry Points - also shown below a "not found" message so the page never goes empty.
          CRATE_NEW_HOME deliberately does not use this: genre-named starting points contradict a scene/vibe-based engine
          (Mahta, 2026-11-13) - the new home leans on Surprise Me and the Labels/Artists doors instead. */}
      {!newHome && tracks.length === 0 && !isSearching && !disambiguation && (
        <div className="flex-1 flex flex-col justify-center py-6 px-1 my-auto">
          {/* Header */}
          <div className="text-center mb-5">
            <div className="w-12 h-12 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center text-[#1F6131] mx-auto mb-2.5 shadow-md">
              <Disc className="w-6 h-6 stroke-[2.5]" />
            </div>
            <p className="text-[11.5px] comfort:text-[12px] text-[#A8A8B8] leading-relaxed max-w-xs mx-auto font-sans mt-0.5">
              Search an artist and song to find its most related vibe — underground gems, hidden picks, and tracks that'll mix right in.
            </p>
          </div>

          {/* Curated Starting Options Grid */}
          <div className="flex flex-col gap-2 w-full max-w-sm mx-auto">
            <div className="flex items-center justify-between px-1 mb-0.5">
              <span className="text-[10px] comfort:text-[11.5px] font-sans font-black uppercase tracking-wider text-[#A8A8B8]">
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
                  <span className="text-xs comfort:text-[13px] font-sans font-black uppercase text-white group-hover:text-[#2ebd54] transition-colors truncate">
                    {option.title}
                  </span>
                  <span className="text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8] truncate mt-0.5">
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
          {seedTrack && comfort && (() => {
            const seedAsTrack = seedTrackToTrack(seedTrack);
            return (
              <TrackCard
                track={seedAsTrack}
                seed={seedTrack}
                searchQuery={searchQuery}
                isPlaying={isSeedPlaying}
                isLoading={isSeedLoading}
                auditionPhase={isSeedPlaying ? auditionPhase : null}
                auditionProgress={isSeedPlaying ? auditionProgress : 0}
                onTapAudition={() => onToggleSeedAudition?.(seedTrack)}
                onCardTap={() => onOpenFullScreen(seedAsTrack)}
                onSeek={onSeekTrack ? (ratio) => onSeekTrack(seedAsTrack, ratio) : undefined}
              />
            );
          })()}
          {seedTrack && !comfort && (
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
              <span className="text-[10.5px] comfort:text-[11.5px] font-sans font-black uppercase tracking-widest text-white">
                Matched Tracks
              </span>
              <span className="px-2 py-0.5 rounded-[2px] bg-[#1F6131]/20 border border-[#1F6131] text-[9.5px] comfort:text-[10.5px] font-mono font-bold text-[#2ebd54]">
                {sortedTracks.length > pageSize
                  ? `${firstShown}-${lastShown} OF ${totalFound && totalFound > sortedTracks.length ? totalFound : sortedTracks.length}`
                  : `${sortedTracks.length} MATCHES`}
              </span>
            </div>
          )}

          {/* What the small marks on the cards mean. Shown only where the cards carry them: scores hidden, and a searched track to compare with. */}
          {tracks.length > 0 && seedTrack && hideScores && (
            <p className="px-1 -mt-1 mb-0.5 text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8] leading-snug flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <span>Dot on the key:</span>
              <span className="inline-flex items-center gap-1"><i className={`inline-block w-1.5 h-1.5 rounded-full ${TONE_DOT.ok}`} />risky with yours</span>
              <span className="inline-flex items-center gap-1"><i className={`inline-block w-1.5 h-1.5 rounded-full ${TONE_DOT.bad}`} />clash</span>
              <span className="basis-full">No dot = it mixes with yours. +1.6% = faster than yours, pitch down to match.</span>
            </p>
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
              onSeek={onSeekTrack ? (ratio) => onSeekTrack(track, ratio) : undefined}
              against={seedTrack ? { bpm: seedTrack.bpm, key: seedTrack.key } : null}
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
                  className={`flex-1 py-3 comfort:min-h-[44px] rounded-[4px] text-[11px] comfort:text-[12px] font-sans font-black uppercase tracking-widest transition-colors ${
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
                  className={`flex-[1.4] py-3 comfort:min-h-[44px] rounded-[4px] text-[11px] comfort:text-[12px] font-sans font-black uppercase tracking-widest text-white transition-opacity ${
                    canDigDeeper && !isLoadingMore
                      ? 'bg-gradient-to-r from-[#47106B] to-[#7424A9] active:opacity-80'
                      : 'bg-[#1a1a2e] text-[#5b5b6e] border border-[#47106B]/50 cursor-default'
                  }`}
                >
                  {isLoadingMore ? 'Digging…' : canDigDeeper ? 'Dig deeper ▶' : 'That\u2019s the lot'}
                </button>
              </div>
              <p className="text-center text-[9.5px] comfort:text-[10.5px] font-sans text-[#A8A8B8] pt-2 tracking-wide">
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
              <p className="text-xs comfort:text-[13px] text-white font-sans font-bold uppercase">
                No {followerFilter === 'underground' ? 'hidden gems' : followerFilter === 'emerging' ? 'rising artists' : 'established artists'} in these matches
              </p>
              <p className="text-[11px] comfort:text-[12px] text-[#A8A8B8] mt-1 font-sans">
                Of these {tracks.length} matches: {tierCounts.underground} by hidden gems ({SIZE_RANGE.hidden_gem}),{' '}
                {tierCounts.emerging} by rising artists ({SIZE_RANGE.rising}), {tierCounts.established} by established ones ({SIZE_RANGE.established})
                {tierCounts.unknown > 0 ? `, ${tierCounts.unknown} where the artist's size is not known` : ''}.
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
      <p className="text-xs comfort:text-[13px] font-sans font-bold uppercase tracking-widest text-white">
        Digging For Matches
      </p>
      <p className="text-[10.5px] comfort:text-[11.5px] font-mono text-[#A8A8B8] mt-1">
        Analyzing BPM, Key, Energy &amp; Danceability
      </p>
      {showReassurance && (
        <p className="text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8]/70 mt-3 px-8 text-center leading-relaxed">
          Still working — a track we haven't seen before takes a bit longer to analyze.
        </p>
      )}
    </div>
  );
};
