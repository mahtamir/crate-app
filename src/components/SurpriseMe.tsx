import React, { useState } from 'react';
import axios from 'axios';
import { Sparkles, Disc, Bookmark, Copy, Check } from 'lucide-react';
import { currentDeviceId } from '../lib/savedPush';
import { trackToSavedItem, toggleSaved, useSavedItems } from '../lib/collections';
import { copyToClipboard } from '../lib/clipboard';
import type { Track } from '../types';

/**
 * CRATE_NEW_HOME only. One button, no explanation up front - tapping it is what reveals the track,
 * same as Mahta asked. Saving or copying the reveal marks it claimed on the server (db.claimSurprise
 * via POST /api/surprise/claim), which keeps it out of the surprise pool for other testers for a
 * while - the exclusivity rule from the design discussion. Just looking at it changes nothing.
 */
export const SurpriseMe: React.FC = () => {
  const [state, setState] = useState<'idle' | 'loading' | 'revealed' | 'empty' | 'error'>('idle');
  const [track, setTrack] = useState<Track | null>(null);
  const [copied, setCopied] = useState(false);
  const savedItems = useSavedItems();
  const isSaved = track ? savedItems.some((i) => i.id === track.id) : false;

  const claim = (trackId: string) => {
    const deviceId = currentDeviceId();
    if (!deviceId) return;
    axios.post('/api/surprise/claim', { deviceId, trackId }).catch(() => {
      // Best-effort: if this fails the track just might surprise someone else again sooner.
    });
  };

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

  const handleSave = () => {
    if (!track) return;
    const item = trackToSavedItem(track, undefined, 'Surprise Me');
    if (!item) return;
    const nowSaved = toggleSaved(item);
    if (nowSaved) claim(track.id);
  };

  const handleCopy = () => {
    if (!track) return;
    void copyToClipboard(`${track.artist} - ${track.title}`).then((ok) => {
      if (ok) {
        setCopied(true);
        claim(track.id);
        window.setTimeout(() => setCopied(false), 1500);
      }
    });
  };

  if (state === 'idle' || state === 'loading') {
    return (
      <button
        type="button"
        onClick={reveal}
        disabled={state === 'loading'}
        className="w-full mx-auto max-w-sm rounded-[10px] border-[1.5px] border-[#1F6131] bg-[#1F6131]/10 hover:bg-[#1F6131]/20 px-4 py-3.5 flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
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
      <div className="w-full mx-auto max-w-sm rounded-[10px] border-[1.5px] border-[#47106B]/60 px-4 py-3.5 text-center">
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
    <div className="w-full mx-auto max-w-sm rounded-[10px] border-[1.5px] border-[#1F6131] bg-[#1F6131]/10 p-3.5 flex items-center gap-3">
      <div className="w-12 h-12 rounded-[6px] overflow-hidden bg-[#1a1a2e] border-[1.5px] border-[#47106B] shrink-0 flex items-center justify-center">
        {track.coverArt ? (
          <img src={track.coverArt} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
        ) : (
          <Disc className="w-5 h-5 text-[#A8A8B8]" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-sans font-bold text-white truncate">{track.title}</p>
        <p className="text-[11px] font-sans text-[#A8A8B8] truncate mt-0.5">{track.artist}</p>
      </div>
      <button
        type="button"
        onClick={handleCopy}
        className="w-8 h-8 rounded-[4px] border-[1.5px] border-[#47106B]/60 flex items-center justify-center text-[#A8A8B8] hover:text-[#2ebd54] hover:border-[#1F6131] shrink-0 cursor-pointer"
        aria-label="Copy track"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-[#2ebd54]" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
      <button
        type="button"
        onClick={handleSave}
        className={`w-8 h-8 rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
          isSaved ? 'border-[#2ebd54] bg-[#2ebd54]/20 text-[#2ebd54]' : 'border-[#47106B]/60 text-[#A8A8B8] hover:text-[#2ebd54] hover:border-[#1F6131]'
        }`}
        aria-label={isSaved ? 'Saved' : 'Save track'}
      >
        <Bookmark className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} />
      </button>
    </div>
  );
};
