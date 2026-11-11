import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Copy, Check, Loader2 } from 'lucide-react';

/**
 * Outreach (admin only): who to talk to, and a place for your notes. The groups are worked out from each person's
 * searches (see engine/insights.ts). This stores NO phone numbers or emails - keep those in your phone; a name here is
 * only the name the person signed up with. Test devices marked on the Growth tab are not listed.
 */

interface Row { id: string; name: string; segment: Segment; joined: string; lastSearch: string | null; searchesLast28Days: number; stage: string; lastContacted: string; wouldPay: string; note: string; quote: string }
type Segment = 'power' | 'casual' | 'dormant' | 'never started' | 'new';
interface Payload { rows: Row[]; stages: string[]; wouldPay: string[] }

const GROUPS: { key: Segment; title: string; who: string; goal: string; message: string }[] = [
  { key: 'power', title: 'Power users', who: 'Searched in 3 or 4 of the last 4 weeks.', goal: 'A 15-minute chat, and ask them to invite a friend like them.',
    message: "Hey! You're one of my most active people on Crate and I want to understand why. Can I ask you 5 quick questions? 15 min, whenever suits you." },
  { key: 'casual', title: 'Casual', who: 'Searched in the last 2 weeks, but not every week.', goal: 'Find out what stops them coming back more.',
    message: "Hey, quick one: what's the last thing you searched on Crate, and did it find you anything good?" },
  { key: 'dormant', title: 'Lapsed', who: 'Used Crate before, nothing for 2+ weeks.', goal: 'Find out what went wrong.',
    message: "Hey, I noticed you haven't been on Crate lately. No pressure. What stopped you? One honest sentence helps me a lot." },
  { key: 'never started', title: 'Never started', who: 'Joined 3+ days ago and never ran a search.', goal: 'Fix the first minute.',
    message: "Hey, did the invite work OK? Was anything confusing? I'll fix it." },
  { key: 'new', title: 'New (last 3 days)', who: 'Joined recently, no search yet. Give them time.', goal: 'A short welcome and one tip.',
    message: "Welcome to Crate! Tip: search a song you love and see what comes back. Tell me what you think." },
];

const INTERVIEW = [
  'When did you last use Crate? What were you trying to do?',
  'What did you do with the results?',
  "What's annoying or missing?",
  'What do you use instead today?',
  'Who else would love this?',
  'Later, not first: if it cost something, what would feel fair? Would you pay?',
];

function ago(iso: string | null): string {
  if (!iso) return 'never';
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}

const field = 'h-8 bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-2 text-white text-[12px] focus:outline-none focus:border-[#7424A9]';

