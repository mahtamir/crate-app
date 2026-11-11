import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Download, Loader2 } from 'lucide-react';

/**
 * Growth (admin only): who is active, whether people come back, how people join, a weekly table.
 * Everything here leaves out the devices you marked as test devices. Definitions are written under each table
 * so any number can be checked against them. See engine/insights.ts.
 */

interface Cell { active: number; mature: number }
interface Retention { rows: { cohort: string; people: number; weeks: (Cell | null)[] }[]; overall: (Cell | null)[]; weeks: number }
interface Week { from: string; to: string; activePeople: number; newPeople: number; searchesRaw: number; searchesDistinct: number; plays: number; savesNet: number; copies: number; spotifyExits: number }
interface Data {
  asOf: string; counted: number; internalCount: number;
  notes: { firstEventAt: string | null; joinedBeforeFirstEvent: number; neverHadAnEvent: number };
  headline: { activeThisWeek: number; activeLastWeek: number; joinedThisWeek: number; power: number; casual: number; dormant: number; neverStarted: number; newlyJoined: number };
  series: Week[]; retention: Retention;
  activation: { within24h: { n: number; of: number }; within7d: { n: number; of: number }; neverSearched: number; medianHoursToFirstSearch: number | null };
  success: { searches: number; succeeded: number; days: number };
  invites: { rows: { inviter: string; created: number; redeemed: number; stillActive: number }[]; redeemedByYourCodes: number; redeemedByReferral: number; referralShare: number | null };
  devices: { id: string; name: string; joined: string; lastSeen: string; internal: boolean }[];
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((100 * n) / d) : null);
const day = (iso: string) => iso.slice(0, 10);

const Tile: React.FC<{ value: string; label: string; sub?: string; tone?: string }> = ({ value, label, sub, tone }) => (
  <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
    <div className={`text-[24px] font-black ${tone ?? ''}`}>{value}</div>
    <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">{label}</div>
    {sub && <div className="text-[10.5px] text-[#A8A8B8] mt-1 leading-snug">{sub}</div>}
  </div>
);

/** Green when most people came back, red when few did; empty when that week is not over for anyone yet. */
function cellStyle(c: Cell | null): React.CSSProperties {
  if (!c) return {};
  const p = c.mature ? c.active / c.mature : 0;
  return { backgroundColor: `rgba(46, 189, 84, ${0.08 + 0.4 * p})` };
}

