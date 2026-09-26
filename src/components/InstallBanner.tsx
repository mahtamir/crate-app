import React, { useEffect, useState } from 'react';
import { X, Share, Plus, SquarePlus } from 'lucide-react';
import { CrateLogo } from './CrateLogo';

const DISMISSED_KEY = 'crate_install_banner_dismissed';

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true
  );
}

function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

/**
 * Prompts a first-time visitor to install the app to their home screen.
 * iOS has no install API, so it shows the manual Share -> Add to Home Screen steps;
 * Android/Chrome gets a one-tap install using the browser's own install prompt.
 */
export const InstallBanner: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [platform, setPlatform] = useState<'ios' | 'android' | null>(null);

  useEffect(() => {
    if (isStandalone() || localStorage.getItem(DISMISSED_KEY)) return;

    if (isIOS()) {
      setPlatform('ios');
      setVisible(true);
      return;
    }

    const onBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setPlatform('android');
      setVisible(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
  }, []);

  const dismiss = () => {
    setVisible(false);
    localStorage.setItem(DISMISSED_KEY, '1');
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    dismiss();
  };

  if (!visible) return null;

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 px-6"
      onClick={dismiss}
    >
      <div
        className="w-full max-w-[320px] bg-[#0A2412] border-[1.5px] border-[#47106B]/50 rounded-2xl p-5 relative shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={dismiss}
          aria-label="Dismiss"
          className="absolute top-3 right-3 text-white/40 active:text-white/70 p-1"
        >
          <X size={18} />
        </button>

        <div className="flex flex-col items-center text-center gap-3 pt-1">
          <CrateLogo size={48} />
          <div>
            <p className="text-[16px] font-bold text-white leading-tight">Install Crate</p>
            <p className="text-[13px] text-white/60 leading-snug mt-1.5">
              Add it to your home screen for quick, full-screen access — like a real app.
            </p>
          </div>

          {platform === 'ios' ? (
            <div className="w-full bg-black/25 rounded-xl px-4 py-3 mt-1 text-left">
              <p className="text-[13px] text-white/85 leading-relaxed flex items-center gap-1.5 flex-wrap">
                1. Tap <Share size={14} className="inline shrink-0" /> (Share) in Safari's toolbar
              </p>
              <p className="text-[13px] text-white/85 leading-relaxed flex items-center gap-1.5 flex-wrap mt-1.5">
                2. Scroll down and tap <SquarePlus size={14} className="inline shrink-0" /> "Add to Home Screen"
              </p>
            </div>
          ) : (
            <button
              onClick={handleInstall}
              className="w-full flex items-center justify-center gap-1.5 bg-[#8B2FC9] text-white text-[14px] font-semibold px-4 py-2.5 rounded-full active:scale-95 transition-transform mt-1"
            >
              <Plus size={15} /> Install App
            </button>
          )}

          <button
            onClick={dismiss}
            className="text-[12.5px] text-white/40 active:text-white/60 mt-1"
          >
            Maybe later
          </button>
        </div>
      </div>
    </div>
  );
};
