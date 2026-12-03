import React, { useState } from 'react';
import { ChevronDown, ArrowUpDown } from 'lucide-react';
import { cn } from '../lib/utils';
import { SIZE_SHORT } from '../lib/artistSize';

// The values are what the server reads (followers, priority); only the words changed. The order options are applied in the browser to
// the matches already loaded, so changing them never starts a new search.
export type FollowerFilterOption = 'any' | 'underground' | 'emerging' | 'established';
export type SortOption = 'match' | 'tempo' | 'energy-high' | 'energy-low';
export type MatchPriorityOption = 'balanced' | 'bpm' | 'energy' | 'vibe' | 'danceability';

interface CompactFilterBarProps {
  followerFilter: FollowerFilterOption;
  setFollowerFilter: (v: FollowerFilterOption) => void;
  sortBy: SortOption;
  setSortBy: (s: SortOption) => void;
  matchPriority: MatchPriorityOption;
  setMatchPriority: (p: MatchPriorityOption) => void;
}

/** Popularity: how many fans the artist has on Deezer. The bands come from src/lib/artistSize.ts (the server has the same numbers). */
const SIZES: { value: FollowerFilterOption; short: string; chip: string; range: string | null }[] = [
  { value: 'any', short: 'Any', chip: 'Any', range: null },
  { value: 'underground', short: 'Hidden gems', chip: 'Hidden gems', range: SIZE_SHORT.hidden_gem },
  { value: 'emerging', short: 'Rising', chip: 'Rising', range: SIZE_SHORT.rising },
  { value: 'established', short: 'Established', chip: 'Established', range: SIZE_SHORT.established },
];

/** What each focus weighs more. It says what goes into the ranking, not what comes out. */
const MATCHES: { value: MatchPriorityOption; chip: string; how: string }[] = [
  { value: 'balanced', chip: 'Best overall', how: 'Tempo, key and mood weighed together' },
  { value: 'bpm', chip: 'Tempo first', how: 'Weighs tempo most. For beatmatching' },
  { value: 'energy', chip: 'Same energy', how: 'Weighs energy most' },
  { value: 'vibe', chip: 'Same mood', how: 'Weighs mood most: dark or bright, vocal or instrumental' },
  { value: 'danceability', chip: 'Groove', how: 'Weighs how danceable it is most' },
];

/**
 * How the loaded matches are lined up. The first is the order Crate ranked them in. A filter (Popularity) decides WHICH songs are shown and
 * Match decides how they are ranked; this only re-lines the ones already loaded, which is why it can answer "take it up or bring it down".
 * "Best key" was tried and dropped: on page one about nine in ten keys already mix with yours, so it moved almost nothing.
 */
const ORDERS: { value: SortOption; chip: string; how: string }[] = [
  { value: 'match', chip: 'Best match', how: 'The order Crate ranked them in' },
  { value: 'tempo', chip: 'Closest tempo', how: 'Smallest pitch change to your track first' },
  { value: 'energy-high', chip: 'Most energy', how: 'Highest energy first. For building up' },
  { value: 'energy-low', chip: 'Least energy', how: 'Lowest energy first. For bringing it down' },
];

type Open = 'size' | 'match' | 'order' | null;

