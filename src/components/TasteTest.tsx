import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { audioEngine } from '../lib/audioEngine';
import { getStoredDevice } from '../lib/access';

// Hidden page, /tastetest. A blind quiz: hear a track, then three others, and say which one
// belongs next to it - or that none of them does. Then straight on to the next track.
//
// It is not part of the app. No search box, no filters, no saving, no navigation back into Crate,
// and nothing in Crate links to it. Everyone gets the same seeds in the same order, so two
// people's answers about one track can be compared directly rather than only as averages.
//
// Four rules make the answers worth having, and breaking any of them quietly ruins the data:
//  - Blind. No score, rank, artist, title or label, ever - not before the answer and not after.
//    The server does not send them; what each track was is in the stored row, and `npm run
//    verdicts` prints it. Showing the answer mid-run would teach the ear what to pick next.
//  - The three come from three depths of the list (rank 3, 23 and 60), shuffled on screen, so the
//    answer separates Crate's ranking from the ear. Nothing on screen says which is which.
//  - "None of them" is always there. The complaint being tested is that sometimes the whole page
//    is wrong, and forcing a pick would hide exactly that.
//  - How long each clip was really played is measured and stored, so a two-second answer can be
//    thrown out later. Recorded, never enforced.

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

const LETTERS = ['A', 'B', 'C', 'D'];

