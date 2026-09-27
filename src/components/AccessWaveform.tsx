import React from 'react';

// Decorative only - echoes the waveform bars used throughout the rest of the app.
const WAVEFORM_HEIGHTS = [8, 14, 20, 12, 26, 17, 11, 22, 16, 9, 19, 24, 13, 17, 8, 14, 20, 11, 16, 9];

export const AccessWaveform: React.FC = () => (
  <div className="flex items-end justify-center gap-[3px] h-7">
    {WAVEFORM_HEIGHTS.map((h, i) => (
      <div
        key={i}
        style={{ height: `${h}px`, background: i % 2 === 0 ? '#7424A9' : '#2ebd54' }}
        className="w-[3px] rounded-[1px] opacity-85"
      />
    ))}
  </div>
);
