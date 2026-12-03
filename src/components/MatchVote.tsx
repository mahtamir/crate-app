import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Flag } from 'lucide-react';
import { toggleSaved, useIsSaved, SavedTrackItem } from '../lib/collections';
import { logTrackEvent } from '../lib/tracking';
import { noteSaveToggle } from '../lib/saveOffer';
import { setDisliked, useIsDisliked, voteKey } from '../lib/votes';
import { cn } from '../lib/utils';

interface MatchVoteProps {
  /** The track as a saveable snapshot. Null when it has no stable id - then there is nothing to vote on. */
  item: SavedTrackItem | null;
  /** The search this track is a match for: a vote is about the pair, not the track alone. */
  query: string;
  artist: string;
  title: string;
  size?: 'sm' | 'md' | 'icon';
  /** Which of the two buttons to draw: both together (the default, as on a card), or only Save, or only the flag. The two still share their state. */
  part?: 'both' | 'save' | 'flag';
}

/** What was off, in the tester's words. One tap, and optional: the mark counts the moment the flag is tapped. */
const REASONS = ['Tempo', 'Vibe', 'Genre / scene', 'Other'] as const;

/**
 * Save and Not a match. Save keeps the track (it is the same action the thumbs-up used to be, so the
 * Saved list and the saved count cannot disagree). The flag marks the match "not related": it hides
 * nothing and removes nothing, it only tells whoever runs Crate that this match missed, and a small
 * panel offers a one-tap reason. The two are INDEPENDENT: a track can be a good find and still the wrong
 * match for this search, so tapping one never undoes the other. Each is its own event in the log, so
 * "saved but not a match" is a real, separate answer (a good track, the wrong match).
 */
export const MatchVote: React.FC<MatchVoteProps> = ({ item, query, artist, title, size = 'sm', part = 'both' }) => {
  const liked = useIsSaved(item?.id);
  const key = voteKey(query, item?.id ?? '');
  const disliked = useIsDisliked(key);
  const flagRef = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<{ left: number; top?: number; bottom?: number; width: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  // The reasons panel is fixed-positioned from the flag's own spot, so it stays on screen wherever
  // the flag sits (a card's row, the track screen) and never changes a card's height. It closes on a
  // tap anywhere outside it (taps still go through, so another card's button works first time), and
  // when the flag has actually moved - not on any scroll event, because the list fires a stray one
  // right after the tap and that closed the panel before anyone could see it.
  const panelRef = useRef<HTMLDivElement>(null);
  const openedAt = useRef<number>(0);
  useEffect(() => {
    if (!panel) return;
    const close = () => setPanel(null);
    const onDown = (e: Event) => {
      if (panelRef.current && e.target instanceof Node && !panelRef.current.contains(e.target)) close();
    };
    const onScroll = () => {
      const r = flagRef.current?.getBoundingClientRect();
      if (!r || Math.abs(r.top - openedAt.current) > 24) close();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [panel]);

  if (!item) return null;

  // Capped field by field rather than slicing the JSON, so a long title can never cut it mid-string.
  const base = { q: query.slice(0, 80), artist: artist.slice(0, 60), title: title.slice(0, 80) };
  const detail = JSON.stringify(base);

  const onSave = (e: React.MouseEvent) => {
    e.stopPropagation();
    noteSaveToggle(item, toggleSaved(item));
    logTrackEvent(liked ? 'unlike' : 'like', detail);
  };

  const openPanel = () => {
    const r = flagRef.current?.getBoundingClientRect();
    if (!r) return;
    openedAt.current = r.top;
    const width = Math.min(268, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left - 8, window.innerWidth - 8 - width));
    // Above the flag when there is room, below it when the flag is near the top of the screen
    setPanel(r.top > 120 ? { left, bottom: window.innerHeight - r.top + 6, width } : { left, top: r.bottom + 6, width });
  };

  const onFlag = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disliked) {
      setDisliked(key, false);
      logTrackEvent('undislike', detail);
      setPanel(null);
      return;
    }
    setDisliked(key, true);
    logTrackEvent('dislike', detail);
    setPicked(null);
    openPanel();
  };

  const onReason = (e: React.MouseEvent, reason: string) => {
    e.stopPropagation();
    setPicked(reason);
    logTrackEvent('dislike_reason', JSON.stringify({ ...base, reason }));
    window.setTimeout(() => setPanel(null), 450);
  };

  const box = size === 'sm' ? 'w-7 h-7 comfort:w-9 comfort:h-9' : size === 'icon' ? 'w-9 h-9 comfort:w-10 comfort:h-10' : 'w-11 h-11 min-w-[44px] min-h-[44px]';
  const icon = size === 'sm' ? 'w-3.5 h-3.5' : size === 'icon' ? 'w-4 h-4' : 'w-5 h-5';
  const btn = 'flex items-center justify-center rounded-[4px] border-[1.5px] transition-colors cursor-pointer shrink-0';
  const idle = 'bg-[#041208] border-[#47106B]/60 text-[#A8A8B8] hover:text-white hover:border-[#7424A9]';

  return (
    <>
      {part !== 'flag' && <button
        type="button"
        onClick={onSave}
        className={cn(btn, box, liked ? 'bg-[#1F6131]/20 border-[#1F6131] text-[#2ebd54]' : idle)}
        title={liked ? 'Saved' : 'Save track'}
        aria-label={liked ? 'Remove from Saved' : 'Save track'}
        aria-pressed={liked}
      >
        <Bookmark className={cn(icon, liked && 'fill-current')} />
      </button>}
      {part !== 'save' && <button
        ref={flagRef}
        type="button"
        onClick={onFlag}
        className={cn(btn, box, disliked ? 'bg-[#C96470]/15 border-[#7a2d25] text-[#C96470]' : idle)}
        title={disliked ? 'Marked not a match - tap to undo' : 'Not a match for this search'}
        aria-label={disliked ? 'Remove the not-a-match mark' : 'Not a match for this search'}
        aria-pressed={disliked}
      >
        <Flag className={cn(icon, disliked && 'fill-current')} />
      </button>}

      {panel && (
        <>
          <div
            ref={panelRef}
            className="fixed z-[61] bg-[#12121f] border-[1.5px] border-[#C96470]/60 rounded-[6px] p-2.5 shadow-xl"
            style={{ left: panel.left, top: panel.top, bottom: panel.bottom, width: panel.width }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[11px] comfort:text-[12px] font-sans text-[#f0d0d4] mb-2">
              {picked ? 'Thanks - noted.' : 'Marked not a match. What was off?'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={(e) => onReason(e, r)}
                  className={cn(
                    'text-[10.5px] comfort:text-[11.5px] font-sans font-bold rounded-full px-2.5 py-1.5 comfort:min-h-[40px] border-[1.5px] transition-colors cursor-pointer',
                    picked === r ? 'bg-[#C96470]/30 border-[#C96470] text-white' : 'border-[#C96470]/50 text-[#f0d0d4] hover:bg-[#C96470]/15'
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
};
