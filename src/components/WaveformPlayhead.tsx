import React, { useMemo, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import type { BandPeaks } from '../lib/audioAnalyzer';

interface WaveformPlayheadProps {
  progress: number; // 0 to 1
  isPlaying: boolean;
  phase?: 'intro' | 'drop' | 'outro' | null;
  customPeaks?: number[];
  /** Real bass/mid/treble energy per bar - when present, each bar is colored by its own frequency content. */
  bandPeaks?: BandPeaks;
  height?: number;
  className?: string;
  onSeek?: (ratio: number) => void;
  barCount?: number;
}

// Bass/mid/treble base colors, mixed per bar by each band's real relative energy there.
const BASS_RGB: [number, number, number] = [147, 51, 234];   // purple, matches the logo
const MID_RGB: [number, number, number] = [46, 189, 84];     // brand green
const TREBLE_RGB: [number, number, number] = [94, 200, 232]; // cyan, distinct from both

function mixBandColor(bass: number, mid: number, treble: number): string {
  const total = bass + mid + treble;
  if (total <= 0) return 'rgb(31, 97, 49)'; // falls back to a neutral dark green when there's no signal
  // Bands are rarely 100% one thing, so an unweighted blend reads as muddy grey - squaring each
  // share before renormalizing pushes the color toward whichever band actually dominates that bar,
  // matching how real DJ software waveforms read as clearly bass-, mid-, or treble-heavy at a glance.
  const sB = (bass / total) ** 2, sM = (mid / total) ** 2, sT = (treble / total) ** 2;
  const sTotal = sB + sM + sT || 1;
  const wB = sB / sTotal, wM = sM / sTotal, wT = sT / sTotal;
  const r = Math.round(BASS_RGB[0] * wB + MID_RGB[0] * wM + TREBLE_RGB[0] * wT);
  const g = Math.round(BASS_RGB[1] * wB + MID_RGB[1] * wM + TREBLE_RGB[1] * wT);
  const b = Math.round(BASS_RGB[2] * wB + MID_RGB[2] * wM + TREBLE_RGB[2] * wT);
  return `rgb(${r}, ${g}, ${b})`;
}

export const WaveformPlayhead: React.FC<WaveformPlayheadProps> = ({
  progress = 0,
  isPlaying = false,
  phase,
  customPeaks,
  bandPeaks,
  height = 28,
  className,
  onSeek,
  barCount = 30
}) => {
  const peaks = useMemo(() => {
    // No real audio analysis yet: a flat line, not an invented shape
    const raw = customPeaks && customPeaks.length > 0
      ? customPeaks.slice(0, barCount)
      : new Array(barCount).fill(0);
    // Normalize if needed
    return raw.map(p => Math.max(0.05, Math.min(1.0, p)));
  }, [customPeaks, barCount]);

  const clampedProgress = Math.max(0, Math.min(1, progress));

  // Each bar: position, height (from overall loudness) and color (from that bar's real bass/mid/treble mix)
  const bars = useMemo(() => {
    const n = peaks.length;
    if (n === 0) return [];
    const barWidth = 100 / n;
    return peaks.map((val, i) => {
      const x = i * barWidth;
      const h = val * 90; // max amplitude ~90% of the 0-100 viewBox
      const y = 50 - h / 2;
      const color = bandPeaks
        ? mixBandColor(bandPeaks.bass[i] ?? 0, bandPeaks.mid[i] ?? 0, bandPeaks.treble[i] ?? 0)
        : null;
      return { x, y, width: barWidth * 0.9, height: h, color };
    });
  }, [peaks, bandPeaks]);

  // Where a mouse is hovering (desktop only) and where the last tap landed, both 0-1 across the bar.
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [tapRatio, setTapRatio] = useState<number | null>(null);
  const tapTimer = useRef<number | null>(null);

  const ratioAt = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  // Tap to jump, no drag. Dragging fought the page's own scrolling on a phone and restarted the
  // sound on every finger movement; a tap is one clean jump, and swiping over the bar still scrolls.
  // The click is stopped here so a tap on a card's waveform plays from that spot instead of also
  // opening the full-screen player behind it.
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    e.stopPropagation();
    const ratio = ratioAt(e.clientX, e.currentTarget);
    onSeek(ratio);
    setTapRatio(ratio);
    if (tapTimer.current !== null) window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => setTapRatio(null), 350);
  };

  // A faint line under the mouse, so a desktop pointer shows where a click would land. Mouse only:
  // on a touch screen a "hover" would stick after the finger lifts.
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onSeek || e.pointerType !== 'mouse') return;
    setHoverRatio(ratioAt(e.clientX, e.currentTarget));
  };

  return (
    <div
      onClick={handleClick}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setHoverRatio(null)}
      role={onSeek ? 'button' : undefined}
      aria-label={onSeek ? 'Tap to play from this point' : undefined}
      className={cn(
        "relative flex items-center bg-[#0e0e1a] border-[1.5px] border-[#47106B]/40 rounded-[4px] px-0 select-none overflow-hidden group",
        onSeek && "cursor-pointer",
        className
      )}
      style={{ height: `${height}px` }}
    >
      {/* Per-bar waveform: real bass/mid/treble color mix when available, brand green otherwise */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full pointer-events-none"
      >
        {/* Centerline zero-cross reference */}
        <line
          x1="0" y1="50" x2="100" y2="50"
          stroke="#47106B" strokeWidth="1" strokeDasharray="2,2" strokeOpacity={0.6}
        />

        {bars.map((bar, i) => {
          const barCenterRatio = (bar.x + bar.width / 2) / 100;
          const isPlayed = barCenterRatio <= clampedProgress;
          return (
            <rect
              key={i}
              x={bar.x}
              y={bar.y}
              width={bar.width}
              height={bar.height}
              fill={bar.color ?? '#1F6131'}
              fillOpacity={isPlayed ? 0.95 : 0.7}
            />
          );
        })}
      </svg>

      {/* Desktop hover: where a click would land */}
      {onSeek && hoverRatio !== null && (
        <div
          className="absolute top-0 bottom-0 w-px bg-white/35 pointer-events-none z-10"
          style={{ left: `${hoverRatio * 100}%` }}
        />
      )}

      {/* A brief flash where a tap landed, so a tap on a phone visibly registers */}
      {onSeek && tapRatio !== null && (
        <div
          className="absolute top-0 bottom-0 w-2 -translate-x-1/2 bg-white/25 pointer-events-none z-10"
          style={{ left: `${tapRatio * 100}%` }}
        />
      )}

      {/* Sharp Playhead: Thin vertical line in the accent color */}
      <div
        className="absolute top-0 bottom-0 pointer-events-none z-10 flex flex-col items-center"
        style={{ left: `${clampedProgress * 100}%`, transform: 'translateX(-50%)' }}
      >
        <div className="w-1.5 h-1 bg-[#47106B] border-x border-[#7424A9]" />
        <div className="w-[1.5px] flex-1 bg-[#7424A9] shadow-[0_0_4px_#47106B]" />
        <div className="w-1.5 h-1 bg-[#47106B] border-x border-[#7424A9]" />
        {/* A small knob on the playhead, like a slider's handle - the quiet sign this bar can be
            tapped. Only drawn when it can. */}
        {onSeek && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-full bg-[#c99ee8] shadow-[0_0_4px_#7424A9]" />
        )}
      </div>

      {/* Phase Label Pill if active (Sharp corners, deep purple) */}
      {phase && isPlaying && (
        <span className="absolute right-1.5 bottom-1 text-[8.5px] font-sans font-bold uppercase tracking-wider text-white bg-[#47106B] border border-[#7424A9] px-1.5 py-0.5 rounded-[3px] pointer-events-none">
          {phase}
        </span>
      )}
    </div>
  );
};
