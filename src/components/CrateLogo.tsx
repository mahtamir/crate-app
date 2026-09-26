import React from 'react';

interface LogoProps {
  className?: string;
  size?: number;
}

/**
 * Crate Official Logo:
 * Concentric vinyl groove circles in forest green (#1F6131 / #2ebd54)
 * with a central stylized 'c' & tonearm needle trace in purple (#7424A9 / #9333EA)
 */
export const CrateLogo: React.FC<LogoProps> = ({ className = '', size = 28 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="Crate Logo"
    >
      {/* Outer concentric vinyl groove arcs in forest green (#1F6131) */}
      <circle
        cx="50"
        cy="50"
        r="44"
        stroke="#1F6131"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray="250 25"
        strokeDashoffset="12"
      />
      <circle
        cx="50"
        cy="50"
        r="36"
        stroke="#237A3B"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray="205 20"
        strokeDashoffset="10"
      />
      <circle
        cx="50"
        cy="50"
        r="28"
        stroke="#2E8B47"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray="160 16"
        strokeDashoffset="8"
      />

      {/* Center stylized 'c' & tonearm needle handle in vibrant purple (#8B2FC9 / #7424A9) */}
      {/* The 'c' arc with needle sweep extending down-right */}
      <path
        d="M 58 40 
           A 15 15 0 1 0 58 60 
           L 68 74 
           Q 76 84 88 90"
        stroke="#8B2FC9"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
};
