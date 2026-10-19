import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { audioEngine } from '../lib/audioEngine';
import { getStoredDevice } from '../lib/access';

// Hidden page, /tastetest. A blind quiz: hear a track you know, then three others, and say which
// one belongs next to it - or that none of them does.
//
// It is not part of the app. No search box, no filters, no saving, no navigation back into Crate,
// and no link to it from anywhere inside Crate. The seeds are the person's own past searches,
// already checked, so nobody has to think up a track or type anything.
//
// Three rules make the answers worth having, and breaking any of them quietly ruins the data:
//  - Blind. No score, rank, artist, title or label until after the answer. The server does not even
//    send them - see engine/taste.ts.
//  - The three come from different depths of the list (rank 1-5, 16-30, 40-80), shuffled, so the
//    answer actually separates Crate's ranking from the ear. Nothing on screen says which is which.
//  - "None of them" is always available. The whole complaint being tested is that sometimes the
//    entire page is wrong, and forcing a pick would hide exactly that.
//
// How long each clip was really played is measured here and stored, so a two-second answer can be
// thrown out later. It is recorded, never enforced.

interface SeedOption {
  seedTrackId: number;
  query: string;
  artist: string;
  title: string;
  bpm: number;
}

interface QuizCandidate {
  candidateId: number;
  previewUrl: string;
}

interface Quiz {
  seedTrackId: number;
  seedArtist: string;
  seedTitle: string;
  seedBpm: number;
  seedPreviewUrl: string;
  candidates: QuizCandidate[];
}

interface RevealRow {
  candidateId: number;
  artist: string;
  title: string;
  label: string | null;
  bpm: number;
  band: string;
  rank: number;
  score: number;
  picked: boolean;
}

const LETTERS = ['A', 'B', 'C', 'D'];
const BAND_LABEL: Record<string, string> = {
  top: 'from the top of the page (rank 1-5)',
  mid: 'from the middle (rank 16-30)',
  deep: 'from deep in the list (rank 40-80)',
};

