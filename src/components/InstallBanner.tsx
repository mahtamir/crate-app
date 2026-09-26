import React, { useEffect, useState } from 'react';
import { X, Share, Plus } from 'lucide-react';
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
    <div className="shrink-0 bg-[#0A2412] border-b-[1.5px] border-[#47106B]/40 px-3 py-2.5 flex items-center gap-2.5">
      <CrateLogo size={26} />
      <div className="flex-1 min-w-0">
        <p className="text-[12.5px] font-semibold text-white leading-tight">Install Crate</p>
        {platform === 'ios' ? (
          <p className="text-[11px] text-white/60 leading-tight mt-0.5 flex items-center gap-1 flex-wrap">
            Tap <Share size={12} className="inline shrink-0" /> then "Add to Home Screen"
          </p>
        ) : (
          <p className="text-[11px] text-white/60 leading-tight mt-0.5">
            Add it to your home screen for quick access
          </p>
        )}
      </div>
      {platform === 'android' && (
        <button
          onClick={handleInstall}
          className="shrink-0 flex items-center gap-1 bg-[#8B2FC9] text-white text-[12px] font-semibold px-3 py-1.5 rounded-full active:scale-95 transition-transform"
        >
          <Plus size={13} /> Install
        </button>
      )}
      <button
        onClick={dismiss}
        aria-label="Dismiss"
        className="shrink-0 text-white/40 active:text-white/70 p-1"
      >
        <X size={16} />
      </button>
    </div>
  );
};