export const OutreachPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const headers = { 'x-admin-key': adminKey };
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    axios.get('/api/admin/outreach', { headers }).then((r) => setData(r.data)).catch(() => setError('Could not load. Check the password.'));
    return () => { if (timer.current) window.clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = (id: string, patch: Partial<Pick<Row, 'stage' | 'lastContacted' | 'wouldPay' | 'note' | 'quote'>>) => {
    setData((d) => d && { ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
    axios.post('/api/admin/outreach', { deviceId: id, ...patch }, { headers })
      .then(() => { setSaved(id); if (timer.current) window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setSaved(null), 1500); setError(null); })
      .catch((e) => setError(e?.response?.data?.error ?? 'That did not save. Try again.'));
  };

  const edit = (id: string, key: 'note' | 'quote', value: string) => setData((d) => d && { ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, [key]: value } : r)) });

  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); window.setTimeout(() => setCopied(null), 1500); } catch { setError('Copy did not work in this browser. Select the text and copy it by hand.'); }
  };

  if (error && !data) return <div className="text-[13px] text-[#C96470]">{error}</div>;
  if (!data) return <div className="flex items-center justify-center py-16 text-[#A8A8B8]"><Loader2 className="w-5 h-5 animate-spin" /></div>;

  const contacted = data.rows.filter((r) => r.stage !== 'not contacted').length;
  const replied = data.rows.filter((r) => ['replied', 'interviewed'].includes(r.stage)).length;
  const payYes = data.rows.filter((r) => r.wouldPay === 'yes').length, payMaybe = data.rows.filter((r) => r.wouldPay === 'maybe').length, payNo = data.rows.filter((r) => r.wouldPay === 'no').length;

  return (
    <div className="flex flex-col gap-5">
      <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">How to use this</div>
        <ul className="text-[12px] text-[#A8A8B8] leading-snug list-disc pl-5 flex flex-col gap-1">
          <li>Start with <span className="text-white">Power users</span>: ask for a 15-minute chat. Then <span className="text-white">Lapsed</span> and <span className="text-white">Never started</span>: they tell you what is broken.</li>
          <li>One message per person every 2 weeks at most, unless they reply. If anyone says stop, stop. Ask before quoting anyone in a pitch.</li>
          <li>Send from your phone (you have their numbers). Keep numbers in your phone: nothing here stores a number or an email.</li>
          <li>After you message someone, set their stage and the date. After a chat, add a note and their best quote.</li>
        </ul>
        <div className="text-[12px] text-white">So far: <span className="font-bold">{contacted}</span> of {data.rows.length} contacted, <span className="font-bold">{replied}</span> replied or talked. Would pay: <span className="text-[#2ebd54] font-bold">{payYes} yes</span>, {payMaybe} maybe, {payNo} no.</div>
        <details className="text-[12px] text-[#A8A8B8]">
          <summary className="cursor-pointer text-[#c99ee8]">The 15-minute chat: 6 questions (ask, then mostly listen)</summary>
          <ol className="list-decimal pl-5 mt-1.5 flex flex-col gap-0.5">{INTERVIEW.map((q) => <li key={q}>{q}</li>)}</ol>
        </details>
        {error && <div className="text-[12px] text-[#C96470]">{error}</div>}
      </div>

      {GROUPS.map((g) => {
        const rows = data.rows.filter((r) => r.segment === g.key);
        return (
          <div key={g.key} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">{g.title} <span className="text-white">({rows.length})</span></div>
              <div className="text-[10.5px] text-[#A8A8B8]">{g.who}</div>
            </div>
            <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-3 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#c99ee8]">Goal: {g.goal}</div>
                  <div className="text-[12px] text-white leading-snug mt-1">"{g.message}"</div>
                </div>
                <button type="button" onClick={() => copy(g.key, g.message)} className="shrink-0 h-8 px-2.5 rounded-[4px] border-[1.5px] border-[#47106B] text-[#c99ee8] text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                  {copied === g.key ? <><Check className="w-3.5 h-3.5" />Copied</> : <><Copy className="w-3.5 h-3.5" />Copy</>}
                </button>
              </div>
              {rows.length === 0 && <div className="text-[11.5px] text-[#A8A8B8] border-t border-[#47106B]/30 pt-2">Nobody in this group right now.</div>}
              {rows.map((r) => (
                <div key={r.id} className="border-t border-[#47106B]/30 pt-2 flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-[13px] font-bold text-white truncate">{r.name}{saved === r.id && <span className="ml-2 text-[10px] font-normal text-[#2ebd54]">saved</span>}</div>
                    <div className="text-[10.5px] text-[#A8A8B8] shrink-0">last search {ago(r.lastSearch)} · {r.searchesLast28Days} in 28 days · joined {r.joined.slice(0, 10)}</div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    <select aria-label={`Stage for ${r.name}`} className={field} value={r.stage} onChange={(e) => save(r.id, { stage: e.target.value })}>
                      {data.stages.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <input aria-label={`Last contacted for ${r.name}`} type="date" className={field} value={r.lastContacted} onChange={(e) => save(r.id, { lastContacted: e.target.value })} />
                    <select aria-label={`Would pay, ${r.name}`} className={`${field} col-span-2 sm:col-span-2`} value={r.wouldPay} onChange={(e) => save(r.id, { wouldPay: e.target.value })}>
                      <option value="">would pay? (not asked)</option><option value="yes">would pay: yes</option><option value="maybe">would pay: maybe</option><option value="no">would pay: no</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <input aria-label={`Note for ${r.name}`} type="text" maxLength={500} placeholder="Note" className={field} value={r.note} onChange={(e) => edit(r.id, 'note', e.target.value)} onBlur={(e) => save(r.id, { note: e.target.value })} />
                    <input aria-label={`Best quote from ${r.name}`} type="text" maxLength={500} placeholder="Best quote (ask before using it)" className={field} value={r.quote} onChange={(e) => edit(r.id, 'quote', e.target.value)} onBlur={(e) => save(r.id, { quote: e.target.value })} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};
