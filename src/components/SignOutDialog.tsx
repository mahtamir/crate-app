import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { fetchMyPass, flushBeforeSignOut, signOut, DeviceInfo } from '../lib/access';

interface SignOutDialogProps {
  device: DeviceInfo;
  onClose: () => void;
  /** Called after the browser has been signed out; the caller stops the audio and reloads. */
  onSignedOut: () => void;
}

/**
 * Asks before signing out, and shows the beta pass on screen first - the pass is the only way back
 * in on this phone, so seeing it here is the moment to write it down. If a save made offline could
 * not be uploaded, says so and needs a second tap rather than losing it quietly.
 */
export const SignOutDialog: React.FC<SignOutDialogProps> = ({ device, onClose, onSignedOut }) => {
  const [pass, setPass] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [unsynced, setUnsynced] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchMyPass(device.deviceId).then((p) => { if (!cancelled) setPass(p); }).catch(() => {});
    return () => { cancelled = true; };
  }, [device.deviceId]);

  const confirm = async () => {
    setIsWorking(true);
    if (!unsynced) {
      const clean = await flushBeforeSignOut(device.deviceId);
      if (!clean) {
        setUnsynced(true);
        setIsWorking(false);
        return;
      }
    }
    signOut();
    onSignedOut();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 px-5" onClick={onClose}>
      <div
        className="w-full max-w-[340px] bg-[#041208] border-[1.5px] border-[#47106B] rounded-[6px] p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Sign out"
      >
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-black uppercase">Sign out of Crate?</span>
          <button type="button" onClick={onClose} className="w-7 h-7 flex items-center justify-center text-[#A8A8B8] hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[12.5px] leading-relaxed text-[#A8A8B8]">
          You're signed in as <span className="text-white font-bold">{device.name}</span>. Your saved tracks stay on your account.
          {pass ? (
            <> To get back in, use your beta pass: <span className="text-white font-black tracking-[3px] text-[15px]">{pass}</span> <span className="block mt-1">Write it down before you sign out.</span></>
          ) : (
            <> To get back in you'll need your beta pass.</>
          )}
        </p>

        {unsynced && (
          <p className="text-[12px] leading-snug text-[#C96470]">
            Couldn't reach the server, so your latest saves may not be on your account yet. Sign out anyway, or cancel and try again with a connection.
          </p>
        )}

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-[44px] border-[1.5px] border-[#47106B] rounded-[4px] text-[#A8A8B8] hover:text-white text-[12px] font-extrabold uppercase tracking-wider"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={isWorking}
            className="flex-1 h-[44px] bg-[#7424A9] border-[1.5px] border-[#9b39df] rounded-[4px] text-white text-[12px] font-extrabold uppercase tracking-wider disabled:opacity-60 flex items-center justify-center"
          >
            {isWorking ? <Loader2 className="w-4 h-4 animate-spin" /> : unsynced ? 'Sign out anyway' : 'Sign out'}
          </button>
        </div>
      </div>
    </div>
  );
};
