import React, { useState } from 'react';
import { Search, Play, Bookmark, ChevronRight } from 'lucide-react';

const SEEN_KEY = 'crate.onboarding.v1.seen';

export function hasSeenOnboarding(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

function markOnboardingSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {}
}

const SLIDES = [
  {
    icon: Search,
    title: 'Search Any Track',
    body: "Type an artist and song. Crate finds real underground tracks that share its tempo, key, and energy.",
  },
  {
    icon: Play,
    title: 'Preview Instantly',
    body: 'Tap Intro, Drop, or Outro to jump straight to that part - or drag the waveform to scrub around.',
  },
  {
    icon: Bookmark,
    title: 'Save Your Favorites',
    body: "Bookmark anything you like. It's saved right on your device - no account needed.",
  },
];

interface OnboardingProps {
  onDone: () => void;
}

export const Onboarding: React.FC<OnboardingProps> = ({ onDone }) => {
  const [index, setIndex] = useState(0);
  const isLast = index === SLIDES.length - 1;
  const slide = SLIDES[index];
  const Icon = slide.icon;

  const finish = () => {
    markOnboardingSeen();
    onDone();
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-center bg-[#020904]">
      <div className="w-full max-w-[390px] min-h-[100dvh] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] px-6 py-14">
        <button
          type="button"
          onClick={finish}
          className="self-end text-[11px] font-bold uppercase tracking-wider text-[#A8A8B8] hover:text-white"
        >
          Skip
        </button>

        <div className="flex-1 flex flex-col items-center justify-center gap-6 text-center">
          <div className="w-16 h-16 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center">
            <Icon className="w-7 h-7 text-[#2ebd54]" strokeWidth={1.5} />
          </div>
          <div className="flex flex-col gap-2.5 max-w-xs">
            <h2 className="text-[19px] font-black uppercase tracking-tighter">{slide.title}</h2>
            <p className="text-[13.5px] leading-relaxed text-[#A8A8B8]">{slide.body}</p>
          </div>
        </div>

        <div className="flex items-center justify-center gap-1.5 mb-6">
          {SLIDES.map((_, i) => (
            <div
              key={i}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-6 bg-[#2ebd54]' : 'w-1.5 bg-[#47106B]'}`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => (isLast ? finish() : setIndex((i) => i + 1))}
          className="w-full h-[46px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[12.5px] font-extrabold uppercase tracking-wider flex items-center justify-center gap-1.5"
        >
          {isLast ? 'Start Digging' : 'Next'}
          {!isLast && <ChevronRight className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};
