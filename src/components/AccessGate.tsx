import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { checkInviteCode, redeemInviteCode, inviteCodeFromUrl, DeviceInfo } from '../lib/access';
import { CrateLogo } from './CrateLogo';

interface AccessGateProps {
  onDone: (device: DeviceInfo) => void;
}

export const AccessGate: React.FC<AccessGateProps> = ({ onDone }) => {
  const [step, setStep] = useState<'code' | 'name'>('code');
  const [code, setCode] = useState(inviteCodeFromUrl() ?? '');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCheckCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await checkInviteCode(trimmed);
      if (result.alreadyRedeemed) {
        setError("This invite has already been used by someone else. Ask for a fresh one.");
      } else if (!result.valid) {
        setError("That code isn't valid. Double-check it, or ask whoever shared Crate with you.");
      } else {
        setStep('name');
      }
    } catch {
      setError("Couldn't reach the server. Try again in a moment.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRedeem = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const device = await redeemInviteCode(code.trim(), trimmedName);
      onDone(device);
    } catch (err: any) {
      const msg = err.response?.data?.error || "Couldn't redeem that code. Try again.";
      setError(msg);
      if (err.response?.status === 409) setStep('code');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex justify-center min-h-screen bg-[#020904] text-white antialiased font-sans">
      <div className="w-full max-w-[390px] min-h-[100dvh] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] px-6 py-14">
        <div className="flex items-center justify-center gap-2 mb-16">
          <CrateLogo size={28} />
          <span className="text-[17px] font-black tracking-tighter uppercase">Crate</span>
        </div>

        <div className="flex-1 flex flex-col justify-center gap-6">
          {step === 'code' ? (
            <>
              <div className="flex flex-col gap-2.5 text-center">
                <h1 className="text-[24px] font-black uppercase tracking-tighter">You're Invited</h1>
                <p className="text-[13.5px] leading-relaxed text-[#A8A8B8]">
                  Crate is in a small private beta.<br />Enter your invite code to start digging.
                </p>
              </div>
              <form onSubmit={handleCheckCode} className="flex flex-col gap-3 mt-3">
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="Invite code"
                  autoFocus
                  className="w-full h-[46px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 text-white text-center text-[14px] font-bold tracking-wider placeholder-[#A8A8B8]/60 focus:outline-none focus:border-[#7424A9]"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !code.trim()}
                  className="w-full h-[46px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[12.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Enter'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="self-center inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] bg-[#7424A9]/20 border border-[#7424A9]/60">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#c99ee8]">Code accepted</span>
              </div>
              <div className="flex flex-col gap-2.5 text-center">
                <h1 className="text-[22px] font-black uppercase tracking-tighter">One Quick Thing</h1>
                <p className="text-[13.5px] leading-relaxed text-[#A8A8B8]">
                  So we know who's who in the beta.<br />Just a first name - no email, no password.
                </p>
              </div>
              <form onSubmit={handleRedeem} className="flex flex-col gap-3 mt-3">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your first name"
                  autoFocus
                  className="w-full h-[46px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 text-white text-center text-[14px] placeholder-[#A8A8B8]/60 focus:outline-none focus:border-[#7424A9]"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !name.trim()}
                  className="w-full h-[46px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[12.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Let's Go"}
                </button>
              </form>
            </>
          )}

          {error && (
            <p className="text-[12px] text-center text-[#C96470] leading-snug">{error}</p>
          )}
        </div>

        <p className="text-[11px] text-center text-[#A8A8B8]/70 leading-relaxed">
          {step === 'code' ? "Don't have a code? Ask whoever shared Crate with you." : "This only happens once on this device."}
        </p>
      </div>
    </div>
  );
};
