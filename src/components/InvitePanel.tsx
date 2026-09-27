import React, { useEffect, useState, useCallback } from 'react';
import { X, Copy, Share2, Check, Loader2 } from 'lucide-react';
import { fetchInviteStatus, generateInviteLink, InviteStatus } from '../lib/access';
import { copyToClipboard } from '../lib/clipboard';

interface InvitePanelProps {
  deviceId: string;
  onClose: () => void;
}

export const InvitePanel: React.FC<InvitePanelProps> = ({ deviceId, onClose }) => {
  const [status, setStatus] = useState<InviteStatus | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copyFailedCode, setCopyFailedCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchInviteStatus(deviceId).then(setStatus).catch(() => {});
  }, [deviceId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      const link = await generateInviteLink(deviceId);
      const code = new URL(link).searchParams.get('invite') ?? '';
      setLinks((prev) => ({ ...prev, [code]: link }));
      load();
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't generate an invite right now.");
    } finally {
      setIsGenerating(false);
    }
  };

  const linkFor = (code: string) => {
    if (links[code]) return links[code];
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('invite', code);
    return url.toString();
  };

  const handleCopy = async (code: string) => {
    const ok = await copyToClipboard(linkFor(code));
    if (ok) {
      setCopiedCode(code);
      setCopyFailedCode(null);
      setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 1800);
    } else {
      // Nothing silently swallowed - reveal the link itself so it can be copied by hand.
      setCopyFailedCode(code);
    }
  };

  const handleShare = async (code: string) => {
    const url = linkFor(code);
    if (navigator.share) {
      navigator.share({ title: 'Crate', text: "You're invited to Crate", url }).catch(() => {});
    } else {
      handleCopy(code);
    }
  };

  const slotsLeft = status ? status.slotsTotal - status.slotsUsed : 0;

  return (
    <div className="fixed inset-0 z-[55] flex justify-center bg-black/70" onClick={onClose}>
      <div
        className="w-full max-w-[390px] min-h-[100dvh] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] mt-auto"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: '88dvh', marginTop: 'auto', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b-[1.5px] border-[#47106B]/40 shrink-0">
          <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#A8A8B8]">Invite</span>
          <span className="text-[13px] font-black uppercase">Invite a Friend</span>
          <button type="button" onClick={onClose} className="w-7 h-7 flex items-center justify-center text-[#A8A8B8] hover:text-white" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-5 flex flex-col gap-5">
          {!status ? (
            <div className="flex items-center justify-center py-10 text-[#A8A8B8]">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : (
            <>
              <p className="text-[12.5px] leading-relaxed text-[#A8A8B8]">
                Crate's still a small beta - for now you can invite up to <strong className="text-white">{status.slotsTotal} people</strong>.
              </p>

              {slotsLeft > 0 && (
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={isGenerating}
                  className="w-full h-[44px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[12px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : `Generate an Invite Link (${slotsLeft} left)`}
                </button>
              )}

              {error && <p className="text-[12px] text-[#C96470]">{error}</p>}

              {status.invites.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#A8A8B8]">Your invites</span>
                  {status.invites.map((invite) => (
                    <div key={invite.code} className="flex flex-col gap-1.5">
                      <div
                        className={`flex items-center gap-2.5 p-3 rounded-[4px] border-[1.5px] ${
                          invite.redeemedName
                            ? 'bg-[#1F6131]/10 border-[#1F6131]/50'
                            : 'bg-[#1a1a2e] border-[#47106B]/50'
                        }`}
                      >
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-black ${
                            invite.redeemedName ? 'bg-[#1F6131] text-white' : 'border-[1.5px] border-dashed border-[#A8A8B8]/40'
                          }`}
                        >
                          {invite.redeemedName ? '✓' : ''}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-[12.5px] font-bold truncate">{invite.redeemedName ?? 'Not used yet'}</div>
                          {!invite.redeemedName && (
                            <div className="text-[10.5px] font-mono text-[#c99ee8] truncate">{invite.code}</div>
                          )}
                        </div>
                        {!invite.redeemedName && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopy(invite.code)}
                              className="w-8 h-8 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white"
                              aria-label="Copy invite link"
                              title="Copy invite link"
                            >
                              {copiedCode === invite.code ? <Check className="w-3.5 h-3.5 text-[#2ebd54]" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleShare(invite.code)}
                              className="w-8 h-8 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#1F6131]/60 text-[#2ebd54] hover:text-white hover:bg-[#1F6131]"
                              aria-label="Share invite link"
                              title="Share invite link"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      {copyFailedCode === invite.code && (
                        <div className="flex flex-col gap-1 px-1">
                          <span className="text-[10.5px] text-[#C96470]">Couldn't copy automatically - tap the link below, then copy it by hand.</span>
                          <input
                            type="text"
                            readOnly
                            value={linkFor(invite.code)}
                            onFocus={(e) => e.currentTarget.select()}
                            className="w-full h-9 bg-[#041208] border-[1.5px] border-[#47106B] rounded-[4px] px-2.5 text-[11px] font-mono text-[#c99ee8]"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
