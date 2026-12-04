import React from 'react';
import { cn } from '../lib/utils';

// Colour by strength so a weak score is visibly weak, not dressed up as a match.
function tone(value: number): string {
  if (value >= 8) return 'text-[#2ebd54] border-[#1F6131]';
  if (value >= 5) return 'text-[#e0b341] border-[#7a5d12]';
  return 'text-[#d9776b] border-[#7a2d25]';
}

function format(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

interface ScoreProps {
  label: string;
  value?: number;
  title?: string;
  size?: 'sm' | 'md';
}

/** One score out of 10. Renders nothing when the score doesn't exist. */
export const Score: React.FC<ScoreProps> = ({ label, value, title, size = 'sm' }) => {
  if (typeof value !== 'number') return null;
  return (
    <div
      title={title}
      className={cn(
        'flex items-baseline justify-between gap-1.5 rounded-[3px] border-[1.5px] bg-[#1a1a2e] font-sans tabular-nums',
        size === 'sm' ? 'px-1.5 py-0.5 min-w-[74px] comfort:min-w-[52px] comfort:flex-col-reverse comfort:items-center comfort:gap-0.5' : 'px-2.5 py-1.5',
        tone(value)
      )}
    >
      <span className={cn('font-bold uppercase tracking-wider text-[#A8A8B8]', size === 'sm' ? 'text-[8px] comfort:text-[10.5px]' : 'text-[10px] comfort:text-[11.5px]')}>
        {label}
      </span>
      <span className={cn('font-black leading-none', size === 'sm' ? 'text-[11px] comfort:text-[12px]' : 'text-lg')}>
        {format(value)}
        <span className={cn('font-bold opacity-60', size === 'sm' ? 'text-[8px] comfort:text-[10.5px]' : 'text-[10px] comfort:text-[11.5px]')}>/10</span>
      </span>
    </div>
  );
};
