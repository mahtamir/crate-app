import React, { useRef, useState } from 'react';
import axios from 'axios';
import { Track, SeedTrackData } from '../types';
import { audioEngine } from '../lib/audioEngine';
import { clipFrames, findClosestStart } from '../lib/closestStart';
import { getStoredDevice } from '../lib/access';

// Hidden page, /starttest. A blind listening test of one idea: start each match's clip at the
// stretch that sounds most like the searched track's clip, instead of at 0:00. See closestStart.ts.
//
// The pass mark is fixed here, before anyone has listened: of 10 pairs, the new start has to be
// picked as closer at least 7 times. "Can't tell" is not a win. Nothing is stored; the result is
// read off the screen.
const PAIRS = 10;
const PASS_MARK = 7;
const PLAY_SECONDS = 12;
// More than ten are fetched because some clips stay at 0:00, and a pair with nothing to compare
// would be a coin toss counted as a vote.
const CANDIDATES = 24;

interface Pair {
  track: Track;
  buffer: AudioBuffer;
  newStart: number;
  /** Which button plays the new start. Random per pair, so the side tells you nothing. */
  newIsA: boolean;
  pick?: 'A' | 'B' | 'same';
}

const fmt = (s: number) => `0:${String(Math.round(s)).padStart(2, '0')}`;

