export interface KeyDeltaInfo {
  sameKey: boolean;
  deltaText: string;
  badgeColor: string; // Tailwind class
  compatibility: 'perfect' | 'boost' | 'drop' | 'surge' | 'clash';
}

export function parseCamelotKey(keyStr: string): { num: number; letter: string } | null {
  if (!keyStr) return null;
  const match = keyStr.trim().match(/^(\d{1,2})([ABab])$/);
  if (!match) return null;
  return {
    num: parseInt(match[1], 10),
    letter: match[2].toUpperCase()
  };
}

export function calculateKeyDelta(keyA: string, keyB: string): KeyDeltaInfo {
  const kA = parseCamelotKey(keyA);
  const kB = parseCamelotKey(keyB);

  if (!kA || !kB) {
    return {
      sameKey: keyA === keyB,
      deltaText: `${keyA || '?'} ➔ ${keyB || '?'} (Standard Transition)`,
      badgeColor: "bg-slate-800 text-slate-300 border-slate-700",
      compatibility: 'perfect'
    };
  }

  if (kA.num === kB.num && kA.letter === kB.letter) {
    return {
      sameKey: true,
      deltaText: `${keyA} ➔ ${keyB} (Harmonic Lock / 0 Steps)`,
      badgeColor: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-[0_0_10px_rgba(16,185,129,0.15)]",
      compatibility: 'perfect'
    };
  }

  if (kA.num === kB.num && kA.letter !== kB.letter) {
    return {
      sameKey: false,
      deltaText: `${keyA} ➔ ${keyB} (Relative ${kB.letter === 'B' ? 'Major' : 'Minor'})`,
      badgeColor: "bg-cyan-500/10 text-cyan-400 border-cyan-500/30",
      compatibility: 'perfect'
    };
  }

  let stepDiff = kB.num - kA.num;
  if (stepDiff > 6) stepDiff -= 12;
  if (stepDiff < -6) stepDiff += 12;

  if (kA.letter === kB.letter) {
    if (stepDiff === 1) {
      return {
        sameKey: false,
        deltaText: `${keyA} ➔ ${keyB} (+1 Step / Energy Boost)`,
        badgeColor: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
        compatibility: 'boost'
      };
    }
    if (stepDiff === -1) {
      return {
        sameKey: false,
        deltaText: `${keyA} ➔ ${keyB} (-1 Step / Energy Drop)`,
        badgeColor: "bg-sky-500/10 text-sky-300 border-sky-500/30",
        compatibility: 'drop'
      };
    }
    if (stepDiff === 2) {
      return {
        sameKey: false,
        deltaText: `${keyA} ➔ ${keyB} (+2 Steps / Energy Surge)`,
        badgeColor: "bg-amber-500/10 text-amber-400 border-amber-500/30",
        compatibility: 'surge'
      };
    }
  }

  return {
    sameKey: false,
    deltaText: `${keyA} ➔ ${keyB} (${stepDiff > 0 ? '+' : ''}${stepDiff} Steps / Key Shift)`,
    badgeColor: Math.abs(stepDiff) <= 2 ? "bg-amber-500/10 text-amber-300 border-amber-500/30" : "bg-red-500/10 text-red-400 border-red-500/30",
    compatibility: 'clash'
  };
}

export interface PitchDeltaInfo {
  match: boolean;
  deltaText: string;
  badgeColor: string;
  pctDiff: number;
}

export function calculatePitchDelta(bpmA: number, bpmB: number): PitchDeltaInfo {
  const diff = bpmB - bpmA;
  const pct = (diff / bpmA) * 100;

  if (Math.abs(diff) < 0.05) {
    return {
      match: true,
      deltaText: `${bpmA.toFixed(1)} ➔ ${bpmB.toFixed(1)} BPM (0.0% Pitch Sync)`,
      badgeColor: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
      pctDiff: 0
    };
  }

  const sign = pct > 0 ? '+' : '';
  const isClose = Math.abs(pct) <= 3.0;

  return {
    match: false,
    deltaText: `${bpmA.toFixed(1)} ➔ ${bpmB.toFixed(1)} BPM (${sign}${pct.toFixed(1)}% Pitch Adjustment Required)`,
    badgeColor: isClose ? "bg-amber-500/10 text-amber-300 border-amber-500/30" : "bg-red-500/10 text-red-400 border-red-500/30",
    pctDiff: pct
  };
}