export const CompactFilterBar: React.FC<CompactFilterBarProps> = ({
  followerFilter,
  setFollowerFilter,
  sortBy,
  setSortBy,
  matchPriority,
  setMatchPriority
}) => {
  // Which control's chips are showing. Closed by default: the tab itself says what is picked.
  const [open, setOpen] = useState<Open>(null);
  const size = SIZES.find((s) => s.value === followerFilter) ?? SIZES[0];
  const match = MATCHES.find((m) => m.value === matchPriority) ?? MATCHES[0];
  const order = ORDERS.find((o) => o.value === sortBy) ?? ORDERS[0];

  const tab = (id: 'size' | 'match', label: string, value: string, active: boolean) => (
    <button
      type="button"
      onClick={() => setOpen(open === id ? null : id)}
      aria-expanded={open === id}
      aria-controls={`filter-chips-${id}`}
      className={cn(
        'flex-1 min-w-0 h-8 comfort:h-10 px-2.5 rounded-[4px] border-[1.5px] flex items-center justify-between gap-1.5 text-left transition-colors cursor-pointer',
        open === id ? 'border-[#7424A9] bg-[#7424A9]/20' : active ? 'border-[#1F6131] bg-[#1F6131]/15' : 'border-[#47106B] bg-[#1a1a2e]'
      )}
    >
      <span className="min-w-0 truncate text-[11px] comfort:text-[12px] comfort:flex comfort:flex-col comfort:leading-tight font-sans">
        <span className="font-bold text-[#A8A8B8] uppercase tracking-wider text-[9.5px] comfort:text-[10.5px]">{label}</span>
        <span className="ml-1.5 comfort:ml-0 comfort:truncate font-bold text-white">{value}</span>
      </span>
      <ChevronDown className={cn('w-3.5 h-3.5 shrink-0 text-[#A8A8B8] transition-transform', open === id && 'rotate-180')} />
    </button>
  );

  // A small pill. Picking one applies it and closes the row.
  const chip = (selected: boolean, onPick: () => void, text: string, range?: string | null) => (
    <button
      key={text}
      type="button"
      onClick={onPick}
      aria-pressed={selected}
      className={cn(
        'h-7 comfort:h-10 px-2 comfort:px-3.5 rounded-full border-[1.5px] text-[10.5px] comfort:text-[11.5px] font-sans font-bold whitespace-nowrap transition-colors cursor-pointer',
        selected ? 'border-[#2ebd54] bg-[#1F6131]/35 text-white' : 'border-[#47106B]/80 bg-[#041208] text-[#d8d8e4] hover:border-[#7424A9]'
      )}
    >
      {text}{range && <span className={cn('ml-1 font-semibold', selected ? 'text-white/70' : 'text-[#A8A8B8]')}>{range}</span>}
    </button>
  );

  return (
    <div className="w-full bg-[#041208] px-3 py-1.5 border-b-[1.5px] border-[#47106B]/30 shrink-0 select-none">
      <div className="flex items-center gap-2 w-full">
        {tab('size', 'Popularity', size.short, followerFilter !== 'any')}
        {tab('match', 'Match', match.chip, matchPriority !== 'balanced')}

        {/* Order: the icon opens its chips like the two tabs do, and turns green when something other than Best match is picked. */}
        <button
          type="button"
          onClick={() => setOpen(open === 'order' ? null : 'order')}
          aria-expanded={open === 'order'}
          aria-controls="filter-chips-order"
          aria-label={`Order: ${order.chip}`}
          title={`Order: ${order.chip}`}
          className={cn(
            'w-8 h-8 comfort:w-10 comfort:h-10 shrink-0 rounded-[4px] border-[1.5px] flex items-center justify-center transition-colors cursor-pointer',
            open === 'order' ? 'border-[#7424A9] bg-[#7424A9]/20' : sortBy !== 'match' ? 'border-[#1F6131] bg-[#1F6131]/15' : 'border-[#47106B] bg-[#1a1a2e]'
          )}
        >
          <ArrowUpDown className="w-3.5 h-3.5 text-[#A8A8B8]" />
        </button>
      </div>

      {open === 'size' && (
        <div id="filter-chips-size" className="mt-2" role="group" aria-label="Popularity: how many fans the artist has">
          <div className="flex flex-wrap gap-1 comfort:gap-2">
            {SIZES.map((s) => chip(followerFilter === s.value, () => { setFollowerFilter(s.value); setOpen(null); }, s.chip, s.range))}
          </div>
          <p className="mt-1.5 text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8]">How many fans the artist has on Deezer</p>
        </div>
      )}
      {open === 'match' && (
        <div id="filter-chips-match" className="mt-2" role="group" aria-label="Match focus: what counts most when ranking matches">
          <div className="flex flex-wrap gap-1.5">
            {MATCHES.map((m) => chip(matchPriority === m.value, () => { setMatchPriority(m.value); setOpen(null); }, m.chip))}
          </div>
          <p className="mt-1.5 text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8]">{match.how}</p>
        </div>
      )}
      {open === 'order' && (
        <div id="filter-chips-order" className="mt-2" role="group" aria-label="Order the matches">
          <div className="flex flex-wrap gap-1.5">
            {ORDERS.map((o) => chip(sortBy === o.value, () => { setSortBy(o.value); setOpen(null); }, o.chip))}
          </div>
          <p className="mt-1.5 text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8]">{order.how}</p>
        </div>
      )}
    </div>
  );
};
