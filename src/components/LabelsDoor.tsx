import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Tag, X, ChevronRight } from 'lucide-react';
import { openLabelPage } from '../lib/browse';
import { LabelBrowser } from './LabelBrowser';
import type { BrowsePayload } from '../lib/labelBrowse';

/** CRATE_NEW_HOME only. A door into a simple "browse every label" list, deepest (most distinct
 *  artists) first - the same quality test AUDIT-RESULTS.md used to pick which labels are real entry
 *  points, not self-releases. Tapping one opens the label page that already exists (openLabelPage). */
export const LabelsDoor: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [labels, setLabels] = useState<{ label: string; tracks: number; artists: number }[] | null>(null);
  // CRATE_LABEL_BROWSER=1 makes /api/labels answer with the whole list (styles, country, artist counts); without it the answer has no `browser` field and the old list is drawn.
  const [browser, setBrowser] = useState<BrowsePayload | null>(null);

  useEffect(() => {
    if (open && labels === null) {
      axios.get('/api/labels').then((res) => { if (res.data?.browser === true) setBrowser(res.data as BrowsePayload); setLabels(res.data?.labels ?? []); }).catch(() => setLabels([]));
    }
  }, [open, labels]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-home="labels"
        className="w-full rounded-[4px] border-[1.5px] border-[#47106B] p-3.5 flex items-center justify-between cursor-pointer hover:border-[#7424A9] transition-colors"
      >
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-[#9b39df]" />
          <span className="text-[13.5px] comfort:text-[14px] font-sans font-bold text-white">Label Hunting</span>
        </div>
        <ChevronRight className="w-4 h-4 text-[#A8A8B8]" />
      </button>

      {open && (
        <div className="fixed inset-0 z-[55] flex justify-center bg-black/70" onClick={() => setOpen(false)}>
          <div
            className="w-full max-w-[390px] md:max-w-[680px] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] mt-auto"
            onClick={(e) => e.stopPropagation()}
            style={{ maxHeight: browser ? '90dvh' : '80dvh', height: browser ? '90dvh' : undefined, borderTopLeftRadius: 8, borderTopRightRadius: 8 }}
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b-[1.5px] border-[#47106B]/40 shrink-0">
              {browser ? (
                <span>
                  <span className="block text-[13px] comfort:text-[14px] font-black uppercase">Label Hunting</span>
                  <span className="block text-[11px] comfort:text-[12px] text-[#A8A8B8]">{browser.total.toLocaleString()} labels in Crate</span>
                </span>
              ) : (
                <span className="text-[13px] comfort:text-[14px] font-black uppercase">Labels</span>
              )}
              <button type="button" onClick={() => setOpen(false)} className="w-7 h-7 comfort:w-10 comfort:h-10 flex items-center justify-center text-[#A8A8B8] hover:text-white" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            {browser ? (
              <LabelBrowser data={browser} onPick={(name) => { openLabelPage(name); setOpen(false); }} />
            ) : (
            <div className="flex-1 overflow-y-auto px-4 py-3">
              {labels === null ? (
                <p className="text-[12px] comfort:text-[13px] text-[#A8A8B8] py-6 text-center font-sans">Loading…</p>
              ) : labels.length === 0 ? (
                <p className="text-[12px] comfort:text-[13px] text-[#A8A8B8] py-6 text-center font-sans">No labels deep enough to browse yet.</p>
              ) : (
                <div className="flex flex-col gap-1.5 pb-4">
                  {labels.map((l) => (
                    <button
                      key={l.label}
                      type="button"
                      onClick={() => { openLabelPage(l.label); setOpen(false); }}
                      className="p-2.5 comfort:min-h-[44px] rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 text-left transition-colors cursor-pointer flex items-center justify-between"
                    >
                      <span className="text-[12.5px] comfort:text-[13px] font-sans font-bold text-white truncate">{l.label}</span>
                      <span className="text-[10px] comfort:text-[11.5px] font-mono text-[#A8A8B8] shrink-0 ml-2">{l.artists} artists</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
