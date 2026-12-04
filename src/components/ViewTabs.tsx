import React from 'react';
import { Compass, Bookmark, UserPlus, Star, LogOut } from 'lucide-react';
import { useSavedCount } from '../lib/collections';
import { cn } from '../lib/utils';

export type MainView = 'search' | 'saved';

interface ViewTabsProps {
  active: MainView;
  onChange: (view: MainView) => void;
  onInvite?: () => void;
  onWhatsNew?: () => void;
  onSignOut?: () => void;
  hasUnreadNews?: boolean;
}

export const ViewTabs: React.FC<ViewTabsProps> = ({ active, onChange, onInvite, onWhatsNew, onSignOut, hasUnreadNews }) => {
  const savedCount = useSavedCount();

  const tabClass = (isActive: boolean) =>
    cn(
      'flex items-center gap-1.5 px-2.5 comfort:px-2 h-7 comfort:h-10 rounded-[4px] text-[10.5px] comfort:text-[11.5px] font-sans font-bold uppercase tracking-wider transition-colors cursor-pointer border-[1.5px]',
      isActive ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'bg-transparent border-transparent text-[#A8A8B8] hover:text-white'
    );

  return (
    <div className="w-full bg-[#041208] px-3.5 pb-2 flex items-center gap-2 comfort:gap-1 shrink-0 select-none border-b-[1.5px] border-[#47106B]/40">
      <button type="button" onClick={() => onChange('search')} className={tabClass(active === 'search')}>
        <Compass className="w-3.5 h-3.5" />
        Digging
      </button>
      <button type="button" onClick={() => onChange('saved')} className={tabClass(active === 'saved')}>
        <Bookmark className="w-3.5 h-3.5" />
        Saved{savedCount > 0 ? ` (${savedCount})` : ''}
      </button>
      {onWhatsNew && (
        <button
          type="button"
          onClick={onWhatsNew}
          className={cn(
            'relative ml-auto w-7 h-7 comfort:w-10 comfort:h-10 comfort:shrink-0 flex items-center justify-center rounded-[4px] border-[1.5px] border-transparent cursor-pointer',
            hasUnreadNews ? 'text-[#2ebd54] hover:text-white hover:border-[#47106B]' : 'text-[#A8A8B8] hover:text-white hover:border-[#47106B]'
          )}
          aria-label="What's new"
          title="What's new"
        >
          <Star className="w-3.5 h-3.5" fill={hasUnreadNews ? 'currentColor' : 'none'} />
          {hasUnreadNews && (
            <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#2ebd54] opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#2ebd54] border border-[#041208]" />
            </span>
          )}
        </button>
      )}
      {onInvite && (
        <button
          type="button"
          onClick={onInvite}
          className={cn(
            'w-7 h-7 comfort:w-10 comfort:h-10 comfort:shrink-0 flex items-center justify-center rounded-[4px] border-[1.5px] border-transparent text-[#A8A8B8] hover:text-white hover:border-[#47106B] cursor-pointer',
            !onWhatsNew && 'ml-auto'
          )}
          aria-label="Invite a friend"
          title="Invite a friend"
        >
          <UserPlus className="w-3.5 h-3.5" />
        </button>
      )}
      {onSignOut && (
        <button
          type="button"
          onClick={onSignOut}
          className={cn(
            'w-7 h-7 comfort:w-10 comfort:h-10 comfort:shrink-0 flex items-center justify-center rounded-[4px] border-[1.5px] border-transparent text-[#A8A8B8] hover:text-white hover:border-[#47106B] cursor-pointer',
            !onWhatsNew && !onInvite && 'ml-auto'
          )}
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
