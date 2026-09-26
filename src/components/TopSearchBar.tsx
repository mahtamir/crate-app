import React from 'react';
import { Search, X, Loader2 } from 'lucide-react';
import { CrateLogo } from './CrateLogo';

interface TopSearchBarProps {
  vibe: string;
  setVibe: (v: string) => void;
  isSearching: boolean;
  onSearch: (e?: React.FormEvent) => void;
}

export const TopSearchBar: React.FC<TopSearchBarProps> = ({
  vibe,
  setVibe,
  isSearching,
  onSearch
}) => {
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
            placeholder="Artist, vibe, BPM, label..."
            className="w-full h-10 min-h-[40px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] pl-9 pr-9 text-[12.5px] text-white placeholder-[#A8A8B8]/60 focus:outline-none focus:border-[#1F6131] transition-colors font-sans tracking-tight"
          />

          {/* Clear / Spinner icon */}
          {isSearching ? (
            <div className="absolute right-3 text-[#1F6131]">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : vibe.length > 0 ? (
            <button
              type="button"
              onClick={() => setVibe('')}
              className="absolute right-3 w-6 h-6 flex items-center justify-center text-[#A8A8B8] hover:text-white cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </form>
      </div>
    </header>
  );
};
