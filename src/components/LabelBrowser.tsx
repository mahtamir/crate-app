import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ChevronRight } from 'lucide-react';
import { StyleTag } from './Tags';
import { cn } from '../lib/utils';
import { filterLabels, type BrowseLabel, type BrowsePayload, type BrowseSort } from '../lib/labelBrowse';

/**
 * The body of the Label Hunting modal when CRATE_LABEL_BROWSER=1. A search box, one row of style chips, and the list: each label shows its styles,
 * home country (when clear) and how many artists Crate holds on it. Tapping a label opens its page. The list draws 60 rows at a time and adds more as
 * the end comes into view, so thousands of labels stay light on a phone.
 */
const PAGE = 60;

export const LabelBrowser: React.FC<{ data: BrowsePayload; onPick: (label: string) => void }> = ({ data, onPick }) => {
  const [query, setQuery] = useState('');
  const [style, setStyle] = useState<string | null>(null);
  const [sort, setSort] = useState<BrowseSort>('artists');
  // Default: only labels whose style is known (the rest are mostly corporate or tiny labels), with a switch. With no styles known at all, show everything.
  const hasStyled = data.styled > 0;
  const [styledOnly, setStyledOnly] = useState(hasStyled);
  const [shown, setShown] = useState(PAGE);
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => filterLabels(data.labels, { query, style, styledOnly, sort }), [data.labels, query, style, styledOnly, sort]);
  useEffect(() => { setShown(PAGE); if (scroller.current) scroller.current.scrollTop = 0; }, [query, style, styledOnly, sort]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setShown((n) => n + PAGE); }, { root: scroller.current, rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [rows.length, shown]);

  const searching = query.trim().length > 0;
  const visible = rows.slice(0, shown);

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="px-4 pt-3 shrink-0">
        <div className="flex items-center gap-2.5 bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-3 py-2.5 focus-within:border-[#2ebd54]">
          <Search className="w-4 h-4 text-[#A8A8B8] shrink-0" />
          <input
            type="text" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search labels"
            aria-label="Search labels"
            className="flex-1 min-w-0 bg-transparent outline-none text-[14px] font-sans text-white placeholder:text-[#6f7f75]"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="text-[#A8A8B8] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
          )}
        </div>

        {data.styleChips.length > 0 && (
          <>
            <div className="mt-3 mb-1.5 text-[10px] font-black uppercase tracking-[0.12em] text-[#A8A8B8]">Filter by style <span className="font-sans font-normal normal-case tracking-normal opacity-70">· tap one to narrow the list</span></div>
            <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-4 px-4" style={{ scrollbarWidth: 'none' }}>
              <Chip on={style === null} onClick={() => setStyle(null)}>All</Chip>
              {data.styleChips.map((c) => (
                <Chip key={c.style} on={style === c.style} onClick={() => setStyle(style === c.style ? null : c.style)}>
                  {c.style}<small className="ml-1.5 font-medium opacity-70 text-[10.5px]">{c.n}</small>
                </Chip>
              ))}
            </div>
          </>
        )}

        <div className="flex items-center justify-between gap-3 py-2.5 text-[11.5px] text-[#A8A8B8]">
          <span aria-live="polite">
            <b className="text-white font-bold tabular-nums">{rows.length.toLocaleString()}</b> {style ? `${style} labels` : searching ? 'matching labels' : styledOnly && hasStyled ? 'labels with a style' : 'labels'}
          </span>
          <label className="flex items-center gap-1.5">
            <span className="sr-only">Sort</span>
            <select
              value={sort} onChange={(e) => setSort(e.target.value as BrowseSort)}
              className="bg-transparent text-[#c99ee8] font-bold text-[11.5px] outline-none cursor-pointer"
            >
              <option value="artists" className="bg-[#041208]">Most artists</option>
              <option value="az" className="bg-[#041208]">A – Z</option>
            </select>
          </label>
        </div>

        {hasStyled && data.styled < data.total && !searching && !style && (
          <button
            type="button" onClick={() => setStyledOnly((v) => !v)} role="switch" aria-checked={styledOnly}
            className="mb-2.5 w-full flex items-center gap-2.5 text-left text-[11.5px] text-[#A8A8B8] cursor-pointer"
          >
            <span className={cn('relative w-8 h-[18px] rounded-full shrink-0 transition-colors', styledOnly ? 'bg-[#2ebd54]' : 'bg-[#47106B]')}>
              <span className={cn('absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all', styledOnly ? 'left-[16px]' : 'left-[2px]')} />
            </span>
            Only labels with a style ({data.styled.toLocaleString()} of {data.total.toLocaleString()})
          </button>
        )}
        {searching && <div className="mb-2.5 text-[10.5px] text-[#A8A8B8]">Searching every label by name or style.</div>}
      </div>

      <div ref={scroller} className="flex-1 overflow-y-auto px-4 pb-4 min-h-0">
        {rows.length === 0 ? (
          <p className="text-[12.5px] text-[#A8A8B8] py-10 text-center">No labels match{searching ? ` "${query.trim()}"` : ''}{style ? ` in ${style}` : ''}.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {visible.map((l) => <Row key={l.label} l={l} onPick={onPick} />)}
            {shown < rows.length && <div ref={sentinel} className="py-3 text-center text-[11px] text-[#A8A8B8]">Loading more…</div>}
          </div>
        )}
      </div>
    </div>
  );
};

const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button
    type="button" onClick={onClick} aria-pressed={on}
    className={cn(
      'shrink-0 whitespace-nowrap rounded-full border-[1.5px] px-3.5 py-1.5 text-[12px] font-bold cursor-pointer transition-colors',
      on ? 'bg-[#2ebd54] border-[#2ebd54] text-[#041208]' : 'border-[#47106B] text-[#c99ee8] hover:border-[#7424A9]',
    )}
  >{children}</button>
);

const Row: React.FC<{ l: BrowseLabel; onPick: (label: string) => void }> = ({ l, onPick }) => (
  <button
    type="button" onClick={() => onPick(l.label)}
    className="w-full text-left rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] hover:border-[#1F6131] hover:bg-[#1F6131]/10 px-3.5 py-3 flex items-center gap-3 transition-colors cursor-pointer"
  >
    <span className="flex-1 min-w-0">
      <span className="block text-[14.5px] font-sans font-bold text-white leading-snug break-words">{l.label}</span>
      {l.styles.length > 0 && (
        <span className="mt-1.5 flex flex-wrap gap-1.5">
          {l.styles.map((s) => <StyleTag key={s} size="sm">{s}</StyleTag>)}
        </span>
      )}
      {l.country && <span className="mt-1.5 block text-[11px] text-[#A8A8B8]">{l.country}</span>}
    </span>
    <span className="shrink-0 text-right">
      <span className="block text-[20px] font-sans font-extrabold leading-none text-white tabular-nums">{l.artists.toLocaleString()}</span>
      <span className="text-[10px] text-[#A8A8B8]">{l.artists === 1 ? 'artist' : 'artists'}</span>
    </span>
    <ChevronRight className="w-4 h-4 shrink-0 text-[#2ebd54]" aria-hidden="true" />
  </button>
);
