import React from 'react';
import { cn } from '../lib/utils';
import { useLabelPages } from '../lib/uiFlags';
import { openLabelPage } from '../lib/labelPage';

/**
 * A record label's name. With the label pages switched on (CRATE_LABEL_PAGES=1) it is a button that opens that label's
 * page; with them off it is plain text, exactly as before. The tap never reaches the card or sheet it sits in.
 */
export const LabelLink: React.FC<{ label: string; className?: string; children?: React.ReactNode }> = ({ label, className, children }) => {
  const on = useLabelPages();
  const name = label.trim();
  if (!name) return null;
  if (!on) return <span className={className} title={name}>{children ?? name}</span>;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); openLabelPage(name); }}
      className={cn(className, 'cursor-pointer text-left underline decoration-dotted decoration-[#c99ee8]/40 underline-offset-[3px] hover:decoration-[#c99ee8]')}
      title={`See the artists on ${name}`}
      aria-label={`See the artists on ${name}`}
    >
      {children ?? name}
    </button>
  );
};
