import React from 'react';
import { ChevronDown, ArrowUpDown } from 'lucide-react';

export type FollowerFilterOption = 'any' | 'underground' | 'emerging';
export type SortOption = 'match' | 'bpm-asc' | 'bpm-desc';
export type MatchPriorityOption = 'balanced' | 'bpm' | 'energy' | 'vibe' | 'danceability';

interface CompactFilterBarProps {
  followerFilter: FollowerFilterOption;
  setFollowerFilter: (v: FollowerFilterOption) => void;
  sortBy: SortOption;
  setSortBy: (s: SortOption) => void;
  matchPriority: MatchPriorityOption;
  setMatchPriority: (p: MatchPriorityOption) => void;
}

export const CompactFilterBar: React.FC<CompactFilterBarProps> = ({
  followerFilter,
  setFollowerFilter,
  sortBy,
  setSortBy,
  matchPriority,
  setMatchPriority
}) => {
  return (
    <div className="w-full bg-[#041208] px-3 py-1.5 border-b-[1.5px] border-[#47106B]/30 shrink-0 select-none">
      <div className="flex items-center gap-2 w-full">
        {/* Simplified Followers Filter: Any, Underground (<5k), Emerging (5k-50k) */}
        <div className="relative flex-1 min-w-0">
          <select
            value={followerFilter}
            onChange={(e) => setFollowerFilter(e.target.value as FollowerFilterOption)}
            className="w-full h-8 pl-2 pr-5 text-[11px] font-sans font-bold bg-[#1a1a2e] text-white border-[1.5px] border-[#47106B] rounded-[4px] appearance-none focus:outline-none focus:border-[#1F6131] transition-colors cursor-pointer truncate"
            aria-label="Filter by artist followers"
          >
            <option value="any">Followers: Any</option>
            <option value="underground">Underground (&lt; 5k)</option>
            <option value="emerging">Emerging (5k–50k)</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#A8A8B8] absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Sort: a compact icon button rather than a full labeled dropdown - same native select underneath */}
        <div className="relative w-8 h-8 shrink-0">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            aria-label="Sort tracks"
          >
            <option value="match">Sort: Match Score</option>
            <option value="bpm-asc">BPM (Low to High)</option>
            <option value="bpm-desc">BPM (High to Low)</option>
          </select>
          <div className="w-8 h-8 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center pointer-events-none">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#A8A8B8]" />
          </div>
        </div>
      </div>

      {/* What to prioritize when scoring matches: same measured data, different weighting */}
      <div className="relative w-full mt-2">
        <select
          value={matchPriority}
          onChange={(e) => setMatchPriority(e.target.value as MatchPriorityOption)}
          className="w-full h-8 pl-2 pr-5 text-[11px] font-sans font-bold bg-[#1a1a2e] text-white border-[1.5px] border-[#47106B] rounded-[4px] appearance-none focus:outline-none focus:border-[#1F6131] transition-colors cursor-pointer truncate"
          aria-label="Match priority"
        >
          <option value="balanced">Match: Balanced</option>
          <option value="bpm">Match: BPM Focus</option>
          <option value="energy">Match: Energy Focus</option>
          <option value="vibe">Match: Vibe Focus</option>
          <option value="danceability">Match: Danceability Focus</option>
        </select>
        <ChevronDown className="w-3.5 h-3.5 text-[#A8A8B8] absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>
    </div>
  );
};
