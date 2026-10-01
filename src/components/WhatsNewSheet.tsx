import React from 'react';
import {
  X, Gauge, BarChart3, KeyRound, Compass, Tag, Disc3, SlidersHorizontal, Waves, ThumbsUp, Play,
  Sparkles, Copy, Smartphone, RefreshCw, SearchCheck, Scissors, Zap, Plus, Wrench, ArrowUp,
  VolumeX, Volume2, Filter, Bookmark,
} from 'lucide-react';
import { CHANGELOG, type ChangelogEntry } from '../content/changelog';
import { markNewsSeen, unseenIds } from '../lib/whatsNew';

interface WhatsNewSheetProps {
  onClose: () => void;
}

// One colour per kind of change, used on the icon, the rail dot and the tag - so a scroll reads as
// "green = new thing, red = something I broke and fixed, purple = something got better".
const TAG_STYLE: Record<ChangelogEntry['tag'], { color: string; label: string; Badge: React.ComponentType<{ className?: string }> }> = {
  Added: { color: '#2ebd54', label: 'ADDED', Badge: Plus },
  Fixed: { color: '#C96470', label: 'FIXED', Badge: Wrench },
  Improved: { color: '#9b39df', label: 'BETTER', Badge: ArrowUp },
};

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Gauge, BarChart3, KeyRound, Compass, Tag, Disc3, SlidersHorizontal, Waves, ThumbsUp, Play,
  Copy, Smartphone, RefreshCw, SearchCheck, Scissors, Zap, VolumeX, Volume2, Filter, Bookmark,
};

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  const today = new Date();
  const days = Math.round((today.setHours(0, 0, 0, 0) - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const WhatsNewSheet: React.FC<WhatsNewSheetProps> = ({ onClose }) => {
  // Captured once on open: marking them seen must not make the dots vanish while they are reading.
  const [unseen] = React.useState(() => unseenIds());
  // On unmount, so every way out counts - the X, tapping the backdrop, or the phone's back button.
  React.useEffect(() => markNewsSeen, []);

  const groups: { date: string; entries: ChangelogEntry[] }[] = [];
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
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#A8A8B8]">
            {unseen.size > 0 ? `${unseen.size} new` : 'Updates'}
          </span>
          <span className="text-[13px] font-black uppercase">What's New</span>
          <button type="button" onClick={onClose} className="w-7 h-7 flex items-center justify-center text-[#A8A8B8] hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {groups.map((group) => (
            <div key={group.date} className="mb-1">
              {/* Date rule: the only full-width line, so the eye lands on it when scrolling fast */}
              <div className="flex items-center gap-2.5 py-2">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-white shrink-0">{formatDate(group.date)}</span>
                <span className="flex-1 h-px bg-[#47106B]/40" />
              </div>

              {group.entries.map((entry, i) => {
                const style = TAG_STYLE[entry.tag];
                const Icon = ICONS[entry.icon ?? ''] ?? Sparkles;
                const Badge = style.Badge;
                const isNew = unseen.has(entry.id);
                const isLast = i === group.entries.length - 1;
                return (
                  <div key={entry.id} className="flex gap-3">
                    {/* The rail: icon on a thread, so the whole list scans as one timeline */}
                    <div className="flex flex-col items-center shrink-0 w-8">
                      <span className="relative shrink-0">
                        <span
                          className="w-8 h-8 rounded-full flex items-center justify-center border-[1.5px]"
                          style={{ backgroundColor: `${style.color}1f`, borderColor: style.color, color: style.color }}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        {/* Unread sits on the icon, not beside the tag: the tag says what KIND of
                            change it is, this says whether you have read it. */}
                        {isNew && (
                          <span
                            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#2ebd54] border-2 border-[#041208]"
                            aria-label="Not read yet"
                          />
                        )}
                      </span>
                      {!isLast && <span className="w-px flex-1 bg-[#47106B]/40 my-1" />}
                    </div>

                    <div className={isLast ? 'pb-1 min-w-0' : 'pb-5 min-w-0'}>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider px-1.5 py-[3px] rounded-[3px]"
                          style={{ color: style.color, backgroundColor: `${style.color}22` }}
                        >
                          <Badge className="w-2.5 h-2.5" />
                          {style.label}
                        </span>
                      </div>
                      <div className="text-[13.5px] font-bold text-white mt-1.5 leading-snug">{entry.title}</div>
                      <div className="text-[12px] text-[#A8A8B8] leading-relaxed mt-1">{entry.body}</div>
                      {entry.credit && <div className="text-[10.5px] text-[#2ebd54] font-bold mt-1.5">{entry.credit}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
