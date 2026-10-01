import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';
import { logTrackEvent } from '../lib/tracking';
import { cn } from '../lib/utils';

/** Where the button sits: a match card, the full-screen details screen, or the seed header's chip row. */
type CopyVariant = 'card' | 'details' | 'chip';

const COPIED_MS = 1500;

// Each variant keeps the exact size, spacing and green of the button it replaced; the min widths hold
// the row still while the label grows to "Copied", which is the same green turned up - a confirmation
// flash rather than a new colour.
const VARIANTS: Record<CopyVariant, { base: string; idle: string; copied: string; icon: string }> = {
  card: {
    base: 'min-h-[28px] min-w-[74px] px-2 rounded-[4px] text-[10px] font-sans font-bold uppercase tracking-wider border-[1.5px] flex items-center justify-center gap-1 transition-colors cursor-pointer',
    idle: 'border-[#1F6131]/60 bg-[#1F6131]/20 text-[#2ebd54] hover:bg-[#1F6131] hover:text-white',
    copied: 'border-[#2ebd54] bg-[#2ebd54]/30 text-[#2ebd54]',
    icon: 'w-2.5 h-2.5',
  },
  details: {
    base: 'h-11 min-w-[104px] px-3.5 rounded-[4px] font-sans font-bold text-xs uppercase tracking-wider border-[1.5px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
    idle: 'bg-[#1F6131] text-white border-[#2ebd54]/40 hover:bg-[#2ebd54] hover:text-black',
    copied: 'bg-[#2ebd54] text-black border-[#2ebd54]',
    icon: 'w-3.5 h-3.5',
  },
  chip: {
    base: 'px-1.5 py-0.5 min-w-[62px] rounded-[2px] text-[9.5px] font-sans font-bold uppercase tracking-wider border flex items-center justify-center gap-1 transition-colors cursor-pointer',
    idle: 'bg-[#1F6131]/20 border-[#1F6131] text-[#2ebd54] hover:bg-[#1F6131] hover:text-white',
    copied: 'bg-[#2ebd54]/30 border-[#2ebd54] text-[#2ebd54]',
    icon: 'w-2.5 h-2.5',
  },
};

interface CopyTrackButtonProps {
  /** Copied verbatim as "artist - title", so each caller passes the artist exactly as it shows on screen. */
  artist: string;
  title: string;
  /** Logged with the copy_link event, so the dashboard can show which tracks get copied. */
  trackId?: string;
  variant?: CopyVariant;
}

export const CopyTrackButton: React.FC<CopyTrackButtonProps> = ({ artist, title, trackId, variant = 'card' }) => {
  const [copied, setCopied] = useState(false);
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
      if (!ok) return;
      logTrackEvent('copy_link', trackId);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
    });
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={cn(style.base, copied ? style.copied : style.idle)}
      title={copied ? 'Copied' : `Copy "${artist} - ${title}"`}
      aria-label={copied ? 'Copied' : 'Copy artist and title'}
    >
      <span>{copied ? 'Copied' : 'Copy'}</span>
      {copied ? <Check className={style.icon} /> : <Copy className={style.icon} />}
    </button>
  );
};
