import React, { useState } from 'react';
import { Search, X, Loader2, Clock } from 'lucide-react';
import { CrateLogo } from './CrateLogo';
import { useSearchHistory, removeSearch } from '../lib/searchHistory';

interface TopSearchBarProps {
  vibe: string;
  setVibe: (v: string) => void;
  isSearching: boolean;
  onSearch: (e?: React.FormEvent) => void;
  onSelectHistory: (query: string) => void;
  /** Resets any in-progress/finished search results too, not just the typed text - so clearing
   *  the search bar actually returns to the curated starting screen instead of leaving stale
   *  results showing behind an empty input. */
  onClear?: () => void;
}

export const TopSearchBar: React.FC<TopSearchBarProps> = ({
  vibe,
  setVibe,
  isSearching,
  onSearch,
  onSelectHistory,
  onClear
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const history = useSearchHistory();
  const showHistory = isFocused && vibe.trim().length === 0 && history.length > 0;

  return (
    <header
      className="w-full bg-[#041208] px-3.5 pt-3 pb-2 shrink-0 z-30 select-none"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 14px) + 8px)'
      }}
    >
      {/* Compact Single-Row Header: Fixed aligned logo + App name + Search input */}
      <div className="flex items-center gap-2.5 w-full">
        {/* Fixed aligned logo with name */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="w-8 h-8 flex items-center justify-center shrink-0">
            <CrateLogo size={30} />
          </div>
          <h1 className="text-[19px] font-black tracking-tighter text-white uppercase font-sans shrink-0 leading-none">
            Crate
          </h1>
        </div>

        {/* Search input field: sharp corners (4px), 1.5px border in purple, dark/transparent background */}
        <form onSubmit={onSearch} className="relative flex-1 flex items-center min-w-0">
          <div className="absolute left-3 pointer-events-none text-[#A8A8B8]">
            <Search className="w-4 h-4" />
          </div>

          <input
            type="text"
            value={vibe}
            onChange={(e) => setVibe(e.target.value)}
            onFocus={() => setIsFocused(true)}
            // Delayed so a tap on a dropdown item below still registers before the list disappears
            onBlur={() => setTimeout(() => setIsFocused(false), 150)}
            placeholder="Artist and track title..."
            // 16px+ so iOS/Android don't auto-zoom the page on focus (anything smaller triggers it,
            // and once zoomed in, pinch-to-zoom-out doesn't reliably work until a full page reload)
            className="w-full h-10 min-h-[40px] comfort:h-12 comfort:min-h-[44px] comfort:pr-12 bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] pl-9 pr-9 text-[16px] text-white placeholder-[#A8A8B8]/60 focus:outline-none focus:border-[#1F6131] transition-colors font-sans tracking-tight"
          />

          {/* Clear / Spinner icon */}
          {isSearching ? (
            <div className="absolute right-3 text-[#1F6131]">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : vibe.length > 0 ? (
            <button
              type="button"
              onClick={() => (onClear ? onClear() : setVibe(''))}
              className="absolute right-3 comfort:right-1.5 w-6 h-6 comfort:w-10 comfort:h-10 flex items-center justify-center text-[#A8A8B8] hover:text-white cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}

          {/* Recent searches: shown when the (empty) search bar is focused */}
          {showHistory && (
            <div className="absolute top-[calc(100%+4px)] left-0 right-0 bg-[#0e0e1a] border-[1.5px] border-[#47106B] rounded-[4px] shadow-xl z-40 overflow-hidden">
              <div className="px-3 py-1.5 text-[9px] comfort:text-[10.5px] font-sans font-bold uppercase tracking-widest text-[#A8A8B8] border-b border-[#47106B]/40">
                Recent Searches
              </div>
              {history.map((query) => (
                <div
                  key={query}
                  onClick={() => onSelectHistory(query)}
                  className="flex items-center gap-2 px-3 py-2 comfort:min-h-[44px] hover:bg-[#1a1a2e] cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-[#A8A8B8] shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-[12px] comfort:text-[13px] text-white font-sans">{query}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeSearch(query);
                    }}
                    className="shrink-0 w-5 h-5 comfort:w-10 comfort:h-10 flex items-center justify-center text-[#A8A8B8]/60 hover:text-white cursor-pointer"
                    aria-label={`Remove "${query}" from recent searches`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>
      </div>
    </header>
  );
};
