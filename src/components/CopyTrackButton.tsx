import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';
import { logTrackEvent } from '../lib/tracking';
import { cn } from '../lib/utils';

/** Where the button sits: a match card, the full-screen details screen, or the seed header's chip row. */
type CopyVariant = 'card' | 'details' | 'chip' | 'icon';

const COPIED_MS = 1500;

// Each variant keeps the exact size, spacing and green of the button it replaced; the min widths hold
// the row still while the label grows to "Copied", which is the same green turned up - a confirmation
// flash rather than a new colour.
const VARIANTS: Record<CopyVariant, { base: string; idle: string; copied: string; failed: string; icon: string }> = {
  card: {
    base: 'min-h-[28px] comfort:min-h-[40px] min-w-[74px] comfort:min-w-[80px] px-2 rounded-[4px] text-[10px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider border-[1.5px] flex items-center justify-center gap-1 transition-colors cursor-pointer',
    idle: 'border-[#1F6131]/60 bg-[#1F6131]/20 text-[#2ebd54] hover:bg-[#1F6131] hover:text-white',
    copied: 'border-[#2ebd54] bg-[#2ebd54]/30 text-[#2ebd54]',
    failed: 'border-[#C96470] bg-[#C96470]/20 text-[#C96470]',
    icon: 'w-2.5 h-2.5',
  },
  details: {
    base: 'h-11 min-w-[104px] px-3.5 rounded-[4px] font-sans font-bold text-xs comfort:text-[13px] uppercase tracking-wider border-[1.5px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
    idle: 'bg-[#1F6131] text-white border-[#2ebd54]/40 hover:bg-[#2ebd54] hover:text-black',
    copied: 'bg-[#2ebd54] text-black border-[#2ebd54]',
    failed: 'bg-[#C96470]/20 text-[#C96470] border-[#C96470]',
    icon: 'w-3.5 h-3.5',
  },
  // Just the icon, for sitting beside a name rather than standing as its own button.
  icon: {
    base: 'w-9 h-9 comfort:w-10 comfort:h-10 rounded-[4px] border-[1.5px] flex items-center justify-center transition-colors cursor-pointer shrink-0',
    idle: 'border-[#47106B]/60 text-[#A8A8B8] hover:text-[#2ebd54] hover:border-[#1F6131]',
    copied: 'border-[#2ebd54] bg-[#2ebd54]/20 text-[#2ebd54]',
    failed: 'border-[#C96470] bg-[#C96470]/20 text-[#C96470]',
    icon: 'w-4 h-4',
  },
  chip: {
    base: 'px-1.5 py-0.5 comfort:min-h-[40px] comfort:min-w-[80px] comfort:px-2 comfort:rounded-[4px] comfort:border-[1.5px] min-w-[62px] rounded-[2px] text-[9.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider border flex items-center justify-center gap-1 transition-colors cursor-pointer',
    idle: 'bg-[#1F6131]/20 border-[#1F6131] text-[#2ebd54] hover:bg-[#1F6131] hover:text-white comfort:border-[#1F6131]/60',
    copied: 'bg-[#2ebd54]/30 border-[#2ebd54] text-[#2ebd54]',
    failed: 'bg-[#C96470]/20 border-[#C96470] text-[#C96470]',
    icon: 'w-2.5 h-2.5',
  },
};

interface CopyTrackButtonProps {
  /** Copied verbatim as "artist - title", so each caller passes the artist exactly as it shows on screen. */
  artist: string;
  title: string;
  /** Logged with the copy_link event, so the dashboard can show which tracks get copied. */
  trackId?: string;
  /**
   * The search this track came up as a match for. Logged alongside the copy, because a copy is the
   * strongest signal a tester ever gives - they are taking the track away - and without the seed it
   * only says "this track was taken", never "this was a good match FOR that". With it, every copy
   * becomes a labelled example the scoring can be measured against.
   */
  query?: string;
  variant?: CopyVariant;
}

export const CopyTrackButton: React.FC<CopyTrackButtonProps> = ({ artist, title, trackId, query, variant = 'card' }) => {
  // 'failed' matters as much as 'copied': the first version only reacted on success, so a browser
  // that refused the copy left the button looking dead and told nobody.
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | null>(null);
  const style = VARIANTS[variant];

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const handleCopy = (e: React.MouseEvent) => {
    // The card and the seed header are both tappable (they open the details screen) - copying must
    // not also navigate.
    e.stopPropagation();
    e.preventDefault();
    // Called synchronously, inside the tap: iOS refuses a clipboard write that lost its gesture.
    void copyToClipboard(`${artist} - ${title}`).then((ok) => {
      // Capped field by field rather than slicing the JSON, so a long title can never cut it
      // mid-string. The server caps the whole thing at 300 characters.
      if (ok) {
        logTrackEvent('copy_link', JSON.stringify({
          id: trackId, q: (query ?? '').slice(0, 60), artist: artist.slice(0, 50), title: title.slice(0, 60),
        }));
      }
      setState(ok ? 'copied' : 'failed');
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setState('idle'), COPIED_MS);
    });
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(style.base, state === 'copied' ? style.copied : state === 'failed' ? style.failed : style.idle)}
      title={state === 'copied' ? 'Copied' : state === 'failed' ? "This browser wouldn't let Crate copy" : `Copy "${artist} - ${title}"`}
      aria-label={state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy artist and title'}
    >
      {variant !== 'icon' && <span>{state === 'copied' ? 'Copied' : state === 'failed' ? 'Failed' : 'Copy'}</span>}
      {state === 'copied' ? <Check className={style.icon} /> : <Copy className={style.icon} />}
    </button>
  );
};
