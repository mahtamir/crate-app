import React, { useState } from 'react';
import { ChevronDown, ArrowUpDown } from 'lucide-react';
import { cn } from '../lib/utils';

// The values are what the server reads; only the words changed.
export type FollowerFilterOption = 'any' | 'underground' | 'emerging' | 'established';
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

/** Artist size: how many fans the artist has on Deezer. The bands are the same ones the size titles on the label and artist pages use. */
const SIZES: { value: FollowerFilterOption; short: string; title: string; range: string }[] = [
  { value: 'any', short: 'Any', title: 'Any size', range: 'No filter' },
  { value: 'underground', short: 'Hidden gems', title: 'Hidden gem', range: 'under 5K fans' },
  { value: 'emerging', short: 'Rising', title: 'Rising', range: '5K to 50K fans' },
  { value: 'established', short: 'Established', title: 'Established', range: 'over 50K fans' },
];

/** What each focus weighs more. It says what goes into the ranking, not what comes out. */
const MATCHES: { value: MatchPriorityOption; short: string; title: string; how: string }[] = [
  { value: 'balanced', short: 'Best overall', title: 'Best overall', how: 'Tempo, key and mood weighed together' },
  { value: 'bpm', short: 'Tempo first', title: 'Tempo first', how: 'Weighs tempo most. For beatmatching' },
  { value: 'energy', short: 'Same energy', title: 'Same energy', how: 'Weighs energy most' },
  { value: 'vibe', short: 'Same mood', title: 'Same mood', how: 'Weighs mood most: dark or bright, vocal or instrumental' },
  { value: 'danceability', short: 'Groove', title: 'Groove', how: 'Weighs how danceable it is most' },
];

type Open = 'size' | 'match' | null;

export const CompactFilterBar: React.FC<CompactFilterBarProps> = ({
  followerFilter,
  setFollowerFilter,
  sortBy,
  setSortBy,
  matchPriority,
  setMatchPriority
}) => {
  // Which tab's badges are showing. Closed by default: the tab itself says what is picked.
  const [open, setOpen] = useState<Open>(null);
  const size = SIZES.find((s) => s.value === followerFilter) ?? SIZES[0];
  const match = MATCHES.find((m) => m.value === matchPriority) ?? MATCHES[0];

  const tab = (id: Exclude<Open, null>, label: string, value: string, active: boolean) => (
    <button
      type="button"
      onClick={() => setOpen(open === id ? null : id)}
      aria-expanded={open === id}
      aria-controls={`filter-badges-${id}`}
      className={cn(
        'flex-1 min-w-0 h-8 px-2.5 rounded-[4px] border-[1.5px] flex items-center justify-between gap-1.5 text-left transition-colors cursor-pointer',
        open === id ? 'border-[#7424A9] bg-[#7424A9]/20' : active ? 'border-[#1F6131] bg-[#1F6131]/15' : 'border-[#47106B] bg-[#1a1a2e]'
      )}
    >
      <span className="min-w-0 truncate text-[11px] font-sans">
        <span className="font-bold text-[#A8A8B8] uppercase tracking-wider text-[9.5px]">{label}</span>
        <span className="ml-1.5 font-bold text-white">{value}</span>
      </span>
      <ChevronDown className={cn('w-3.5 h-3.5 shrink-0 text-[#A8A8B8] transition-transform', open === id && 'rotate-180')} />
    </button>
  );

  const badge = (selected: boolean, onPick: () => void, title: string, sub: string) => (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={selected}
      className={cn(
        'min-h-[44px] px-2.5 py-1.5 rounded-[4px] border-[1.5px] text-left transition-colors cursor-pointer',
        selected ? 'border-[#2ebd54] bg-[#1F6131]/30' : 'border-[#47106B]/70 bg-[#041208] hover:border-[#7424A9]'
      )}
    >
      <div className={cn('text-[12px] font-sans font-bold leading-tight', selected ? 'text-white' : 'text-[#e6e6ef]')}>{title}</div>
      <div className="text-[10px] font-sans text-[#A8A8B8] leading-tight mt-0.5">{sub}</div>
    </button>
  );

  return (
    <div className="w-full bg-[#041208] px-3 py-1.5 border-b-[1.5px] border-[#47106B]/30 shrink-0 select-none">
      <div className="flex items-center gap-2 w-full">
        {tab('size', 'Size', size.short, followerFilter !== 'any')}
        {tab('match', 'Match', match.short, matchPriority !== 'balanced')}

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

      {/* The badges for the open tab. Picking one applies it and closes the row. */}
      {open === 'size' && (
        <div id="filter-badges-size" className="mt-2" role="group" aria-label="Artist size: how many fans the artist has">
          <div className="grid grid-cols-2 gap-1.5">
            {SIZES.map((s) => badge(followerFilter === s.value, () => { setFollowerFilter(s.value); setOpen(null); }, s.title, s.range))}
          </div>
        </div>
      )}
      {open === 'match' && (
        <div id="filter-badges-match" className="mt-2" role="group" aria-label="Match focus: what counts most when ranking matches">
          <div className="grid grid-cols-2 gap-1.5">
            {MATCHES.map((m) => badge(matchPriority === m.value, () => { setMatchPriority(m.value); setOpen(null); }, m.title, m.how))}
          </div>
        </div>
      )}
    </div>
  );
};
