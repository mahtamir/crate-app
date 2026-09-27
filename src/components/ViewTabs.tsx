import React from 'react';
import { Compass, Bookmark, UserPlus } from 'lucide-react';
import { useSavedCount } from '../lib/collections';
import { cn } from '../lib/utils';

export type MainView = 'search' | 'saved';

interface ViewTabsProps {
  active: MainView;
  onChange: (view: MainView) => void;
  onInvite?: () => void;
}

export const ViewTabs: React.FC<ViewTabsProps> = ({ active, onChange, onInvite }) => {
  const savedCount = useSavedCount();

  const tabClass = (isActive: boolean) =>
    cn(
      'flex items-center gap-1.5 px-2.5 h-7 rounded-[4px] text-[10.5px] font-sans font-bold uppercase tracking-wider transition-colors cursor-pointer border-[1.5px]',
      isActive ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'bg-transparent border-transparent text-[#A8A8B8] hover:text-white'
    );

  return (
    <div className="w-full bg-[#041208] px-3.5 pb-2 flex items-center gap-2 shrink-0 select-none border-b-[1.5px] border-[#47106B]/40">
      <button type="button" onClick={() => onChange('search')} className={tabClass(active === 'search')}>
        <Compass className="w-3.5 h-3.5" />
        Digging
      </button>
      <button type="button" onClick={() => onChange('saved')} className={tabClass(active === 'saved')}>
        <Bookmark className="w-3.5 h-3.5" />
        Saved{savedCount > 0 ? ` (${savedCount})` : ''}
      </button>
      {onInvite && (
        <button
          type="button"
          onClick={onInvite}
          className="ml-auto w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] border-transparent text-[#A8A8B8] hover:text-white hover:border-[#47106B] cursor-pointer"
          aria-label="Invite a friend"
          title="Invite a friend"
        >
          <UserPlus className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
