import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Play } from 'lucide-react';
import type { Track } from '../types';

/**
 * CRATE_NEW_HOME only. Mahta's own pick, shown as a slim bar - not a seed, not a card, just an
 * offer. Reads /api/daily-pick, which already returns null once it's past 24h, so this renders
 * nothing and needs no expiry logic of its own.
 */
export const TodaysPick: React.FC<{ onOpen: (track: Track) => void }> = ({ onOpen }) => {
  const [pick, setPick] = useState<{ track: Track; note: string | null } | null>(null);

  useEffect(() => {
    axios.get('/api/daily-pick').then((res) => {
      if (res.data?.pick?.track) setPick({ track: res.data.pick.track, note: res.data.pick.note ?? null });
    }).catch(() => {});
  }, []);

  if (!pick) return null;
  const { track, note } = pick;

  return (
    <button
      type="button"
      onClick={() => onOpen(track)}
      className="w-full flex items-center gap-2.5 px-3.5 py-2 mb-3 rounded-[6px] border-[1.5px] border-[#47106B]/60 bg-[#2a0f45]/40 hover:bg-[#2a0f45]/60 transition-colors cursor-pointer text-left"
    >
      <div className="w-7 h-7 rounded-full bg-[#1F6131] flex items-center justify-center shrink-0">
        <Play className="w-3 h-3 text-[#2ebd54]" fill="currentColor" />
      </div>
      <div className="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
        <span className="text-[12.5px] font-sans font-bold text-white whitespace-nowrap">{track.title}</span>
        <span className="text-[11px] font-sans text-[#A8A8B8] whitespace-nowrap">— {track.artist}</span>
      </div>
      <span className="text-[8.5px] font-sans font-black uppercase tracking-wider text-[#c99ee8] shrink-0">Mahta's pick</span>
      {note && <span className="hidden sm:inline text-[10px] text-[#6f7f75] shrink-0 truncate max-w-[100px]">{note}</span>}
    </button>
  );
};
