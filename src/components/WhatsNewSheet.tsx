import React from 'react';
import { X, Gauge, BarChart3, KeyRound, Compass, Tag, Disc3, SlidersHorizontal, Waves, ThumbsUp, Play, Sparkles } from 'lucide-react';
import { CHANGELOG } from '../content/changelog';

interface WhatsNewSheetProps {
  onClose: () => void;
}

const TAG_COLOR: Record<string, string> = {
  Fixed: '#C96470',
  Added: '#2ebd54',
  Improved: '#A8A8B8',
};

// Entries name their icon; anything older (or unrecognised) falls back rather than rendering nothing.
const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Gauge, BarChart3, KeyRound, Compass, Tag, Disc3, SlidersHorizontal, Waves, ThumbsUp, Play,
};

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const WhatsNewSheet: React.FC<WhatsNewSheetProps> = ({ onClose }) => {
  const groups: { date: string; entries: typeof CHANGELOG }[] = [];
  for (const entry of CHANGELOG) {
    const group = groups.find((g) => g.date === entry.date);
    if (group) group.entries.push(entry);
    else groups.push({ date: entry.date, entries: [entry] });
  }

  return (
    <div className="fixed inset-0 z-[55] flex justify-center bg-black/70" onClick={onClose}>
      <div
        className="w-full max-w-[390px] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] mt-auto"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: '80dvh', marginTop: 'auto', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b-[1.5px] border-[#47106B]/40 shrink-0">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#A8A8B8]">Updates</span>
          <span className="text-[13px] font-black uppercase">What's New</span>
          <button type="button" onClick={onClose} className="w-7 h-7 flex items-center justify-center text-[#A8A8B8] hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-5 flex flex-col gap-5">
          {groups.map((group) => (
            <div key={group.date} className="flex flex-col gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#A8A8B8]">{formatDate(group.date)}</span>
              {group.entries.map((entry) => (
                <div key={entry.id} className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-3.5">
                  <div className="flex items-center gap-2 mb-2">
                    {(() => {
                      const Icon = ICONS[entry.icon ?? ''] ?? Sparkles;
                      return (
                        <span
                          className="w-6 h-6 rounded-[4px] flex items-center justify-center shrink-0"
                          style={{ backgroundColor: `${TAG_COLOR[entry.tag]}1f`, color: TAG_COLOR[entry.tag] }}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                      );
                    })()}
                    <span
                      className="text-[9.5px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-[3px]"
                      style={{ color: TAG_COLOR[entry.tag], backgroundColor: `${TAG_COLOR[entry.tag]}22` }}
                    >
                      {entry.tag}
                    </span>
                  </div>
                  <div className="text-[13.5px] font-bold text-white mb-1">{entry.title}</div>
                  <div className="text-[12px] text-[#A8A8B8] leading-relaxed">{entry.body}</div>
                  {entry.credit && <div className="text-[10.5px] text-[#2ebd54] font-bold mt-2">{entry.credit}</div>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
