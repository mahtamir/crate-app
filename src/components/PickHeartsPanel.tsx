import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { KitHeart, KitHeartFilled } from './KitIcons';

interface PickHeartsReport {
  pick: { itemId: string; label: string; setAt: string } | null;
  count: number;
  now: { name: string; at: string }[];
  history: { kind: 'heart' | 'unheart'; name: string; at: string; track: string }[];
}

const when = (iso: string) =>
  new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Feedback tab, top: who has hearted Mahta's pick. The card is the real count right now with the names, newest first;
 * the history under it keeps every heart and un-heart (from the day this shipped), so a heart that was taken back is still on record,
 * and so is every earlier pick. Reads /api/admin/pick-hearts (engine/pickHearts.ts).
 */
export const PickHeartsPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const [report, setReport] = useState<PickHeartsReport | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    axios
      .get('/api/admin/pick-hearts', { headers: { 'x-admin-key': adminKey } })
      .then((res) => setReport(res.data))
      .catch(() => setReport(null));
  }, [adminKey]);

  if (!report) return null;
  const { pick, count, now, history } = report;
  const shown = showAll ? history : history.slice(0, 8);

  return (
    <div className="flex flex-col gap-2" data-admin="pick-hearts">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Your pick</div>

      <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-3">
        {pick ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-white truncate">{pick.label}</div>
                <div className="text-[10.5px] text-[#A8A8B8]">set {when(pick.setAt)}</div>
              </div>
              <div className="shrink-0 flex items-center gap-1.5 text-crate-pink">
                <KitHeartFilled className="w-5 h-5" />
                <span data-admin="pick-hearts-count" className="text-[26px] leading-none font-black tabular-nums text-white">{count}</span>
              </div>
            </div>
            {now.length === 0 ? (
              <div className="text-[11.5px] text-[#A8A8B8]">No hearts on it yet.</div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {now.map((n, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 text-[12px]">
                    <span className="font-bold text-[#c99ee8] truncate">{n.name}</span>
                    <span className="shrink-0 text-[10.5px] text-[#A8A8B8]">{when(n.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="text-[11.5px] text-[#A8A8B8]">No pick is up right now.</div>
        )}

        <div className="border-t-[1.5px] border-[#47106B]/50 pt-3 flex flex-col gap-1.5">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">History</div>
          {history.length === 0 ? (
            <div className="text-[11.5px] text-[#A8A8B8]">Every heart and un-heart from now on will be listed here.</div>
          ) : (
            <>
              {shown.map((h, i) => (
                <div key={i} className="flex items-start justify-between gap-3 text-[11.5px]">
                  <div className="min-w-0 flex items-start gap-1.5">
                    {h.kind === 'heart'
                      ? <KitHeartFilled className="w-3.5 h-3.5 mt-px shrink-0 text-crate-pink" />
                      : <KitHeart className="w-3.5 h-3.5 mt-px shrink-0 text-[#A8A8B8]" />}
                    <div className="min-w-0">
                      <div className="truncate">
                        <span className="font-bold text-[#c99ee8]">{h.name}</span>
                        <span className="text-[#A8A8B8]">{h.kind === 'heart' ? ' hearted' : ' took the heart back'}</span>
                      </div>
                      <div className="truncate text-[10.5px] text-[#A8A8B8]">{h.track}</div>
                    </div>
                  </div>
                  <span className="shrink-0 text-[10.5px] text-[#A8A8B8]">{when(h.at)}</span>
                </div>
              ))}
              {history.length > 8 && (
                <button type="button" onClick={() => setShowAll((v) => !v)} className="self-start mt-1 text-[11px] font-bold text-[#A8A8B8] hover:text-white underline decoration-dotted cursor-pointer">
                  {showAll ? 'Show fewer' : `Show all ${history.length}`}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
