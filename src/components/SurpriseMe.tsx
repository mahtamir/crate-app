import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Sparkles } from 'lucide-react';
import { currentDeviceId } from '../lib/savedPush';
import { useSavedItems } from '../lib/collections';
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
 * exact same card as a real match (TrackCard), per Mahta's note: name, preview, waveform, actions,
 * all of it, not a custom mini-card. A short info bar below explains the claim rule.
 *
 * Saving it is what claims it (POST /api/surprise/claim), watched reactively via useSavedItems
 * rather than hooked into TrackCard's own save button - that keeps TrackCard untouched, and catches
 * a save made any way (the card's bookmark, the full-screen view it opens into, etc).
 */
export const SurpriseMe: React.FC<SurpriseMeProps> = ({
  playingTrackId, loadingTrackId, auditionPhase, auditionProgress, onToggleAudition, onOpenFullScreen, onSeekTrack,
}) => {
  const [state, setState] = useState<'idle' | 'loading' | 'revealed' | 'empty' | 'error'>('idle');
  const [track, setTrack] = useState<Track | null>(null);
  const savedItems = useSavedItems();
  const claimedRef = useRef<Set<string>>(new Set());

  // Fires once, the moment this exact track shows up in Saved - whichever button did it.
  useEffect(() => {
    if (!track) return;
    const isSaved = savedItems.some((i) => i.id === track.id);
    if (isSaved && !claimedRef.current.has(track.id)) {
      claimedRef.current.add(track.id);
      const deviceId = currentDeviceId();
      if (deviceId) axios.post('/api/surprise/claim', { deviceId, trackId: track.id }).catch(() => {});
    }
  }, [savedItems, track]);

  const reveal = async () => {
    setState('loading');
    try {
      const deviceId = currentDeviceId();
      const res = await axios.get('/api/surprise', { params: deviceId ? { deviceId } : {} });
      const t = res.data?.track as Track | undefined;
      if (!t) { setState('empty'); return; }
      setTrack(t);
      setState('revealed');
    } catch {
      setState('error');
    }
  };

  if (state === 'idle' || state === 'loading') {
    return (
      <button
        type="button"
        onClick={reveal}
        disabled={state === 'loading'}
        className="w-full mx-auto max-w-sm rounded-[4px] border-[1.5px] border-[#1F6131] bg-[#1F6131]/10 hover:bg-[#1F6131]/20 px-4 py-3.5 flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
      >
        <Sparkles className={`w-[18px] h-[18px] text-[#2ebd54] ${state === 'loading' ? 'animate-pulse' : ''}`} />
        <span className="font-sans font-black uppercase text-[13.5px] tracking-wide text-white">
          {state === 'loading' ? 'Digging…' : 'Surprise Me'}
        </span>
      </button>
    );
  }

  if (state === 'empty' || state === 'error') {
    return (
      <div className="w-full mx-auto max-w-sm rounded-[4px] border-[1.5px] border-[#47106B]/60 px-4 py-3.5 text-center">
        <p className="text-[11.5px] text-[#A8A8B8] font-sans">
          {state === 'empty' ? "Nothing new to surprise you with right now — check back soon." : "Couldn't reach Crate — try again 🤷‍♀️"}
        </p>
        <button type="button" onClick={reveal} className="mt-2 text-[10.5px] font-sans font-bold uppercase text-[#2ebd54]">
          Try again
        </button>
      </div>
    );
  }

  if (!track) return null;

  return (
    <div className="w-full mx-auto max-w-sm flex flex-col gap-1.5">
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
      <p className="px-1 text-[10px] font-sans text-[#6f7f75] leading-snug">
        Only shown to you right now — save it and it's off the table for other testers for a month.
      </p>
    </div>
  );
};
