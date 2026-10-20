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
  // ?mode=label runs the label experiment; ?mode=retest is a second sitting on songs already answered,
  // to see whether the same ear picks the same track again. Same page, same blindness.
  const rawMode = new URLSearchParams(window.location.search).get('mode');
  const mode = rawMode === 'label' ? 'label' : rawMode === 'retest' ? 'retest' : rawMode === 'boost' ? 'boost' : 'depth';

  const [seeds, setSeeds] = useState<SeedOption[] | null>(null);
  const [at, setAt] = useState(0);
  const [answered, setAnswered] = useState(0);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [chosen, setChosen] = useState<number | 'none' | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [heard, setHeard] = useState<Record<string, number>>({});
  // The same totals, kept in a ref that is updated the instant a clip stops. Confirm used to read
  // `heard` (state) one line after calling stop(), but a state update only lands on the NEXT render,
  // so the clip playing at the moment of Confirm - usually the one just picked - was saved as 0
  // seconds. A ref has the right value immediately.
  const heardRef = useRef<Record<string, number>>({});
  const [finished, setFinished] = useState(false);

  // Its own small player, kept apart from the app's so the quiz can never disturb it - the same
  // reason /starttest has one. Each clip is decoded once per round and replayed from memory.
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const buffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  // Which clip is sounding and since when, so stopping can add the real elapsed time to its total.
  const sinceRef = useRef<{ key: string; at: number } | null>(null);

  // Every tap takes the next ticket. A clip whose download finishes after someone has tapped
  // something else finds its ticket stale and never starts - without this, tapping B and then C
  // while B was still loading left BOTH playing at once, because the stop happens when the tap
  // lands and B had nothing to stop yet.
  const ticketRef = useRef(0);

  const addHeard = useCallback(() => {
    const open = sinceRef.current;
    sinceRef.current = null;
    if (!open) return;
    const ms = Date.now() - open.at;
    if (ms > 0) {
      heardRef.current = { ...heardRef.current, [open.key]: (heardRef.current[open.key] ?? 0) + ms };
      setHeard(heardRef.current);
    }
  }, []);

  const stop = useCallback(() => {
    ticketRef.current += 1;
    addHeard();
    try { sourceRef.current?.stop(); } catch { /* already finished */ }
    sourceRef.current = null;
    setPlaying(null);
  }, [addHeard]);

  /** Downloads and decodes a clip once, keeping it in memory for the rest of the round. */
  const load = useCallback(async (key: string, url: string): Promise<AudioBuffer> => {
    const have = buffersRef.current.get(key);
    if (have) return have;
    const buffer = await audioEngine.fetchAndDecodeAudio(url);
    buffersRef.current.set(key, buffer);
    return buffer;
  }, []);

  const play = useCallback(async (key: string, url: string) => {
    stop();
    const mine = ticketRef.current;
    try {
      const ready = buffersRef.current.has(key);
      if (!ready) setStatus('Loading…');
      const buffer = await load(key, url);
      // Someone tapped something else while this was downloading - that tap owns the speaker now.
      if (ticketRef.current !== mine) return;
      setStatus(null);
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
      if (ticketRef.current === mine) {
        setStatus("That clip wouldn't load. Skip this track.");
        setPlaying(null);
      }
    }
  }, [stop, addHeard, load]);

  const toggle = (key: string, url: string) => (playing === key ? stop() : void play(key, url));

  /** Pulls a round's four clips down in the background so a tap plays instantly. */
  const warm = useCallback((q: Quiz) => {
    void load('seed', q.seedPreviewUrl).catch(() => {});
    for (const c of q.candidates) void load(`c${c.candidateId}`, c.previewUrl).catch(() => {});
  }, [load]);

  // The round after this one, already fetched while the current one is being listened to, so
  // confirming moves straight on instead of waiting on the server. Held as the promise rather than
  // the result, so confirming before it has arrived simply waits for it.
  const nextRef = useRef<Promise<{ q: Quiz; i: number } | null> | null>(null);

  // The first seed from `index` onwards that can actually fill a quiz. Stepping over the ones that
  // cannot means a gap in the list is never a dead end the person has to work out for themselves.
  const quizFrom = useCallback(async (list: SeedOption[], index: number): Promise<{ q: Quiz; i: number } | null> => {
    if (!device) return null;
    for (let i = index; i < list.length; i++) {
      try {
        const res = await axios.get('/api/tastetest/quiz', {
          params: { deviceId: device.deviceId, seedTrackId: list[i].seedTrackId, mode },
        });
        return { q: res.data as Quiz, i };
      } catch {
        // Cannot fill a quiz - try the next seed.
      }
    }
    return null;
  }, [device]);

  const showRound = useCallback((q: Quiz, i: number, list: SeedOption[]) => {
    stop();
    setChosen(null);
    heardRef.current = {};
    setHeard({});
    // Cleared before warming the new round: a decoded 30-second clip is around ten megabytes, so
    // holding on to several rounds of them would be a real weight on a phone.
    buffersRef.current.clear();
    setQuiz(q);
    setAt(i);
    setStatus(null);
    warm(q);
    nextRef.current = quizFrom(list, i + 1);
  }, [stop, warm, quizFrom]);

  const advance = useCallback(async (list: SeedOption[]) => {
    setStatus('Getting the next track ready…');
    const next = await (nextRef.current ?? Promise.resolve(null));
    if (next) showRound(next.q, next.i, list);
    else {
      stop();
      setQuiz(null);
      setFinished(true);
      setStatus(null);
    }
  }, [showRound, stop]);

  useEffect(() => {
    if (!device) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get('/api/tastetest/seeds', { params: { deviceId: device.deviceId, mode } });
        if (cancelled) return;
        const list: SeedOption[] = res.data.seeds || [];
        setSeeds(list);
        setAnswered(res.data.answered || 0);
        const first = list.length > 0 ? await quizFrom(list, 0) : null;
        if (cancelled) return;
        if (first) showRound(first.q, first.i, list);
        else setFinished(true);
      } catch (e: any) {
        if (!cancelled) {
          setStatus(e?.response?.data?.error || 'Could not load the tracks.');
          setSeeds([]);
        }
      }
    })();
    return () => { cancelled = true; };
    // Runs once per device: the list does not change mid-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device?.deviceId, mode]);

  const confirm = async () => {
    if (!device || !quiz || !seeds || busy || chosen === null) return;
    stop();
    setBusy(true);
    try {
      const playedMs: Record<string, number> = {};
      for (const c of quiz.candidates) playedMs[String(c.candidateId)] = Math.round(heardRef.current[`c${c.candidateId}`] ?? 0);
      const res = await axios.post('/api/tastetest/verdict', {
        deviceId: device.deviceId,
        mode,
        seedTrackId: quiz.seedTrackId,
        pickedTrackId: chosen === 'none' ? null : chosen,
        seedPlayedMs: Math.round(heardRef.current.seed ?? 0),
        playedMs,
      });
      setAnswered(res.data.answered || 0);
      await advance(seeds);
    } catch (e: any) {
      setStatus(e?.response?.data?.error || 'That answer did not save - try once more.');
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    if (!seeds || busy) return;
    void advance(seeds);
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
              Listen to the track, then to {quiz && quiz.candidates.length === 2 ? 'A and B' : 'A, B and C'}. Pick the one that belongs next to it — or
              none of them. There are no right answers; I want your ear.
            </p>
            {mode === 'retest' && (
              <p className="text-[12px] text-[#c99ee8] leading-relaxed">
                Second sitting: these are tracks you already did. Take your time, let each clip play
                for at least ten seconds, and pick what you hear now, not what you remember picking.
              </p>
            )}
            <p className="text-[11px] text-[#A8A8B8]/80">
              Each answer is saved as you confirm it. Stop whenever you like and pick up here later.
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
