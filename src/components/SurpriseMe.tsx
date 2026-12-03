import React, { useState } from 'react';
import axios from 'axios';
import { Sparkles, Shuffle } from 'lucide-react';
import { currentDeviceId } from '../lib/savedPush';
import { TrackCard } from './TrackCard';
import type { Track } from '../types';

const SURPRISE_QUERY = 'Surprise Me';

interface SurpriseMeProps {
  playingTrackId: string | null;
  loadingTrackId: string | null;
  auditionPhase: 'intro' | 'drop' | 'outro' | null;
  auditionProgress: number;
  onToggleAudition: (track: Track) => void;
  onOpenFullScreen: (track: Track) => void;
  onSeekTrack?: (track: Track, ratio: number) => void;
}

/**
 * CRATE_NEW_HOME only. One button, no explanation up front - tapping it reveals the track as the
 * exact same card as a real match (TrackCard): name, preview, waveform, actions, all of it. Shuffle
 * gets another one without repeating anything already seen this visit (seenIds, sent to the server
 * as ?exclude= - see db.surprisePick) - that's the whole bar for "not shit": no immediate repeats,
 * not a scored recommendation.
 */
export const SurpriseMe: React.FC<SurpriseMeProps> = ({
  playingTrackId, loadingTrackId, auditionPhase, auditionProgress, onToggleAudition, onOpenFullScreen, onSeekTrack,
}) => {
  const [state, setState] = useState<'idle' | 'loading' | 'revealed' | 'empty' | 'error'>('idle');
  const [track, setTrack] = useState<Track | null>(null);
  const [seenIds, setSeenIds] = useState<string[]>([]);

  const reveal = async (exclude: string[]) => {
    setState('loading');
    try {
      const deviceId = currentDeviceId();
      const params: Record<string, string> = {};
      if (deviceId) params.deviceId = deviceId;
      if (exclude.length) params.exclude = exclude.join(',');
      const res = await axios.get('/api/surprise', { params });
      const t = res.data?.track as Track | undefined;
      if (!t) { setState('empty'); return; }
      setTrack(t);
      setSeenIds((ids) => [...ids, t.id]);
      setState('revealed');
    } catch {
      setState('error');
    }
  };

  if (state === 'idle' || state === 'loading') {
    return (
      <button
        type="button"
        onClick={() => reveal(seenIds)}
        disabled={state === 'loading'}
        className="w-full rounded-[4px] border-[1.5px] border-[#1F6131] bg-[#1F6131]/10 hover:bg-[#1F6131]/20 px-4 h-11 flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
      >
        <Sparkles className={`w-[18px] h-[18px] text-[#2ebd54] ${state === 'loading' ? 'animate-pulse' : ''}`} />
        <span className="font-sans font-black uppercase text-[12px] comfort:text-[13px] tracking-wider text-white">
          {state === 'loading' ? 'Digging…' : 'Surprise Me'}
        </span>
      </button>
    );
  }

  if (state === 'empty' || state === 'error') {
    return (
      <div className="w-full rounded-[4px] border-[1.5px] border-[#47106B]/60 px-4 py-3.5 text-center">
        <p className="text-[11.5px] comfort:text-[12px] text-[#A8A8B8] font-sans">
          {state === 'empty' ? "Nothing new to surprise you with right now — check back soon." : "Couldn't reach Crate — try again 🤷‍♀️"}
        </p>
        <button type="button" onClick={() => reveal(seenIds)} className="mt-2 comfort:min-h-[40px] comfort:px-4 text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase text-[#2ebd54]">
          Try again
        </button>
      </div>
    );
  }

  if (!track) return null;

  return (
    <div className="w-full flex flex-col gap-2">
      <TrackCard
        track={track}
        searchQuery={SURPRISE_QUERY}
        isPlaying={playingTrackId === track.id}
        isLoading={loadingTrackId === track.id}
        auditionPhase={playingTrackId === track.id ? auditionPhase : null}
        auditionProgress={auditionProgress}
        onTapAudition={() => onToggleAudition(track)}
        onCardTap={() => onOpenFullScreen(track)}
        onSeek={onSeekTrack ? (ratio) => onSeekTrack(track, ratio) : undefined}
      />
      <button
        type="button"
        onClick={() => reveal(seenIds)}
        disabled={state === 'loading'}
        className="w-full rounded-[4px] border-[1.5px] border-[#47106B] hover:border-[#7424A9] px-3 py-2 comfort:min-h-[40px] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
      >
        <Shuffle className="w-3.5 h-3.5 text-[#A8A8B8]" />
        <span className="font-sans font-bold uppercase text-[11px] comfort:text-[12px] tracking-wide text-[#A8A8B8]">Shuffle</span>
      </button>
    </div>
  );
};
