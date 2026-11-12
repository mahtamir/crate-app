import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Play, Pause, Check, X, Disc, Loader2, Shuffle } from 'lucide-react';

/**
 * The listening lab (admin only). Two lists for one library song, left and right at random. Listen, tick each track
 * "would play" or "no", pick the better list; only then does it say which list was today's. See engine/lab.ts.
 */

interface Card { id: number; artist: string; title: string; bpm: number; key: string | null; coverUrl: string | null; audioUrl: string | null; alsoInOther: boolean }
interface Seed { id: number; artist: string; title: string; bpm: number; key: string | null; coverUrl: string | null; audioUrl: string | null }
interface Round { id: string; mode: Mode; seed: Seed; left: Card[]; right: Card[]; different: number; noFingerprint: boolean }
type Verdict = 'yes' | 'no';
type Mode = 'cap' | 'sound';
/** The words for the "other" list in each comparison (today's list is the same in both). */
const OTHER: Record<Mode, { reveal: string; short: string; only: string; better: string; header: string; blurb: string }> = {
  cap: { reveal: 'WITH THE SWITCH', short: 'the switch', only: 'the switch list', better: 'Switch better', header: 'Cap switch: today against the same search with the cap-by-sound switch on.', blurb: 'the list WITH THE SWITCH' },
  sound: { reveal: 'WITHOUT FINGERPRINTS (OLD ORDER)', short: 'no fingerprints', only: 'the no-fingerprint list', better: 'No fingerprints better', header: "Fingerprints: today's list (ordered by sound, as live is) against the same search with the sound order off.", blurb: 'the list WITHOUT FINGERPRINTS (old order)' },
};
interface Tally { only: number; yes: number; no: number }
interface Summary { id: string; mode: Mode; seed: string; createdAt: string; pick: 'today' | 'switch' | 'same' | null; today: Tally; switch: Tally; todayWas: 'left' | 'right' }
interface Results {
  mode: Mode;
  totals: { rounds: number; picked: number; todayBetter: number; switchBetter: number; same: number; onlyToday: { tracks: number; yes: number; no: number }; onlySwitch: { tracks: number; yes: number; no: number } };
  rounds: Summary[];
}

const SEEDS_KEY = 'crate.lab.seeds.v1';
/** BPM as stored can run to many decimals; one is plenty to read. */
const bpmText = (b: number) => String(Math.round(b * 10) / 10);

function loadCustomSeeds(): string[] {
  try { const raw = localStorage.getItem(SEEDS_KEY); const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 12) : []; } catch { return []; }
}