export const TasteTest: React.FC = () => {
  const device = getStoredDevice();

  const [seeds, setSeeds] = useState<SeedOption[] | null>(null);
  const [at, setAt] = useState(0);
  const [answered, setAnswered] = useState(0);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [chosen, setChosen] = useState<number | 'none' | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [heard, setHeard] = useState<Record<string, number>>({});
  const [finished, setFinished] = useState(false);

  // Its own small player, kept apart from the app's so the quiz can never disturb it - the same
  // reason /starttest has one. Each clip is decoded once per round and replayed from memory.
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
      setStatus("That clip wouldn't load. Skip this one.");
      setPlaying(null);
    }
  }, [stop, addHeard]);

  const toggle = (key: string, url: string) => (playing === key ? stop() : void play(key, url));

  // Loads the round for the seed at `index`, stepping over any that cannot fill a quiz so a gap in
  // the list never becomes a dead end the person has to work out for themselves.
  const loadRound = useCallback(async (list: SeedOption[], index: number) => {
    if (!device) return;
    stop();
    setChosen(null);
    setHeard({});
    buffersRef.current.clear();
    setQuiz(null);

    for (let i = index; i < list.length; i++) {
      setAt(i);
      setStatus('Getting the next track ready…');
      try {
        const res = await axios.get('/api/tastetest/quiz', {
          params: { deviceId: device.deviceId, seedTrackId: list[i].seedTrackId },
        });
        setQuiz(res.data);
        setStatus(null);
        return;
      } catch {
        // This seed cannot fill a quiz - move to the next rather than stopping the run.
      }
    }
    setFinished(true);
    setStatus(null);
  }, [device, stop]);

  useEffect(() => {
    if (!device) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get('/api/tastetest/seeds', { params: { deviceId: device.deviceId } });
        if (cancelled) return;
        const list: SeedOption[] = res.data.seeds || [];
        setSeeds(list);
        setAnswered(res.data.answered || 0);
        if (list.length === 0) setFinished(true);
        else void loadRound(list, 0);
      } catch (e: any) {
        if (!cancelled) {
          setStatus(e?.response?.data?.error || 'Could not load the tracks.');
          setSeeds([]);
        }
      }
    })();
    return () => { cancelled = true; };
    // Runs once: the list is the same for everyone and does not change mid-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device?.deviceId]);

  const confirm = async () => {
    if (!device || !quiz || !seeds || busy || chosen === null) return;
    stop();
    setBusy(true);
    try {
      const playedMs: Record<string, number> = {};
      for (const c of quiz.candidates) playedMs[String(c.candidateId)] = heard[`c${c.candidateId}`] ?? 0;
      const res = await axios.post('/api/tastetest/verdict', {
        deviceId: device.deviceId,
        seedTrackId: quiz.seedTrackId,
        pickedTrackId: chosen === 'none' ? null : chosen,
        seedPlayedMs: heard.seed ?? 0,
        playedMs,
      });
      setAnswered(res.data.answered || 0);
      await loadRound(seeds, at + 1);
    } catch (e: any) {
      setStatus(e?.response?.data?.error || 'That answer did not save - try once more.');
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    if (!seeds || busy) return;
    void loadRound(seeds, at + 1);
  };

  const btn = 'px-3 py-3 rounded-[4px] border-[1.5px] text-xs font-bold uppercase tracking-wider';
  const secs = (ms: number) => `${Math.round(ms / 1000)}s`;
  const total = seeds?.length ?? 0;

  return (
    <div className="min-h-[100dvh] bg-[#041208] text-white font-sans flex justify-center">
      <div className="w-full max-w-[480px] px-4 py-6 flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-sm font-black uppercase tracking-widest">Taste test</h1>
          <span className="text-[11px] text-[#A8A8B8]">
            {answered} answered{total ? ` · track ${Math.min(at + 1, total)} of ${total}` : ''}
          </span>
        </div>

        {!device ? (
          <p className="text-[12px] text-[#C96470]">
            Open Crate normally on this phone first and sign in, then come back to this page. Use a
            normal browser window, not a private one.
          </p>
        ) : finished ? (
          <>
            <p className="text-sm font-bold">That's the lot — thank you.</p>
            <p className="text-[12px] text-[#A8A8B8]">
              {answered} answers saved. You can close this page.
            </p>
          </>
        ) : (
          <>
            <p className="text-[12px] text-[#A8A8B8] leading-relaxed">
              Listen to the track, then to A, B and C. Pick the one that belongs next to it — or
              none of them. There are no right answers; I want your ear.
            </p>

            {quiz ? (
              <>
                <button
                  type="button"
                  onClick={() => toggle('seed', quiz.seedPreviewUrl)}
                  className={`${btn} text-left normal-case tracking-normal border-[#1F6131] ${playing === 'seed' ? 'bg-[#1F6131]/40' : 'bg-[#1a1a2e]'}`}
                >
                  <span className="text-sm font-bold">{playing === 'seed' ? '■ ' : '▶ '}{quiz.seedArtist} — {quiz.seedTitle}</span>
                  <span className="block text-[11px] text-[#A8A8B8] mt-0.5">{quiz.seedBpm} BPM · your reference</span>
                </button>

                {status && <p className="text-[12px] text-[#c99ee8]">{status}</p>}

                <div className="flex flex-col gap-2">
                  {quiz.candidates.map((c, i) => {
                    const key = `c${c.candidateId}`;
                    const isChosen = chosen === c.candidateId;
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
                          onClick={() => setChosen(c.candidateId)}
                          className={`${btn} w-28 ${isChosen ? 'border-[#1F6131] bg-[#1F6131]/40' : 'border-[#47106B]/60 bg-[#1a1a2e] text-[#A8A8B8]'}`}
                        >
                          {isChosen ? '✓ Picked' : 'Pick'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setChosen('none')}
                  className={`${btn} ${chosen === 'none' ? 'border-[#C96470] bg-[#C96470]/25 text-white' : 'border-[#C96470]/60 bg-[#1a1a2e] text-[#C96470]'}`}
                >
                  {chosen === 'none' ? '✓ None of them' : 'None of them'}
                </button>

                <button
                  type="button"
                  disabled={busy || chosen === null}
                  onClick={() => void confirm()}
                  className={`${btn} border-[#7424A9] ${chosen === null ? 'bg-[#1a1a2e] text-[#A8A8B8]' : 'bg-[#47106B]'} disabled:opacity-60`}
                >
                  {busy ? 'Saving…' : chosen === null ? 'Pick one, or none' : 'Confirm · next track'}
                </button>

                <button type="button" onClick={skip} disabled={busy} className="text-[11px] text-[#A8A8B8] underline self-start disabled:opacity-50">
                  Skip this track
                </button>
              </>
            ) : (
              <p className="text-[12px] text-[#c99ee8]">{status ?? 'Loading…'}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