export const GrowthPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const headers = { 'x-admin-key': adminKey };
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = () => axios.get('/api/admin/insights', { headers }).then((r) => { setData(r.data); setError(null); }).catch(() => setError('Could not load the numbers. Check the password.'));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const toggleInternal = async (id: string, on: boolean) => {
    setBusyId(id);
    try { await axios.post('/api/admin/internal', { deviceId: id, on }, { headers }); await load(); }
    catch { setError('That did not save. Try again.'); }
    finally { setBusyId(null); }
  };

  const download = async () => {
    try {
      const r = await axios.get('/api/admin/numbers.csv', { headers, responseType: 'blob' });
      const url = URL.createObjectURL(r.data); const a = document.createElement('a');
      a.href = url; a.download = 'crate-weekly-numbers.csv'; a.click(); URL.revokeObjectURL(url);
    } catch { setError('The download did not work. Try again.'); }
  };

  if (error && !data) return <div className="text-[13px] text-[#C96470]">{error}</div>;
  if (!data) return <div className="flex items-center justify-center py-16 text-[#A8A8B8]"><Loader2 className="w-5 h-5 animate-spin" /></div>;

  const h = data.headline, o = data.retention.overall;
  const w1 = o[1], w4 = o[4];
  const diff = h.activeThisWeek - h.activeLastWeek;

  return (
    <div className="flex flex-col gap-5">
      {error && <div className="text-[12px] text-[#C96470]">{error}</div>}
      <div className="text-[11.5px] text-[#A8A8B8] leading-snug">
        As of {data.asOf.slice(0, 16).replace('T', ' ')} UTC. <span className="text-white font-bold">{data.counted} people</span> counted
        {data.internalCount > 0 ? `, ${data.internalCount} test device${data.internalCount === 1 ? '' : 's'} left out` : ' (no test devices marked yet - mark yours at the bottom)'}.
        {' '}"Active" always means they ran a <span className="text-white">search</span>. Opening the app does not count.
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <Tile value={String(h.activeThisWeek)} label="Searched this week" tone="text-[#2ebd54]" sub={`${diff > 0 ? '+' : diff < 0 ? '−' : ''}${Math.abs(diff)} vs the 7 days before`} />
        <Tile value={String(h.joinedThisWeek)} label="Joined this week" />
        <Tile value={String(h.power)} label="Power users" sub="Searched in 3 or 4 of the last 4 weeks" tone="text-[#c99ee8]" />
        <Tile value={w1 ? `${pct(w1.active, w1.mature)}%` : '—'} label="Came back in week 2" sub={w1 ? `${w1.active} of ${w1.mature} people whose first 2 weeks are over` : 'No one has finished 2 weeks yet'} />
        <Tile value={w4 ? `${pct(w4.active, w4.mature)}%` : '—'} label="Still here in week 5" sub={w4 ? `${w4.active} of ${w4.mature} people` : 'No one has finished 5 weeks yet'} />
        <Tile value={data.activation.within24h.of ? `${data.activation.within24h.n} of ${data.activation.within24h.of}` : '—'} label="Searched on day 1" sub={data.activation.medianHoursToFirstSearch !== null ? `Median ${data.activation.medianHoursToFirstSearch} hours to a first search` : undefined} />
        <Tile value={data.success.searches ? `${pct(data.success.succeeded, data.success.searches)}%` : '—'} label="Searches that led to something" sub={`${data.success.succeeded} of ${data.success.searches} searches in ${data.success.days} days were followed by a play, save, copy or Spotify tap within 15 minutes (an estimate)`} />
        <Tile value={`${h.casual} / ${h.dormant} / ${h.neverStarted}`} label="Casual / lapsed / never started" sub={h.newlyJoined ? `${h.newlyJoined} joined in the last 3 days` : undefined} />
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Do people come back? (by the week they joined)</div>
        <div className="overflow-x-auto bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px]">
          <table className="w-full text-[11.5px] tabular-nums">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-[#A8A8B8]">
                <th className="text-left px-3 py-2">Joined week of</th><th className="px-2 py-2">People</th>
                {Array.from({ length: data.retention.weeks }, (_, k) => <th key={k} className="px-2 py-2">Wk {k + 1}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-[#47106B]/40 font-bold">
                <td className="text-left px-3 py-2">All together</td><td className="text-center px-2 py-2">{data.counted}</td>
                {o.map((c, k) => <td key={k} className="text-center px-2 py-2" style={cellStyle(c)}>{c ? <>{c.active}/{c.mature}<div className="text-[9.5px] font-normal text-[#A8A8B8]">{pct(c.active, c.mature)}%</div></> : <span className="text-[#A8A8B8]/50">–</span>}</td>)}
              </tr>
              {data.retention.rows.map((r) => (
                <tr key={r.cohort} className="border-t border-[#47106B]/20">
                  <td className="text-left px-3 py-2">{r.cohort}</td><td className="text-center px-2 py-2">{r.people}</td>
                  {r.weeks.map((c, k) => <td key={k} className="text-center px-2 py-2" style={cellStyle(c)}>{c ? <>{c.active}/{c.mature}<div className="text-[9.5px] text-[#A8A8B8]">{pct(c.active, c.mature)}%</div></> : <span className="text-[#A8A8B8]/50">–</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="text-[10.5px] text-[#A8A8B8] leading-snug">
          How to read it: <span className="text-white">Wk 1</span> is a person's first 7 days after joining, <span className="text-white">Wk 2</span> the next 7, and so on, each counted from THEIR OWN join day. A cell shows how many of the people whose week is already over ran at least one search in it: "3/4" means 3 of 4.
          A dash means nobody's week is over yet. With groups this small, look at the counts before the percent.
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Week by week (last 8 weeks, newest first)</div>
          <button type="button" onClick={download} className="h-8 px-3 rounded-[4px] border-[1.5px] border-[#47106B] text-[#c99ee8] text-[10.5px] font-extrabold uppercase tracking-wider flex items-center gap-1.5"><Download className="w-3.5 h-3.5" />Download 26 weeks (CSV)</button>
        </div>
        <div className="overflow-x-auto bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px]">
          <table className="w-full text-[11.5px] tabular-nums">
            <thead><tr className="text-[10px] uppercase tracking-wider text-[#A8A8B8]">
              <th className="text-left px-3 py-2">Week</th><th className="px-2 py-2">People who searched</th><th className="px-2 py-2">Joined</th><th className="px-2 py-2">Searches</th><th className="px-2 py-2">Plays</th><th className="px-2 py-2">Saves</th><th className="px-2 py-2">Copies</th><th className="px-2 py-2">Spotify</th>
            </tr></thead>
            <tbody>
              {data.series.slice(0, 8).map((w) => (
                <tr key={w.from} className="border-t border-[#47106B]/20 text-center">
                  <td className="text-left px-3 py-2">{w.from.slice(5)} to {w.to.slice(5)}</td><td className="px-2 py-2 font-bold">{w.activePeople}</td><td className="px-2 py-2">{w.newPeople}</td>
                  <td className="px-2 py-2" title={`${w.searchesRaw} raw events`}>{w.searchesDistinct}</td><td className="px-2 py-2">{w.plays}</td><td className="px-2 py-2">{w.savesNet}</td><td className="px-2 py-2">{w.copies}</td><td className="px-2 py-2">{w.spotifyExits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="text-[10.5px] text-[#A8A8B8] leading-snug">
          "Searches" collapses repeats: the app logs every "dig deeper" page and follow-up tap too, so the same query from one person within 10 minutes counts once (hover a number to see the raw count). Saves are net of un-saves. Weeks are the 7 days ending now, not calendar weeks.
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">How people join</div>
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-2">
          <div className="text-[12.5px] text-white">
            {data.invites.referralShare === null ? 'No one has joined yet.' : <><span className="font-bold text-[#c99ee8]">{Math.round(data.invites.referralShare * 100)}%</span> of people joined through a friend's invite ({data.invites.redeemedByReferral} of {data.invites.redeemedByReferral + data.invites.redeemedByYourCodes}); the rest through codes you handed out.</>}
          </div>
          {data.invites.rows.length > 0 ? (
            <table className="w-full text-[11.5px] tabular-nums">
              <thead><tr className="text-[10px] uppercase tracking-wider text-[#A8A8B8]"><th className="text-left py-1">Who invited</th><th>Sent</th><th>Joined</th><th>Still searching (14 days)</th></tr></thead>
              <tbody>{data.invites.rows.map((r) => <tr key={r.inviter} className="border-t border-[#47106B]/20 text-center"><td className="text-left py-1.5">{r.inviter}</td><td>{r.created}</td><td>{r.redeemed}</td><td>{r.stillActive}</td></tr>)}</tbody>
            </table>
          ) : <div className="text-[11.5px] text-[#A8A8B8]">Nobody has sent a friend invite yet.</div>}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Check the data before you quote it</div>
        <ul className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 text-[11.5px] text-[#A8A8B8] leading-snug list-disc pl-8 flex flex-col gap-1">
          <li>The first recorded activity is {data.notes.firstEventAt ? day(data.notes.firstEventAt) : 'none yet'}. {data.notes.joinedBeforeFirstEvent > 0 ? <span className="text-[#e0b341]">{data.notes.joinedBeforeFirstEvent} people joined more than a day before that, so their early days may be missing.</span> : 'No one joined more than a day before it.'}</li>
          <li>{data.notes.neverHadAnEvent} {data.notes.neverHadAnEvent === 1 ? 'person has' : 'people have'} no recorded activity at all.</li>
          <li>Deleting a tester in the Testers tab also deletes their history, so they vanish from every number here.</li>
          <li>Time spent is not here on purpose: the app does not record how long anyone stays.</li>
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Test devices (left out of every number on this tab and the Outreach tab)</div>
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-3 flex flex-col gap-1.5">
          <div className="text-[11px] text-[#A8A8B8] leading-snug">Mark your own device, and any device you used to test. Nothing is deleted; unmark any time.</div>
          {data.devices.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 border-t border-[#47106B]/20 pt-1.5">
              <div className="min-w-0 text-[12px]"><span className={d.internal ? 'text-[#A8A8B8] line-through' : 'text-white'}>{d.name}</span><span className="text-[10.5px] text-[#A8A8B8] ml-2">joined {day(d.joined)}</span></div>
              <button type="button" disabled={busyId === d.id} onClick={() => toggleInternal(d.id, !d.internal)}
                className={`shrink-0 h-7 px-2.5 rounded-[4px] border-[1.5px] text-[10px] font-extrabold uppercase tracking-wider disabled:opacity-50 ${d.internal ? 'border-[#C96470] text-[#C96470]' : 'border-[#47106B] text-[#A8A8B8] hover:text-white'}`}>
                {d.internal ? 'Test device - unmark' : 'Mark as test'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
