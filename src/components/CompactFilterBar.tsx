import React from 'react';
import { ChevronDown } from 'lucide-react';

export type FollowerFilterOption = 'any' | 'underground' | 'emerging';
export type SortOption = 'match' | 'bpm-asc' | 'bpm-desc';

interface CompactFilterBarProps {
  followerFilter: FollowerFilterOption;
  setFollowerFilter: (v: FollowerFilterOption) => void;
  sortBy: SortOption;
  setSortBy: (s: SortOption) => void;
  looseMatches: boolean;
  onToggleLooseMatches: (v: boolean) => void;
}

export const CompactFilterBar: React.FC<CompactFilterBarProps> = ({
  followerFilter,
  setFollowerFilter,
  sortBy,
  setSortBy,
  looseMatches,
  onToggleLooseMatches
}) => {
  return (
    <div className="w-full bg-[#041208] px-3 py-1.5 border-b-[1.5px] border-[#47106B]/30 shrink-0 select-none">
      <div className="grid grid-cols-2 gap-2 w-full">
        {/* Simplified Followers Filter: Any, Underground (<5k), Emerging (5k-50k) */}
        <div className="relative w-full">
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

        {/* Sort Filter: Match Score, BPM (low to high), BPM (high to low) */}
        <div className="relative w-full">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="w-full h-8 pl-2 pr-5 text-[11px] font-sans font-bold bg-[#1a1a2e] text-white border-[1.5px] border-[#47106B] rounded-[4px] appearance-none focus:outline-none focus:border-[#1F6131] transition-colors cursor-pointer truncate"
            aria-label="Sort tracks"
          >
            <option value="match">Sort: Match Score</option>
            <option value="bpm-asc">BPM (Low to High)</option>
            <option value="bpm-desc">BPM (High to Low)</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-[#A8A8B8] absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* Loosens the match-score floor server-side (8.6+ normally, 7.5+ when on) to surface weaker matches */}
      <label className="flex items-center justify-between gap-2 mt-1.5 px-0.5 cursor-pointer select-none">
        <span className="flex flex-col">
          <span className="text-[10px] font-sans font-bold text-white uppercase tracking-wide">
            Show Looser Matches
          </span>
          <span className="text-[9px] font-sans text-[#A8A8B8]">
            Match score 7.5+ instead of 8.6+
          </span>
        </span>
        <input
          type="checkbox"
          checked={looseMatches}
          onChange={(e) => onToggleLooseMatches(e.target.checked)}
          className="sr-only peer"
          aria-label="Show looser matches"
        />
        <div className="relative w-9 h-5 shrink-0 bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-full transition-colors peer-checked:bg-[#1F6131]/40 peer-checked:border-[#1F6131] after:content-[''] after:absolute after:top-[1px] after:left-[1px] after:h-3.5 after:w-3.5 after:rounded-full after:bg-[#A8A8B8] after:transition-all peer-checked:after:translate-x-4 peer-checked:after:bg-[#2ebd54]" />
      </label>
    </div>
  );
};