export const LabPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const headers = { 'x-admin-key': adminKey };
  const [defaults, setDefaults] = useState<string[]>([]);
  const [custom, setCustom] = useState<string[]>(loadCustomSeeds);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<Mode>('cap');
  const [round, setRound] = useState<Round | null>(null);
  const [marks, setMarks] = useState<Record<number, Verdict>>({});
  const [reveal, setReveal] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const loadResults = (m: Mode = mode) => axios.get('/api/admin/lab/results', { headers, params: { mode: m } }).then((r) => setResults(r.data)).catch(() => {});
  useEffect(() => {
    axios.get('/api/admin/lab/seeds', { headers }).then((r) => setDefaults(r.data.seeds ?? [])).catch(() => {});
    return () => { audio.current?.pause(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Totals never mix the two comparisons: changing the comparison clears the lists on screen and loads that comparison's totals.
  useEffect(() => { loadResults(mode); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const chooseMode = (m: Mode) => { if (m === mode) return; audio.current?.pause(); setPlayingId(null); setRound(null); setReveal(null); setMarks({}); setError(null); setAudioNote(null); setResults(null); setMode(m); };

  const stop = () => { audio.current?.pause(); setPlayingId(null); };

  /** One clip at a time. Tapping the one that is playing stops it. */
  const play = (key: string, url: string | null) => {
    if (!url) return;
    setAudioNote(null);
    if (playingId === key) { stop(); return; }
    audio.current?.pause();
    const a = new Audio(url);
    audio.current = a;
    a.onended = () => setPlayingId((p) => (p === key ? null : p));
    a.onerror = () => { setPlayingId((p) => (p === key ? null : p)); setAudioNote("That clip would not play (the preview may have expired and could not be refreshed). Try again, or skip it."); };
    setPlayingId(key);
    a.play().catch(() => { setPlayingId((p) => (p === key ? null : p)); setAudioNote('The browser blocked playback. Tap the play button again.'); });
  };

  const start = async (body: { query?: string; random?: boolean }) => {
    stop(); setBusy(true); setError(null); setReveal(null); setAudioNote(null);
    try {
      const res = await axios.post('/api/admin/lab/round', { ...body, mode }, { headers });
      setRound(res.data.round); setMarks(res.data.marks ?? {});
      if (body.query) {
        const q = body.query.trim();
        if (q && ![...defaults, ...custom].includes(q)) { const next = [q, ...custom].slice(0, 12); setCustom(next); try { localStorage.setItem(SEEDS_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ } }
      }
    } catch (e: any) {
      setRound(null);
      setError(e?.response?.data?.error ?? 'Could not make the lists. Check the password and try again.');
    } finally { setBusy(false); }
  };

  const mark = (trackId: number, verdict: Verdict) => {
    if (!round) return;
    const next = marks[trackId] === verdict ? null : verdict;       // tapping the same one again clears it
    const before = marks;
    setMarks((m) => { const c = { ...m }; if (next === null) delete c[trackId]; else c[trackId] = next; return c; });
    axios.post('/api/admin/lab/mark', { roundId: round.id, trackId, verdict: next }, { headers }).catch(() => { setMarks(before); setError('A mark did not save. Check your connection.'); });
  };

  const pick = async (which: 'left' | 'right' | 'same') => {
    if (!round) return;
    stop();
    try { const r = await axios.post('/api/admin/lab/pick', { roundId: round.id, pick: which }, { headers }); setReveal(r.data.reveal); loadResults(mode); }
    catch { setError('That pick did not save. Check your connection.'); }
  };

  const pct = (n: number, d: number) => (d > 0 ? `${Math.round((100 * n) / d)}%` : '—');

  const row = (c: Card, side: 'left' | 'right') => {
    const key = `${side}-${c.id}`;
    const v = marks[c.id];
    const isPlaying = playingId === key;
    return (
      <div key={key} className="flex items-center gap-2 bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-2">
        <button
          type="button" onClick={() => play(key, c.audioUrl)} disabled={!c.audioUrl}
          aria-label={`${isPlaying ? 'Stop' : 'Play'} ${c.title}`}
          className="relative w-11 h-11 shrink-0 rounded-[3px] overflow-hidden border-[1.5px] border-[#47106B] bg-[#041208] flex items-center justify-center text-white"
        >
          {c.coverUrl ? <img src={c.coverUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-70" referrerPolicy="no-referrer" loading="lazy" /> : <Disc className="w-5 h-5 text-[#A8A8B8]" />}
          <span className="relative bg-black/60 rounded-full p-1">{isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}</span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-bold text-white truncate">{c.title}</div>
          <div className="text-[11px] text-[#A8A8B8] truncate">{c.artist}</div>
          <div className="text-[10px] text-[#A8A8B8]/80 font-mono mt-0.5">
            {bpmText(c.bpm)} BPM{c.key ? ` · ${c.key}` : ''}{c.alsoInOther && <span className="ml-1.5 text-[#c99ee8]">· in both lists</span>}
          </div>
        </div>
        <div className="flex gap-1.5 shrink-0">
          <button type="button" onClick={() => mark(c.id, 'yes')} aria-pressed={v === 'yes'} aria-label={`I would play ${c.title}`} title="Would play after the seed"
            className={`w-9 h-9 rounded-[4px] border-[1.5px] flex items-center justify-center ${v === 'yes' ? 'bg-[#1F6131]/30 border-[#2ebd54] text-[#2ebd54]' : 'border-[#47106B]/60 text-[#A8A8B8] hover:text-white'}`}>
            <Check className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => mark(c.id, 'no')} aria-pressed={v === 'no'} aria-label={`I would not play ${c.title}`} title="Would not play after the seed"
            className={`w-9 h-9 rounded-[4px] border-[1.5px] flex items-center justify-center ${v === 'no' ? 'bg-[#C96470]/20 border-[#C96470] text-[#C96470]' : 'border-[#47106B]/60 text-[#A8A8B8] hover:text-white'}`}>
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  const seedKey = 'seed';
  const marked = (cards: Card[]) => cards.filter((c) => marks[c.id]).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-3">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Listening lab</div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="What to compare">
          {([['cap', 'Cap switch'], ['sound', 'Fingerprints on / off']] as const).map(([m, label]) => (
            <button key={m} type="button" onClick={() => chooseMode(m)} aria-pressed={mode === m}
              className={`h-9 px-3 rounded-[4px] border-[1.5px] text-[11.5px] font-extrabold uppercase tracking-wider ${mode === m ? 'border-[#7424A9] bg-[#7424A9]/30 text-white' : 'border-[#47106B]/60 text-[#A8A8B8] hover:text-white'}`}>{label}</button>
          ))}
        </div>
        <p className="text-[11.5px] text-[#c99ee8] leading-snug">{OTHER[mode].header}</p>
        <p className="text-[12px] text-[#A8A8B8] leading-snug">
          Pick a song from the library. You get two lists, left and right in a random order. Listen, tick <span className="text-[#2ebd54]">✓ would play</span> or <span className="text-[#C96470]">✕ no</span> on each track, then pick the better list. Only then it says which was which.
        </p>
        <form onSubmit={(e) => { e.preventDefault(); if (query.trim()) start({ query: query.trim() }); }} className="flex gap-2">
          <input
            type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Artist - Title (a song already in the library)"
            className="flex-1 min-w-0 h-[38px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3 text-white text-[16px] focus:outline-none focus:border-[#7424A9]"
          />
          <button type="submit" disabled={busy || !query.trim()} className="h-[38px] px-4 bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[11.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center gap-1.5">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Make lists'}
          </button>
          <button type="button" onClick={() => start({ random: true })} disabled={busy} title="A random song from the library" aria-label="Random song"
            className="h-[38px] px-3 border-[1.5px] border-[#47106B] rounded-[4px] text-[#c99ee8] disabled:opacity-50 flex items-center"><Shuffle className="w-4 h-4" /></button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          {[...defaults, ...custom.filter((c) => !defaults.includes(c))].map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => { setQuery(s); start({ query: s }); }}
              className="text-[10.5px] rounded-full px-2.5 py-1 border-[1.5px] border-[#47106B] text-[#c99ee8] hover:bg-[#7424A9]/20 disabled:opacity-50">{s}</button>
          ))}
        </div>
        {error && <div className="text-[12px] text-[#C96470]">{error}</div>}
      </div>

      {round && (
        <>
          <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-3 flex items-center gap-3">
            <button type="button" onClick={() => play(seedKey, round.seed.audioUrl)} disabled={!round.seed.audioUrl} aria-label="Play the seed song"
              className="w-12 h-12 shrink-0 rounded-[3px] border-[1.5px] border-[#7424A9] bg-[#7424A9]/20 flex items-center justify-center text-white disabled:opacity-40">
              {playingId === seedKey ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
            </button>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#c99ee8]">The song you searched</div>
              <div className="text-[14px] font-bold text-white truncate">{round.seed.title}</div>
              <div className="text-[11.5px] text-[#A8A8B8] truncate">{round.seed.artist} · {bpmText(round.seed.bpm)} BPM{round.seed.key ? ` · ${round.seed.key}` : ''}</div>
            </div>
          </div>
          {round.noFingerprint && <div className="text-[12px] text-[#e0b341] bg-[#7a5d12]/20 border-[1.5px] border-[#7a5d12] rounded-[4px] p-3">This song has no fingerprint yet, so the sound order cannot act and both lists are the same. Pick another song.</div>}
          {!round.noFingerprint && round.different === 0 && <div className="text-[12px] text-[#e0b341] bg-[#7a5d12]/20 border-[1.5px] border-[#7a5d12] rounded-[4px] p-3">For this song the two lists are identical, so there is nothing to compare. Pick another song.</div>}
          {audioNote && <div className="text-[12px] text-[#e0b341]">{audioNote}</div>}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(['left', 'right'] as const).map((side) => {
              const cards = side === 'left' ? round.left : round.right;
              const revealedAs = reveal ? (reveal.todayWas === side ? 'TODAY' : OTHER[round.mode].reveal) : null;
              return (
                <div key={side} className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">List {side === 'left' ? '1' : '2'}{revealedAs && <span className="ml-2 text-[#c99ee8]">= {revealedAs}</span>}</span>
                    <span className="text-[10.5px] text-[#A8A8B8]">{marked(cards)} of {cards.length} marked</span>
                  </div>
                  {cards.map((c) => row(c, side))}
                </div>
              );
            })}
          </div>

          <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Which list is better?</div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => pick('left')} className="h-10 px-4 rounded-[4px] border-[1.5px] border-[#7424A9] bg-[#7424A9]/20 text-white text-[12px] font-extrabold uppercase tracking-wider">List 1</button>
              <button type="button" onClick={() => pick('right')} className="h-10 px-4 rounded-[4px] border-[1.5px] border-[#7424A9] bg-[#7424A9]/20 text-white text-[12px] font-extrabold uppercase tracking-wider">List 2</button>
              <button type="button" onClick={() => pick('same')} className="h-10 px-4 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] text-[12px] font-extrabold uppercase tracking-wider">About the same</button>
            </div>
            {reveal && (
              <div className="text-[12.5px] text-white leading-snug" role="status">
                You picked <span className="font-bold text-[#c99ee8]">{reveal.pick === 'same' ? 'about the same' : reveal.pick === 'switch' ? OTHER[round.mode].blurb : "TODAY'S list"}</span>.
                {' '}Tracks only in today's list: {reveal.today.only} ({reveal.today.yes} would play, {reveal.today.no} no). Tracks only in {OTHER[round.mode].only}: {reveal.switch.only} ({reveal.switch.yes} would play, {reveal.switch.no} no).
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => start({ random: true })} className="h-9 px-3 rounded-[4px] border-[1.5px] border-[#2ebd54] bg-[#1F6131]/30 text-white text-[11.5px] font-extrabold uppercase tracking-wider flex items-center gap-1.5"><Shuffle className="w-3.5 h-3.5" />Next random song</button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {results && results.totals.rounds > 0 && (
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">So far</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div><div className="text-[22px] font-black">{results.totals.picked}</div><div className="text-[10px] uppercase tracking-wider text-[#A8A8B8]">Songs judged</div></div>
            <div><div className="text-[22px] font-black text-[#2ebd54]">{results.totals.switchBetter}</div><div className="text-[10px] uppercase tracking-wider text-[#A8A8B8]">{OTHER[mode].better}</div></div>
            <div><div className="text-[22px] font-black text-[#C96470]">{results.totals.todayBetter}</div><div className="text-[10px] uppercase tracking-wider text-[#A8A8B8]">Today better</div></div>
            <div><div className="text-[22px] font-black text-[#A8A8B8]">{results.totals.same}</div><div className="text-[10px] uppercase tracking-wider text-[#A8A8B8]">About the same</div></div>
          </div>
          <div className="text-[12px] text-[#A8A8B8] leading-snug">
            Tracks only in {OTHER[mode].only} that you would play: <span className="text-white font-bold">{results.totals.onlySwitch.yes}</span> of {results.totals.onlySwitch.yes + results.totals.onlySwitch.no} marked ({pct(results.totals.onlySwitch.yes, results.totals.onlySwitch.yes + results.totals.onlySwitch.no)}).
            {' '}Tracks only in today's list that you would play: <span className="text-white font-bold">{results.totals.onlyToday.yes}</span> of {results.totals.onlyToday.yes + results.totals.onlyToday.no} marked ({pct(results.totals.onlyToday.yes, results.totals.onlyToday.yes + results.totals.onlyToday.no)}).
            {' '}Tracks in both lists are left out, because they cannot tell the two apart.
          </div>
          <div className="flex flex-col gap-1 text-[11.5px]">
            {results.rounds.filter((r) => r.pick).slice(0, 12).map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 border-t border-[#47106B]/30 pt-1">
                <span className="truncate text-white">{r.seed}</span>
                <span className="shrink-0 text-[#A8A8B8]">{r.pick === 'same' ? 'same' : r.pick === 'switch' ? `${OTHER[mode].short} better` : 'today better'} · {OTHER[mode].short} {r.switch.yes}✓ {r.switch.no}✕ · today {r.today.yes}✓ {r.today.no}✕</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
