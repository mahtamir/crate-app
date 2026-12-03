import React from 'react';
import { Bookmark } from 'lucide-react';
import { toggleSaved, useIsSaved, SavedTrackItem } from '../lib/collections';
import { cn } from '../lib/utils';
import { noteSaveToggle } from '../lib/saveOffer';

interface BookmarkButtonProps {
  item: SavedTrackItem | null;
  size?: 'sm' | 'md' | 'icon';
  className?: string;
}

/** Toggles a track in the "Saved" collection. Renders nothing when there's no stable id to save under. */
export const BookmarkButton: React.FC<BookmarkButtonProps> = ({ item, size = 'sm', className }) => {
  const saved = useIsSaved(item?.id);
  if (!item) return null;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        // Playlists on: after a save, a playlist is offered for a few seconds (the save itself is unchanged)
        noteSaveToggle(item, toggleSaved(item));
      }}
      className={cn(
        'flex items-center justify-center rounded-[4px] border-[1.5px] transition-colors cursor-pointer shrink-0',
        size === 'sm' ? 'w-7 h-7 comfort:w-9 comfort:h-9' : size === 'icon' ? 'w-9 h-9 comfort:w-10 comfort:h-10' : 'w-11 h-11 min-w-[44px] min-h-[44px]',
        saved
          ? 'bg-[#1F6131]/20 border-[#1F6131] text-[#2ebd54]'
          : 'bg-[#041208] border-[#47106B]/60 text-[#A8A8B8] hover:text-white hover:border-[#7424A9]',
        className,
      )}
      title={saved ? 'Remove from Saved' : 'Save track'}
      aria-label={saved ? 'Remove from Saved' : 'Save track'}
      aria-pressed={saved}
    >
      <Bookmark className={cn(size === 'sm' ? 'w-3.5 h-3.5' : size === 'icon' ? 'w-4 h-4' : 'w-5 h-5', saved && 'fill-current')} />
    </button>
  );
};