export const TasteTest: React.FC = () => {
  const device = getStoredDevice();
  const picked = new URLSearchParams(window.location.search).get('picked') === '1';

  const [seeds, setSeeds] = useState<SeedOption[] | null>(null);
  const [answered, setAnswered] = useState(0);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [reveal, setReveal] = useState<RevealRow[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [heard, setHeard] = useState<Record<string, number>>({});

  // Its own small player, kept apart from the app's so the quiz can never disturb it - the same
  // reason /starttest has one. Buffers are decoded once per round and replayed from memory.
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const buffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  // Which clip is sounding and since when, so stopping can add the real elapsed time to its total.
  const sinceRef = useRef<{ key: string; at: number } | null>(null);

  const addHeard = useCallback(() => {
    const open = sinceRef.current;
    sinceRef.current = null;
    if (!open) return;
    const ms = Date.now() - open.at;
    if (ms > 0) setHeard((prev) => ({ ...prev, [open.key]: (prev[open.key] ?? 0) + ms }));
  }, []);

  const stop = useCallback(() => {
    addHeard();
    try { sourceRef.current?.stop(); } catch { /* already finished */ }
    sourceRef.current = null;
    setPlaying(null);
  }, [addHeard]);

  const play = useCallback(async (key: string, url: string) => {
    stop();
    try {
      let buffer = buffersRef.current.get(key);
      if (!buffer) {
        setStatus('Loading…');
        buffer = await audioEngine.fetchAndDecodeAudio(url);
        buffersRef.current.set(key, buffer);
        setStatus(null);
      }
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
      src.start(now);
      src.onended = () => {
        if (sourceRef.current === src) {
          addHeard();
          sourceRef.current = null;
          setPlaying(null);
        }
      };
      sourceRef.current = src;
      sinceRef.current = { key, at: Date.now() };
      setPlaying(key);
    } catch {
      setStatus("That clip wouldn't load. Try it again, or pick another seed.");
      setPlaying(null);
    }
  }, [stop, addHeard]);

  const toggle = (key: string, url: string) => (playing === key ? stop() : void play(key, url));

  const loadSeeds = useCallback(async () => {
    if (!device) return;
    try {
      const res = await axios.get('/api/tastetest/seeds', {
        params: { deviceId: device.deviceId, picked: picked ? '1' : undefined },
      });
      setSeeds(res.data.seeds || []);
      setAnswered(res.data.answered || 0);
    } catch (e: any) {
      setStatus(e?.response?.data?.error || 'Could not load your tracks.');
      setSeeds([]);
    }
  }, [device, picked]);

  useEffect(() => { void loadSeeds(); }, [loadSeeds]);

  const startSeed = async (seed: SeedOption) => {
    if (!device || busy) return;
    stop();
    setBusy(true);
    setStatus('Getting the tracks ready…');
    setReveal(null);
    setHeard({});
    buffersRef.current.clear();
    try {
      const res = await axios.get('/api/tastetest/quiz', {
        params: { deviceId: device.deviceId, seedTrackId: seed.seedTrackId },
      });
      setQuiz(res.data);
      setStatus(null);
    } catch (e: any) {
      setStatus(e?.response?.data?.error || 'Could not start that one.');
    } finally {
      setBusy(false);
    }
  };

  const answer = async (candidateId: number | null) => {
    if (!device || !quiz || busy) return;
    stop();
    setBusy(true);
    try {
      const playedMs: Record<string, number> = {};
      for (const c of quiz.candidates) playedMs[String(c.candidateId)] = heard[`c${c.candidateId}`] ?? 0;
      const res = await axios.post('/api/tastetest/verdict', {
        deviceId: device.deviceId,
        seedTrackId: quiz.seedTrackId,
        pickedTrackId: candidateId,
        seedPlayedMs: heard.seed ?? 0,
        playedMs,
      });
      setReveal(res.data.reveal || []);
      setAnswered(res.data.answered || 0);
      setDone((prev) => new Set(prev).add(quiz.seedTrackId));
    } catch (e: any) {
      setStatus(e?.response?.data?.error || 'That answer did not save - try once more.');
    } finally {
      setBusy(false);
    }
  };

  const backToList = () => {
    stop();
    setQuiz(null);
    setReveal(null);
    setHeard({});
    buffersRef.current.clear();
    setStatus(null);
  };

  const btn = 'px-3 py-3 rounded-[4px] border-[1.5px] text-xs font-bold uppercase tracking-wider';
  const secs = (ms: number) => `${Math.round(ms / 1000)}s`;

  return (
    <div className="min-h-[100dvh] bg-[#041208] text-white font-sans flex justify-center">
      <div className="w-full max-w-[480px] px-4 py-6 flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-sm font-black uppercase tracking-widest">Taste test</h1>
          <span className="text-[11px] text-[#A8A8B8]">{answered} answered</span>
        </div>

        {!device ? (
          <p className="text-[12px] text-[#C96470]">Open Crate normally on this phone first, then come back to this page.</p>
        ) : !quiz ? (
          <>
            <p className="text-[12px] text-[#A8A8B8] leading-relaxed">
              Pick a track you know. You'll hear it, then three others. Say which one belongs next to
              it — or that none of them does. There are no right answers; I want your ear.
            </p>
            <p className="text-[11px] text-[#A8A8B8]/80">Turn the phone's silent switch off. Headphones if you have them.</p>
            {status && <p className="text-[12px] text-[#c99ee8]">{status}</p>}
            {seeds === null ? (
              <p className="text-[12px] text-[#c99ee8]">Loading your tracks…</p>
            ) : seeds.length === 0 ? (
              <p className="text-[12px] text-[#C96470]">No tracks ready for you yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {seeds.map((s) => (
                  <button
                    key={s.seedTrackId}
                    type="button"
                    disabled={busy}
                    onClick={() => void startSeed(s)}
                    className={`${btn} text-left normal-case tracking-normal border-[#47106B] bg-[#1a1a2e] flex items-center gap-2 disabled:opacity-50`}
                  >
                    <span className="flex-1 min-w-0 truncate text-sm font-bold">{s.artist} — {s.title}</span>
                    <span className="text-[11px] text-[#A8A8B8] shrink-0">{s.bpm}</span>
                    {done.has(s.seedTrackId) && <span className="text-[11px] text-[#1F6131] shrink-0">done</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : !reveal ? (
          <>
            <button
              type="button"
              onClick={() => toggle('seed', quiz.seedPreviewUrl)}
              className={`${btn} text-left border-[#1F6131] ${playing === 'seed' ? 'bg-[#1F6131]/40' : 'bg-[#1a1a2e]'}`}
            >
              {playing === 'seed' ? '■ ' : '▶ '}Your track: {quiz.seedArtist} — {quiz.seedTitle}
            </button>
            <p className="text-[11px] text-[#A8A8B8]">Now these three. Play each one as long as you like.</p>
            {status && <p className="text-[12px] text-[#c99ee8]">{status}</p>}
            <div className="flex flex-col gap-2">
              {quiz.candidates.map((c, i) => {
                const key = `c${c.candidateId}`;
                return (
                  <div key={c.candidateId} className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => toggle(key, c.previewUrl)}
                      className={`${btn} flex-1 text-left border-[#7424A9] ${playing === key ? 'bg-[#47106B]' : 'bg-[#1a1a2e]'}`}
                    >
                      {playing === key ? '■' : '▶'} {LETTERS[i]}
                      {heard[key] ? <span className="ml-2 font-normal normal-case tracking-normal text-[#A8A8B8]">{secs(heard[key])}</span> : null}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void answer(c.candidateId)}
                      className={`${btn} border-[#1F6131] bg-[#1a1a2e] disabled:opacity-50`}
                    >
                      This one
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void answer(null)}
              className={`${btn} border-[#C96470] bg-[#1a1a2e] text-[#C96470] disabled:opacity-50`}
            >
              None of them
            </button>
            <button type="button" onClick={backToList} className="text-[11px] text-[#A8A8B8] underline self-start">
              Skip this one
            </button>
          </>
        ) : (
          <>
            <p className="text-[11px] text-[#A8A8B8] uppercase tracking-wider">Saved. Here's what they were</p>
            <button
              type="button"
              onClick={() => toggle('seed', quiz.seedPreviewUrl)}
              className={`${btn} text-left border-[#1F6131] ${playing === 'seed' ? 'bg-[#1F6131]/40' : 'bg-[#1a1a2e]'}`}
            >
              {playing === 'seed' ? '■ ' : '▶ '}Your track: {quiz.seedArtist} — {quiz.seedTitle}
            </button>
            {reveal.map((r) => (
              <div
                key={r.candidateId}
                className={`border-[1.5px] rounded-[4px] p-2.5 flex flex-col gap-2 ${r.picked ? 'border-[#1F6131]' : 'border-[#47106B]/50'}`}
              >
                <p className="text-[12px] font-bold">{r.picked ? '★ ' : ''}{r.artist} — {r.title}</p>
                <p className="text-[11px] text-[#A8A8B8]">
                  {BAND_LABEL[r.band] ?? r.band} · scored {r.score.toFixed(1)} · {r.bpm} BPM
                  {r.label ? ` · ${r.label}` : ''}
                </p>
                <button
                  type="button"
                  onClick={() => toggle(`c${r.candidateId}`, quiz.candidates.find((c) => c.candidateId === r.candidateId)?.previewUrl ?? '')}
                  className={`${btn} self-start border-[#47106B] ${playing === `c${r.candidateId}` ? 'bg-[#47106B]' : 'bg-[#1a1a2e]'}`}
                >
                  {playing === `c${r.candidateId}` ? '■ Stop' : '▶ Play again'}
                </button>
              </div>
            ))}
            <button type="button" onClick={backToList} className={`${btn} border-[#7424A9] bg-[#47106B]`}>
              Next track
            </button>
          </>
        )}
      </div>
    </div>
  );
};
