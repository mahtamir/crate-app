import React from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import { toggleSaved, useIsSaved, SavedTrackItem } from '../lib/collections';
import { logTrackEvent } from '../lib/tracking';
import { setDisliked, useIsDisliked, voteKey } from '../lib/votes';
import { cn } from '../lib/utils';

interface MatchVoteProps {
  /** The track as a saveable snapshot. Null when it has no stable id - then there is nothing to vote on. */
  item: SavedTrackItem | null;
  /** The search this track is a match for: a vote is about the pair, not the track alone. */
  query: string;
  artist: string;
  title: string;
  size?: 'sm' | 'md';
}

/**
 * Thumbs up / thumbs down on a match. Up saves it - a like is a save, one action, so the Saved list
 * and the thumb cannot disagree. Down marks it "not related": it hides nothing and removes nothing,
 * it only tells whoever runs Crate that this match missed. The two are exclusive.
 */
export const MatchVote: React.FC<MatchVoteProps> = ({ item, query, artist, title, size = 'sm' }) => {
  const liked = useIsSaved(item?.id);
  const key = voteKey(query, item?.id ?? '');
  const disliked = useIsDisliked(key);
  if (!item) return null;

  // Capped field by field rather than slicing the JSON, so a long title can never cut it mid-string.
  const detail = JSON.stringify({ q: query.slice(0, 80), artist: artist.slice(0, 60), title: title.slice(0, 80) });

  const onLike = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disliked) {
      setDisliked(key, false);
      logTrackEvent('undislike', detail);
    }
    toggleSaved(item);
    logTrackEvent(liked ? 'unlike' : 'like', detail);
  };

  const onDislike = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disliked) {
      setDisliked(key, false);
      logTrackEvent('undislike', detail);
      return;
    }
    if (liked) {
      toggleSaved(item);
      logTrackEvent('unlike', detail);
    }
    setDisliked(key, true);
    logTrackEvent('dislike', detail);
  };

  const box = size === 'sm' ? 'w-7 h-7' : 'w-11 h-11 min-w-[44px] min-h-[44px]';
  const icon = size === 'sm' ? 'w-3.5 h-3.5' : 'w-5 h-5';
  const base = 'flex items-center justify-center rounded-[4px] border-[1.5px] transition-colors cursor-pointer shrink-0';
  const idle = 'bg-[#041208] border-[#47106B]/60 text-[#A8A8B8] hover:text-white hover:border-[#7424A9]';

  return (
    <>
      <button
        type="button"
        onClick={onLike}
        className={cn(base, box, liked ? 'bg-[#1F6131]/20 border-[#1F6131] text-[#2ebd54]' : idle)}
        title={liked ? 'Liked and saved' : 'This match works - saves it'}
        aria-label={liked ? 'Remove like and unsave' : 'This match works, save it'}
        aria-pressed={liked}
      >
        <ThumbsUp className={cn(icon, liked && 'fill-current')} />
      </button>
      <button
        type="button"
        onClick={onDislike}
        className={cn(base, box, disliked ? 'bg-[#C96470]/15 border-[#7a2d25] text-[#C96470]' : idle)}
        title={disliked ? 'Marked not related' : 'Not related to this search'}
        aria-label={disliked ? 'Remove not-related mark' : 'Not related to this search'}
        aria-pressed={disliked}
      >
        <ThumbsDown className={cn(icon, disliked && 'fill-current')} />
      </button>
    </>
  );
};
