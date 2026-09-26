import React, { useMemo } from 'react';
import { cn } from '../lib/utils';

interface WaveformPlayheadProps {
  progress: number; // 0 to 1
  isPlaying: boolean;
  phase?: 'intro' | 'drop' | 'outro' | null;
  customPeaks?: number[];
  height?: number;
  className?: string;
  onSeek?: (ratio: number) => void;
  barCount?: number;
}

// Default dynamic fallback waveform with angular variation
const DEFAULT_BARS = [
  0.25, 0.45, 0.7, 0.35, 0.85, 0.95, 0.4, 0.9, 0.75, 0.6,
  0.88, 1.0, 0.5, 0.8, 0.95, 0.9, 0.8, 0.65, 0.85, 0.95,
  0.55, 0.75, 0.92, 0.7, 0.85, 0.6, 0.45, 0.75, 0.5, 0.3
];

export const WaveformPlayhead: React.FC<WaveformPlayheadProps> = ({
  progress = 0,
  isPlaying = false,
  phase,
  customPeaks,
  height = 28,
  className,
  onSeek,
  barCount = 30
}) => {
  const peaks = useMemo(() => {
    const raw = customPeaks && customPeaks.length > 0
      ? customPeaks.slice(0, barCount)
      : DEFAULT_BARS.slice(0, barCount);
    // Normalize if needed
    return raw.map(p => Math.max(0.12, Math.min(1.0, p)));
  }, [customPeaks, barCount]);

  const clampedProgress = Math.max(0, Math.min(1, progress));

  // Build SVG path with sharp angular peaks connected by straight lines (no smooth curves)
  // We plot an upper line with sharp triangular peaks and straight lines returning to center or lower peaks
  const svgPaths = useMemo(() => {
    if (peaks.length === 0) return { outlinePath: '', fillPath: '' };
    const n = peaks.length;
    const step = 100 / (n - 1);

    // Upper sharp points: straight lines connecting points
    let topPoints: string[] = [];
    let bottomPoints: string[] = [];

    for (let i = 0; i < n; i++) {
      const x = (i * step).toFixed(2);
      const val = peaks[i];
      // 50 is center, max amplitude is 45
      const yTop = (50 - val * 45).toFixed(2);
      const yBottom = (50 + val * 45).toFixed(2);
      topPoints.push(`${x},${yTop}`);
      bottomPoints.unshift(`${x},${yBottom}`);
    }

    // Connect in straight lines (polygon / polyline)
    const polyPath = `M ${topPoints[0]} L ` + topPoints.slice(1).join(' L ') + ' L ' + bottomPoints.join(' L ') + ' Z';
    const topStrokePath = `M ${topPoints[0]} L ` + topPoints.slice(1).join(' L ');
    const bottomStrokePath = `M ${bottomPoints[bottomPoints.length - 1]} L ` + bottomPoints.reverse().slice(1).join(' L ');

    return {
      polyPath,
      topStrokePath,
      bottomStrokePath
    };
  }, [peaks]);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    onSeek(ratio);
  };

  return (
    <div
      onClick={handleClick}
      className={cn(
        "relative flex items-center bg-[#0e0e1a] border-[1.5px] border-[#47106B]/40 rounded-[4px] px-0 select-none overflow-hidden group",
        onSeek && "cursor-pointer",
        className
      )}
      style={{ height: `${height}px` }}
    >
      {/* Sharp Angular Waveform SVG (Straight lines, sharp peaks) */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full pointer-events-none"
      >
        {/* Unplayed sharp angular peaks (Forest Green / Dark Charcoal base) */}
        <path
          d={svgPaths.polyPath}
          fill="#1F6131"
          fillOpacity={0.28}
          stroke="#1F6131"
          strokeWidth="1.5"
          strokeLinejoin="miter"
          strokeMiterlimit={10}
          vectorEffect="non-scaling-stroke"
        />

        {/* Centerline zero-cross reference */}
        <line
          x1="0"
          y1="50"
          x2="100"
          y2="50"
          stroke="#47106B"
          strokeWidth="1"
          strokeDasharray="2,2"
          strokeOpacity={0.6}
        />

        {/* Played sharp angular peaks overlay clipped to progress */}
        {clampedProgress > 0 && (
          <g style={{ clipPath: `polygon(0 0, ${clampedProgress * 100}% 0, ${clampedProgress * 100}% 100%, 0 100%)` }}>
            <path
              d={svgPaths.polyPath}
              fill="#571F7D"
              fillOpacity={0.7}
              stroke="#7424A9"
              strokeWidth="1.5"
              strokeLinejoin="miter"
              strokeMiterlimit={10}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}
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
