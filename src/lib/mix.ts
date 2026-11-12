// How a matched track mixes with the track you searched: the tempo gap (what the pitch fader has to move) and how the keys relate on
// the Camelot wheel. Pure functions, no network. The key rule is the engine's own (engine/match.ts camelotCompatibility) - a test
// compares the two on every pair of keys - and this only adds words for it. Nothing here changes how matches are ranked.
export type Tone = 'good' | 'ok' | 'bad';

export interface KeyRelation {
  /** The engine's number for this pair: 1 same key, 0.8 relative or one step, 0.5 two steps or diagonal, 0.1 clash. */
  score: number;
  label: string;
  tone: Tone;
}

const CAMELOT = /^(1[0-2]|[1-9])([AB])$/;   // 1A to 12B

export function keyRelation(seedKey: string | null | undefined, candKey: string | null | undefined): KeyRelation | null {
  const a = seedKey ? CAMELOT.exec(seedKey) : null;
  const b = candKey ? CAMELOT.exec(candKey) : null;
  if (!a || !b) return null;
  const na = parseInt(a[1], 10), nb = parseInt(b[1], 10);
  const sameLetter = a[2] === b[2];
  const step = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12);
  const up = (nb - na + 12) % 12 <= 6;            // the candidate is above the seed on the wheel
  if (step === 0 && sameLetter) return { score: 1.0, label: 'Same key', tone: 'good' };
  if (step === 0) return { score: 0.8, label: 'Relative key', tone: 'good' };
  if (step === 1 && sameLetter) return { score: 0.8, label: `1 step ${up ? 'up' : 'down'}`, tone: 'good' };
  if (step === 2 && sameLetter) return { score: 0.5, label: up ? '2 steps up · energy lift' : '2 steps down · energy drop', tone: 'ok' };
  if (step === 1) return { score: 0.5, label: 'Diagonal · riskier', tone: 'ok' };
  return { score: 0.1, label: 'Key clash', tone: 'bad' };
}

export interface PitchGap {
  /** Percent the candidate is faster (+) or slower (-) than the seed, at the tempo you would actually mix at. */
  pct: number;
  /** "1.6% faster", "0.8% slower", or "Same tempo". */
  text: string;
  /** "+1.6%", "-0.8%" or "0%". */
  short: string;
  /** What to do with the pitch fader to match the searched track: "pitch down 1.6%", "pitch up 0.8%", or "no pitch change". */
  adjust: string;
}

/**
 * The tempo gap between a match and the searched track. A half-time match is mixed at double its tempo and a double-time one at half
 * (the same rule as the engine's tempoMatch), so the gap is measured at that tempo, not between the two raw numbers.
 */
export function pitchGap(seedBpm: number, candBpm: number, relation?: 'same' | 'half' | 'double'): PitchGap | null {
  if (!(seedBpm > 0) || !(candBpm > 0)) return null;
  const mixedAt = relation === 'half' ? candBpm * 2 : relation === 'double' ? candBpm / 2 : candBpm;
  const pct = Math.round((mixedAt / seedBpm - 1) * 1000) / 10;
  if (Math.abs(pct) < 0.05) return { pct: 0, text: 'Same tempo', short: '0%', adjust: 'no pitch change' };
  const abs = Math.abs(pct).toFixed(1);
  return { pct, text: `${abs}% ${pct > 0 ? 'faster' : 'slower'}`, short: `${pct > 0 ? '+' : '-'}${abs}%`, adjust: `pitch ${pct > 0 ? 'down' : 'up'} ${abs}%` };
}

export const TONE_DOT: Record<Tone, string> = { good: 'bg-[#2ebd54]', ok: 'bg-[#e0b341]', bad: 'bg-[#d9776b]' };
export const TONE_TEXT: Record<Tone, string> = { good: 'text-[#2ebd54]', ok: 'text-[#e0b341]', bad: 'text-[#d9776b]' };
