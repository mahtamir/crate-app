import React from 'react';
import type { Track, SeedTrackData } from '../types';
import { cn } from '../lib/utils';
import { keyRelation, pitchGap, TONE_DOT, TONE_TEXT } from '../lib/mix';

/**
 * The sound panel on every track's own page: tempo, key, and bars for energy, danceability and mood. The same panel wherever the track was
 * opened from. When the track is a match for the searched track (`against`), it also says how the two mix: the tempo gap (what the pitch fader
 * has to move), how the keys relate on the Camelot wheel, and a white tick on each bar for where your track sits. With no searched track
 * (`against` null) all of that is left out and nothing about "yours" is shown. Display only; ranking is untouched.
 */

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** One bar: the match's value as the fill, the searched track's value as a thin white marker. */
const Bar: React.FC<{ label: string; value: number | undefined; yours: number | undefined }> = ({ label, value, yours }) => {
  if (typeof value !== 'number') return null;
  return (
    <div className="flex items-center gap-3 comfort:flex-wrap comfort:gap-y-1.5">
      <span className="w-[84px] comfort:w-auto comfort:flex-1 shrink-0 text-[10px] comfort:text-[11.5px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">{label}</span>
      <div className="relative flex-1 comfort:flex-none comfort:basis-full comfort:order-last h-1.5 comfort:h-2 rounded-full bg-[#041208]" role="img" aria-label={`${label} ${pct(value)}${typeof yours === 'number' ? `, yours ${pct(yours)}` : ''}`}>
        <div className="absolute inset-y-0 left-0 rounded-full bg-[#7424A9]" style={{ width: `${Math.max(2, value * 100)}%` }} />
        {typeof yours === 'number' && <div className="absolute -top-[3px] h-3 w-[2px] rounded-full bg-white" style={{ left: `calc(${yours * 100}% - 1px)` }} />}
      </div>
      <span className="w-[74px] comfort:w-auto shrink-0 text-right text-[12px] comfort:text-[13px] font-sans tabular-nums">
        <span className="font-black text-white">{pct(value)}</span>
        {typeof yours === 'number' && <span className="ml-1 text-[10px] comfort:text-[11.5px] text-[#A8A8B8]">/ {pct(yours)}</span>}
      </span>
    </div>
  );
};

export const MixPanel: React.FC<{ track: Track; against?: SeedTrackData | null }> = ({ track, against = null }) => {
  const gap = against ? pitchGap(against.bpm, track.bpm, track.tempo_relation) : null;
  const rel = against ? keyRelation(against.key, track.key) : null;
  const timeNote = track.tempo_relation === 'half' ? '½ time' : track.tempo_relation === 'double' ? '2× time' : null;
  return (
    <div className="w-full mt-3 mb-2.5 rounded-[4px] border-[1.5px] border-[#47106B] bg-[#1a1a2e] p-3">
      {against && (
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[9px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">With your track</span>
          <span className="min-w-0 truncate text-[10.5px] comfort:text-[11.5px] text-[#A8A8B8] font-sans" title={`${against.artist} - ${against.title}`}>{against.title}</span>
        </div>
      )}

      <div className={cn('grid grid-cols-2 gap-3', against && 'mt-2.5')}>
        <div className="min-w-0">
          <div className="text-[9px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">Tempo</div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[22px] font-black leading-tight text-white tabular-nums font-sans">{track.bpm}</span>
            <span className="text-[11px] comfort:text-[12px] text-[#A8A8B8] font-sans">BPM</span>
            {timeNote && <span className="text-[9px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#c99ee8]">{timeNote}</span>}
          </div>
          {gap && (
            <>
              <div className="text-[11.5px] comfort:text-[12px] font-sans text-white/90">{gap.pct === 0 ? 'Same tempo as yours' : `${gap.text} than yours`}</div>
              <div className="text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8]">{gap.pct === 0 ? 'Beatmatch as it is' : `${gap.adjust} to match`}</div>
            </>
          )}
        </div>
        <div className="min-w-0">
          <div className="text-[9px] comfort:text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] font-sans">Key</div>
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-[22px] font-black leading-tight text-white font-sans">{track.key ?? '—'}</span>
            {track.key_name && <span className="min-w-0 truncate text-[11px] comfort:text-[12px] text-[#A8A8B8] font-sans">{track.key_name}</span>}
          </div>
          {rel && (
            <>
              <div className={cn('flex items-center gap-1.5 text-[11.5px] comfort:text-[12px] font-sans font-bold', TONE_TEXT[rel.tone])}>
                <span className={cn('inline-block w-1.5 h-1.5 rounded-full shrink-0', TONE_DOT[rel.tone])} aria-hidden="true" />
                <span className="min-w-0 truncate">{rel.label}</span>
              </div>
              <div className="text-[10.5px] comfort:text-[11.5px] font-sans text-[#A8A8B8]">{rel.tone === 'good' ? 'Mixes well with yours' : rel.tone === 'ok' ? 'Works, but riskier' : 'Clashes with yours'}</div>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2.5">
        <Bar label="Energy" value={track.energy} yours={against?.energy} />
        <Bar label="Danceability" value={track.danceability} yours={against?.danceability} />
        <Bar label="Mood" value={track.valence} yours={against?.valence} />
      </div>
      <p className="mt-2.5 text-[10px] comfort:text-[11.5px] text-[#A8A8B8]/80 font-sans">{against ? 'The white tick is where your track sits. ' : ''}Mood runs from dark to bright.</p>
    </div>
  );
};