export const StartTest: React.FC = () => {
  const device = getStoredDevice();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [seed, setSeed] = useState<{ data: SeedTrackData; buffer: AudioBuffer } | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [sameCount, setSameCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  const stop = () => {
    try { sourceRef.current?.stop(); } catch {}
    sourceRef.current = null;
    setPlaying(null);
  };

  // Its own small player: the test needs "play this buffer from here for 12 seconds" and nothing
  // else, and keeping it apart means the test cannot disturb the app's own player.
  const play = (key: string, buffer: AudioBuffer, from: number, seconds?: number) => {
    stop();
    if (!ctxRef.current) {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      ctxRef.current = new Ctx();
    }
    const ctx = ctxRef.current!;
    void ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    src.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.08);
    src.start(now, from, seconds);
    src.onended = () => {
      if (sourceRef.current === src) {
        sourceRef.current = null;
        setPlaying(null);
      }
    };
    sourceRef.current = src;
    setPlaying(key);
  };

  const toggle = (key: string, buffer: AudioBuffer, from: number, seconds?: number) =>
    playing === key ? stop() : play(key, buffer, from, seconds);

  const run = async () => {
    if (!device || !query.trim()) return;
    stop();
    setSeed(null);
    setPairs([]);
    setSameCount(0);
    setIndex(0);
    setStatus('Searching…');
    try {
      const res = await axios.post('/api/search', {
        vibe: query.trim(),
        deviceId: device.deviceId,
        filters: { followers: 'any', sort: 'match', priority: 'balanced' },
      });
      const seedData: SeedTrackData | null = res.data.seed_track || null;
      const results: Track[] = res.data.results || res.data.tracks || [];
      if (!seedData?.previewUrl) {
        setStatus('No single track found with a preview. Type it as "Artist - Title", exactly as Crate would find it.');
        return;
      }
      setStatus('Loading the searched track…');
      const seedBuffer = await audioEngine.fetchAndDecodeAudio(seedData.previewUrl);
      const seedFrames = clipFrames(seedBuffer.getChannelData(0), seedBuffer.sampleRate);

      const found: Pair[] = [];
      let same = 0;
      const candidates = results.filter((t) => t.previewUrl).slice(0, CANDIDATES);
      for (const [i, t] of candidates.entries()) {
        if (found.length >= PAIRS) break;
        setStatus(`Measuring match ${i + 1} of ${candidates.length}…`);
        try {
          const buffer = await audioEngine.fetchAndDecodeAudio(t.previewUrl!);
          const r = findClosestStart(seedFrames, clipFrames(buffer.getChannelData(0), buffer.sampleRate));
          if (r.startSec < 2) {
            same++;
            continue;
          }
          found.push({ track: t, buffer, newStart: r.startSec, newIsA: Math.random() < 0.5 });
        } catch {
          // A clip that will not load is left out, not counted either way
        }
      }
      setSeed({ data: seedData, buffer: seedBuffer });
      setPairs(found);
      setSameCount(same);
      setStatus(found.length < PAIRS ? `Only ${found.length} pairs differ for this search - try another track for a full 10.` : null);
    } catch (e: any) {
      setStatus(`Search failed: ${e?.response?.data?.error || e?.message || 'unknown error'}`);
    }
  };

  const choose = (pick: 'A' | 'B' | 'same') => {
    stop();
    setPairs((prev) => prev.map((p, i) => (i === index ? { ...p, pick } : p)));
    setIndex((i) => i + 1);
  };

  const btn = 'px-3 py-3 rounded-[4px] border-[1.5px] text-xs font-bold uppercase tracking-wider';
  const done = pairs.length > 0 && index >= pairs.length;
  const wins = pairs.filter((p) => p.pick && p.pick !== 'same' && (p.pick === 'A') === p.newIsA).length;
  const current = pairs[index];

  return (
    <div className="min-h-[100dvh] bg-[#041208] text-white font-sans flex justify-center">
      <div className="w-full max-w-[480px] px-4 py-6 flex flex-col gap-4">
        <h1 className="text-sm font-black uppercase tracking-widest">Start test</h1>
        <p className="text-[12px] text-[#A8A8B8] leading-relaxed">
          Search a track. For each match you hear two versions, A and B. One starts at 0:00 as today,
          the other at the part closest to your track. Which side is which is random. Pick the one
          that feels closer to the searched track. Pass mark, set before listening:{' '}
          <strong className="text-white">new start wins {PASS_MARK} of {PAIRS}</strong>. "Can't tell" is not a win.
        </p>
        <p className="text-[11px] text-[#A8A8B8]/80">Turn the phone's silent switch off. Testers never see this page.</p>

        {!device ? (
          <p className="text-[12px] text-[#C96470]">Open Crate normally on this phone first, then come back to this page.</p>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void run(); }} className="flex gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Artist - Title"
              className="flex-1 min-w-0 bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-3 py-2 text-sm outline-none"
            />
            <button type="submit" className={`${btn} border-[#7424A9] bg-[#47106B]`}>Start</button>
          </form>
        )}

        {status && <p className="text-[12px] text-[#c99ee8]">{status}</p>}

        {seed && (
          <button
            type="button"
            onClick={() => toggle('seed', seed.buffer, 0)}
            className={`${btn} text-left border-[#1F6131] ${playing === 'seed' ? 'bg-[#1F6131]/40' : 'bg-[#1a1a2e]'}`}
          >
            {playing === 'seed' ? '■ ' : '▶ '}Searched track: {seed.data.artist} - {seed.data.title}
          </button>
        )}

        {current && !done && (
          <div className="flex flex-col gap-3 border-[1.5px] border-[#47106B] rounded-[4px] p-3">
            <p className="text-[11px] text-[#A8A8B8] uppercase tracking-wider">
              Pair {index + 1} of {pairs.length}
            </p>
            <p className="text-sm font-bold truncate">{current.track.artist} - {current.track.title}</p>
            <div className="grid grid-cols-2 gap-2">
              {(['A', 'B'] as const).map((side) => {
                const from = (side === 'A') === current.newIsA ? current.newStart : 0;
                const key = `${index}-${side}`;
                return (
                  <button
                    key={side}
                    type="button"
                    onClick={() => toggle(key, current.buffer, from, PLAY_SECONDS)}
                    className={`${btn} border-[#7424A9] ${playing === key ? 'bg-[#47106B]' : 'bg-[#1a1a2e]'}`}
                  >
                    {playing === key ? '■' : '▶'} Play {side}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#A8A8B8]">Which feels closer to the searched track?</p>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => choose('A')} className={`${btn} border-[#1F6131] bg-[#1a1a2e]`}>A</button>
              <button type="button" onClick={() => choose('same')} className={`${btn} border-[#47106B]/60 bg-[#1a1a2e] text-[#A8A8B8]`}>Can't tell</button>
              <button type="button" onClick={() => choose('B')} className={`${btn} border-[#1F6131] bg-[#1a1a2e]`}>B</button>
            </div>
          </div>
        )}

        {done && (
          <div className="flex flex-col gap-3">
            <div className="border-[1.5px] border-[#47106B] rounded-[4px] p-3">
              <p className="text-lg font-black">
                New start won {wins} of {pairs.length} — {wins >= PASS_MARK && pairs.length >= PAIRS ? 'PASS' : 'NOT A PASS'}
              </p>
              <p className="text-[11px] text-[#A8A8B8] mt-1">
                Pass mark was {PASS_MARK} of {PAIRS}. Another {sameCount} matches were skipped because the
                closest part was already at the start.
              </p>
            </div>
            <p className="text-[11px] text-[#A8A8B8] uppercase tracking-wider">Revealed - compare them yourself</p>
            {pairs.map((p, i) => {
              const won = p.pick && p.pick !== 'same' && (p.pick === 'A') === p.newIsA;
              return (
                <div key={i} className="border-[1.5px] border-[#47106B]/50 rounded-[4px] p-2.5 flex flex-col gap-2">
                  <p className="text-[12px] font-bold truncate">
                    {i + 1}. {p.track.artist} - {p.track.title}
                  </p>
                  <p className="text-[11px] text-[#A8A8B8]">
                    You picked: {p.pick === 'same' ? "can't tell" : won ? 'new start' : 'from 0:00'}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => toggle(`r${i}-0`, p.buffer, 0, PLAY_SECONDS)} className={`${btn} border-[#47106B] ${playing === `r${i}-0` ? 'bg-[#47106B]' : 'bg-[#1a1a2e]'}`}>
                      From 0:00
                    </button>
                    <button type="button" onClick={() => toggle(`r${i}-n`, p.buffer, p.newStart, PLAY_SECONDS)} className={`${btn} border-[#1F6131] ${playing === `r${i}-n` ? 'bg-[#1F6131]/50' : 'bg-[#1a1a2e]'}`}>
                      From {fmt(p.newStart)}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
