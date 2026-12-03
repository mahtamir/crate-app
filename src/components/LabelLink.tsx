import React from 'react';
import { cn } from '../lib/utils';
import { useLabelPages } from '../lib/uiFlags';
import { openLabelPage } from '../lib/browse';

/**
 * A record label's name. With the label pages switched on (CRATE_LABEL_PAGES=1) it is a button that opens that label's
 * page; with them off it is plain text, exactly as before. The tap never reaches the card or sheet it sits in.
 *
 * variant 'text' (the default) is a name on a line of text: it gets a big finger's target, 12px above and below and 8px at the sides,
 * cancelled by negative margins so nothing moves (its parent must not clip overflow). `hit` overrides that padding for a place with
 * its own alignment (the card's right-hand label). variant 'chip' is a button that already has its own size (the chips on an artist page).
 */
export const LabelLink: React.FC<{ label: string; className?: string; children?: React.ReactNode; variant?: 'text' | 'chip'; hit?: string }> = ({ label, className, children, variant = 'text', hit }) => {
  const on = useLabelPages();
  const name = label.trim();
  if (!name) return null;
  const base = variant === 'text' ? 'inline-block max-w-full truncate align-top' : '';
  if (!on) return <span className={cn(base, className)} title={name}>{children ?? name}</span>;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); openLabelPage(name); }}
      className={cn(base, variant === 'text' && (hit ?? 'py-3 -my-3 comfort:py-3.5 comfort:-my-3.5 px-2 -mx-2'), className, 'cursor-pointer text-left', variant === 'text' && 'underline decoration-dotted decoration-[#2ebd54]/50 underline-offset-[3px] hover:decoration-[#2ebd54]')}
      title={`See the artists on ${name}`}
      aria-label={`See the artists on ${name}`}
    >
      {children ?? name}
    </button>
  );
};
