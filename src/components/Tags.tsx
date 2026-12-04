import React from 'react';
import { Tag, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLabelPages } from '../lib/uiFlags';
import { LabelLink } from './LabelLink';

/**
 * The small boxes on an artist page, a label page and the Label Hunting list. They look different on purpose, so a person can tell what each one does:
 *
 *   StyleTag  - says what the music IS ("Dub Techno"). Information only: a filled purple tag, normal letters, no border, no arrow. Tapping it does nothing.
 *   LabelChip - a record label the artist released on. A BUTTON: green outline, a label icon and an arrow. Tapping it opens that label's page.
 *
 * (A third kind, the filter pills in Label Hunting, are pill-shaped and turn solid green when chosen.)
 */
export const StyleTag: React.FC<{ children: React.ReactNode; size?: 'md' | 'sm' }> = ({ children, size = 'md' }) => (
  <span
    className={cn(
      'inline-flex items-center rounded-[3px] bg-[#47106B]/55 font-sans font-semibold text-[#e0c9f4] leading-none',
      size === 'md' ? 'px-2.5 py-1.5 text-[11.5px] comfort:text-[12px]' : 'px-1.5 py-1 text-[10.5px] comfort:text-[11.5px]',
    )}
  >{typeof children === 'string' ? children.charAt(0).toUpperCase() + children.slice(1) : children}</span>
);

export const LabelChip: React.FC<{ label: string }> = ({ label }) => {
  const on = useLabelPages();
  const name = label.trim();
  if (!name) return null;
  // With the label pages switched off the name is not a button, so it must not look like one.
  if (!on) return <span className="inline-flex items-center rounded-[3px] bg-[#47106B]/30 px-2.5 py-1.5 text-[11.5px] comfort:text-[12px] font-sans font-semibold text-[#A8A8B8] leading-none">{name}</span>;
  return (
    <LabelLink
      label={name} variant="chip"
      className="inline-flex items-center gap-1.5 max-w-full min-h-[34px] comfort:min-h-[40px] rounded-[4px] border-[1.5px] border-[#1F6131] bg-[#1F6131]/15 pl-2 pr-1.5 text-[12px] comfort:text-[13px] font-sans font-bold text-white hover:bg-[#1F6131]/30 transition-colors"
    >
      <Tag className="w-3.5 h-3.5 shrink-0 text-[#2ebd54]" aria-hidden="true" />
      <span className="min-w-0 break-words">{name}</span>
      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#2ebd54]" aria-hidden="true" />
    </LabelLink>
  );
};

/** A small heading over a group of tags or chips, with an optional hint saying what tapping does. */
export const GroupHeading: React.FC<{ children: React.ReactNode; hint?: string }> = ({ children, hint }) => (
  <div className="mb-1.5 flex items-baseline gap-2">
    <span className="text-[10px] comfort:text-[11.5px] font-sans font-black uppercase tracking-[0.12em] text-[#A8A8B8]">{children}</span>
    {hint && <span className="text-[10px] comfort:text-[11.5px] font-sans text-[#A8A8B8]/70">{hint}</span>}
  </div>
);
