import React, { useState } from 'react';
import { ExternalLink, Copy, Check, X } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';

/**
 * Chat apps open links in their own in-app browser, which has its own separate storage. Anyone who
 * signs in there and later opens the app in Safari/Chrome (or adds it to their home screen) shows
 * up as a brand new visitor, so they have to enter their code again - and the app can't be
 * installed to the home screen from an in-app browser at all. There's no way to move someone to
 * the real browser from script on iOS, so this points out the way out and offers the link to paste.
 */

function detectInAppBrowser(): 'ios' | 'android' | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent || '';
  const named = /Telegram|FBAN|FBAV|FB_IAB|Instagram|Line\/|WhatsApp|Snapchat|MicroMessenger|Twitter/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);

  // A real iOS browser always reports Safari; the embedded web views generally don't. Android
  // marks its web views with "; wv". Either way the notice can be dismissed, so a wrong guess
  // costs a tap rather than blocking anyone.
  const looksEmbedded = named || (isIOS && !/Safari\//i.test(ua)) || (isAndroid && /;\s*wv\)/i.test(ua));
  if (!looksEmbedded) return null;
  return isAndroid ? 'android' : 'ios';
}

export const OpenInBrowserNotice: React.FC = () => {
  const [platform] = useState(detectInAppBrowser);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!platform || dismissed) return null;

  const url = window.location.href;

  const handleCopy = async () => {
    if (await copyToClipboard(url)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Android can hand the link straight to Chrome; iOS has no equivalent, so it gets instructions.
  const openInChrome = () => {
    const { host, pathname, search, protocol } = window.location;
    const scheme = protocol.replace(':', '');
    window.location.href = `intent://${host}${pathname}${search}#Intent;scheme=${scheme};package=com.android.chrome;end`;
  };

  return (
    <div className="relative z-20 mb-4 rounded-[4px] border-[1.5px] border-[#7424A9] bg-[#7424A9]/15 px-3.5 py-3">
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="absolute top-2 right-2 text-[#A8A8B8] hover:text-white"
        aria-label="Dismiss"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      <div className="flex items-center gap-1.5 pr-5">
        <ExternalLink className="w-3.5 h-3.5 text-[#c99ee8]" />
        <span className="text-[11px] font-black uppercase tracking-[2px] text-[#c99ee8]">Open in your browser</span>
      </div>

      <p className="mt-1.5 text-[12px] leading-relaxed text-[#E8E8F0]">
        {platform === 'ios' ? (
          <>Tap the <span className="font-bold">•••</span> menu at the top right, then{' '}
          <span className="font-bold">Open in Safari</span> — otherwise you'll have to enter your code again later, and you won't be able to add Crate to your home screen.</>
        ) : (
          <>Open this in Chrome — otherwise you'll have to enter your code again later, and you won't be able to add Crate to your home screen.</>
        )}
      </p>

      <div className="mt-2.5 flex items-center gap-2">
        {platform === 'android' && (
          <button
            type="button"
            onClick={openInChrome}
            className="flex-1 h-9 rounded-[4px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] text-white text-[11px] font-extrabold uppercase tracking-wider"
          >
            Open in Chrome
          </button>
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="flex-1 h-9 flex items-center justify-center gap-1.5 rounded-[4px] border-[1.5px] border-[#47106B] text-[#A8A8B8] hover:text-white text-[11px] font-extrabold uppercase tracking-wider"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#2ebd54]" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Link copied' : 'Copy link'}
        </button>
      </div>
    </div>
  );
};
