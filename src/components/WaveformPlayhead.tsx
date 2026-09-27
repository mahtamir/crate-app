import React, { useMemo } from 'react';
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

  const seekAtClientX = (clientX: number, rect: DOMRect) => {
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek?.(ratio);
  };

  // Tap-to-jump plus drag-to-scrub: the same seek fires continuously while dragging across the
  // bar, not just once on release, so the playhead visibly follows the finger.
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekAtClientX(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onSeek || e.buttons === 0) return;
    seekAtClientX(e.clientX, e.currentTarget.getBoundingClientRect());
  };

  // Real touch events too, alongside Pointer Events above - some mobile browsers handle the two
  // inconsistently for drag gestures (the same pattern is used for drag-to-dismiss elsewhere).
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    seekAtClientX(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    seekAtClientX(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      className={cn(
        "relative flex items-center bg-[#0e0e1a] border-[1.5px] border-[#47106B]/40 rounded-[4px] px-0 select-none overflow-hidden group",
        onSeek && "cursor-pointer touch-none",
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

      {/* Sharp Playhead: Thin vertical line in the accent color */}
      <div
        className="absolute top-0 bottom-0 pointer-events-none z-10 flex flex-col items-center"
        style={{ left: `${clampedProgress * 100}%`, transform: 'translateX(-50%)' }}
      >
        <div className="w-1.5 h-1 bg-[#47106B] border-x border-[#7424A9]" />
        <div className="w-[1.5px] flex-1 bg-[#7424A9] shadow-[0_0_4px_#47106B]" />
        <div className="w-1.5 h-1 bg-[#47106B] border-x border-[#7424A9]" />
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
