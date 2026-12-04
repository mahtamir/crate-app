import React, { useEffect, useState } from 'react';
import { Loader2, ArrowRight } from 'lucide-react';
import { checkInviteCode, redeemInviteCode, loginWithPass, inviteCodeFromUrl, DeviceInfo } from '../lib/access';
import { CrateLogo } from './CrateLogo';
import { OpenInBrowserNotice } from './OpenInBrowserNotice';
import { AccessWaveform } from './AccessWaveform';

interface AccessGateProps {
  onDone: (device: DeviceInfo) => void;
}

type Step = 'checking' | 'welcome' | 'code' | 'confirm' | 'name' | 'pass';

export const AccessGate: React.FC<AccessGateProps> = ({ onDone }) => {
  // A link with a code in it is checked automatically on load - nobody should have to type or even
  // see a code they just tapped a link to get here with. Landing on the bare site with no link
  // asks first whether this is a returning tester (straight to their pass) or someone brand new
  // (the invite-code box), rather than assuming everyone here needs to type a code.
  const urlCode = inviteCodeFromUrl();
  const [step, setStep] = useState<Step>(urlCode ? 'checking' : 'welcome');
  const [pass, setPass] = useState('');
  const [code, setCode] = useState(urlCode ?? '');
  const [knownName, setKnownName] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Someone who typed their code in by hand already saw the full pitch on that screen - showing it
  // again right after on the confirm screen would just repeat the same headline and waveform back
  // to back. Arriving straight off a link skips 'code' entirely, so the confirm screen is the only
  // place they see it.
  const [pitchAlreadyShown, setPitchAlreadyShown] = useState(false);

  /**
   * A personal code already has its owner's name attached (whoever generated it typed it in), so
   * that person only ever has to confirm - not retype their own name. A referral code (one an
   * existing tester generated for a friend) doesn't know who redeems it, so that path still asks.
   */
  const routeValidCode = (result: { alreadyRedeemed?: boolean; kind?: 'personal' | 'referral'; name?: string | null }) => {
    if (result.kind === 'personal' && result.name) {
      setKnownName(result.name);
      setStep('confirm');
    } else {
      setStep('name');
    }
  };

  useEffect(() => {
    if (!urlCode) return;
    (async () => {
      try {
        const result = await checkInviteCode(urlCode);
        if (!result.valid) {
          setError("That invite link isn't valid anymore. Ask whoever shared Crate with you for a fresh one.");
          setStep('code');
          return;
        }
        if (result.alreadyRedeemed) {
          onDone(await redeemInviteCode(urlCode, ''));
          return;
        }
        routeValidCode(result);
      } catch {
        setError("Couldn't reach the server. Try again in a moment.");
        setStep('code');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCheckCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await checkInviteCode(trimmed);
      if (!result.valid) {
        setError("That code isn't valid. Double-check it, or ask whoever shared Crate with you.");
      } else if (result.alreadyRedeemed) {
        // Already used means this person is coming back on a different browser (opening the link
        // from a chat app and then in Safari does exactly this) - let them straight in under the
        // name they already gave rather than asking for it again.
        onDone(await redeemInviteCode(trimmed, ''));
        return;
      } else {
        setPitchAlreadyShown(true);
        routeValidCode(result);
      }
    } catch {
      setError("Couldn't reach the server. Try again in a moment.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmEnter = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      onDone(await redeemInviteCode(code.trim(), knownName ?? ''));
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't redeem that code. Try again.");
      setStep('code');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePassLogin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (pass.length < 4) return;
    setIsSubmitting(true);
    setError(null);
    try {
      onDone(await loginWithPass(pass));
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't check that pass. Try again in a moment.");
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
      onDone(await redeemInviteCode(code.trim(), trimmedName));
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
      <div className="w-full max-w-[390px] min-h-[100dvh] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] px-6 py-12 relative overflow-hidden">
        {/* Ambient glow accents, matching the invite card's treatment */}
        <div className="absolute -top-20 -right-20 w-[220px] h-[220px] bg-[#7424A9] opacity-20 blur-[70px] rounded-full pointer-events-none" />
        <div className="absolute -bottom-24 -left-16 w-[200px] h-[200px] bg-[#1F6131] opacity-15 blur-[70px] rounded-full pointer-events-none" />

        <div className="flex items-center justify-center gap-2 mb-8 relative z-10">
          <CrateLogo size={32} />
          <span className="text-[19px] font-black tracking-tighter uppercase">Crate</span>
        </div>

        <OpenInBrowserNotice />

        <div className="flex-1 flex flex-col justify-center gap-5 relative z-10">
          {step === 'checking' ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="w-5 h-5 animate-spin text-[#A8A8B8]" />
            </div>
          ) : step === 'welcome' ? (
            <>
              <div className="self-center px-3 py-1.5 rounded-[3px] bg-[#7424A9] border border-[#9b39df] text-white text-[10px] comfort:text-[11.5px] font-black uppercase tracking-[3px]">
                You're Invited
              </div>
              <h1 className="text-center text-[26px] font-black uppercase tracking-tight leading-[1.15]">
                A Private AI Beta<br />For DJs Who Dig Deeper
              </h1>
              <p className="text-center text-[13px] comfort:text-[14px] leading-relaxed text-[#A8A8B8] max-w-[300px] mx-auto">
                No algorithm pushing the same overplayed tracks. Real sound matching — tempo, key, energy — so the deep cuts find <span className="text-white font-semibold">you</span> first.
              </p>

              <AccessWaveform />

              <div className="h-px bg-[#47106B]/40 max-w-[300px] w-full mx-auto" />

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => { setPitchAlreadyShown(true); setStep('pass'); }}
                  className="w-full h-[52px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[13px] comfort:text-[14px] font-extrabold uppercase tracking-[2px] flex items-center justify-center gap-2"
                >
                  <span>I'm Already In The Beta</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => { setPitchAlreadyShown(true); setStep('code'); }}
                  className="w-full h-[46px] comfort:h-[52px] border-[1.5px] border-[#47106B] rounded-[4px] text-[#A8A8B8] hover:text-white text-[12px] comfort:text-[13px] font-extrabold uppercase tracking-[2px]"
                >
                  I Have An Invite Code
                </button>
              </div>
            </>
          ) : step === 'code' ? (
            <>
              <div className="self-center px-3 py-1.5 rounded-[3px] bg-[#7424A9] border border-[#9b39df] text-white text-[10px] comfort:text-[11.5px] font-black uppercase tracking-[3px]">
                You're Invited
              </div>
              {!pitchAlreadyShown && (
                <>
                  <h1 className="text-center text-[26px] font-black uppercase tracking-tight leading-[1.15]">
                    A Private AI Beta<br />For DJs Who Dig Deeper
                  </h1>
                  <p className="text-center text-[13px] comfort:text-[14px] leading-relaxed text-[#A8A8B8] max-w-[300px] mx-auto">
                    No algorithm pushing the same overplayed tracks. Real sound matching — tempo, key, energy — so the deep cuts find <span className="text-white font-semibold">you</span> first.
                  </p>
                </>
              )}

              <AccessWaveform />

              <div className="h-px bg-[#47106B]/40 max-w-[300px] w-full mx-auto" />

              <form onSubmit={handleCheckCode} className="flex flex-col items-center gap-3">
                <span className="text-[10px] comfort:text-[11.5px] font-black uppercase tracking-[3px] text-[#A8A8B8]">Your Access Code</span>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="CODE"
                  autoFocus
                  className="w-full h-[58px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 text-white text-center text-[24px] font-bold tracking-[4px] placeholder-[#A8A8B8]/40 focus:outline-none focus:border-[#7424A9] font-sans"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !code.trim()}
                  className="w-full h-[52px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[13px] comfort:text-[14px] font-extrabold uppercase tracking-[2px] disabled:opacity-50 flex items-center justify-center gap-2 mt-1"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                    <>
                      <span>Enter Crate</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <button
                type="button"
                onClick={() => { setPitchAlreadyShown(true); setStep('pass'); setError(null); }}
                className="text-[11.5px] comfort:text-[12px] text-[#A8A8B8] hover:text-white underline decoration-dotted self-center comfort:min-h-[40px] comfort:px-3"
              >
                Already in the beta? Use your pass
              </button>
            </>
          ) : step === 'confirm' ? (
            <>
              <div className="self-center px-3 py-1.5 rounded-[3px] bg-[#7424A9] border border-[#9b39df] text-white text-[10px] comfort:text-[11.5px] font-black uppercase tracking-[3px]">
                You're Invited
              </div>
              {!pitchAlreadyShown && (
                <>
                  <h1 className="text-center text-[26px] font-black uppercase tracking-tight leading-[1.15]">
                    A Private AI Beta<br />For DJs Who Dig Deeper
                  </h1>
                  <p className="text-center text-[13px] comfort:text-[14px] leading-relaxed text-[#A8A8B8] max-w-[300px] mx-auto">
                    No algorithm pushing the same overplayed tracks. Real sound matching — tempo, key, energy — so the deep cuts find <span className="text-white font-semibold">you</span> first.
                  </p>
                </>
              )}

              <AccessWaveform />

              <div className="h-px bg-[#47106B]/40 max-w-[300px] w-full mx-auto" />

              <div className="flex flex-col items-center gap-3">
                <p className="text-[13.5px] comfort:text-[14px] text-center text-[#A8A8B8]">
                  <span className="text-white font-bold">{knownName}</span>, you're in.
                </p>
                <button
                  type="button"
                  onClick={handleConfirmEnter}
                  disabled={isSubmitting}
                  className="w-full h-[52px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[13px] comfort:text-[14px] font-extrabold uppercase tracking-[2px] disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                    <>
                      <span>Enter Crate</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </>
          ) : step === 'pass' ? (
            <>
              <div className="self-center px-3 py-1.5 rounded-[3px] bg-[#7424A9] border border-[#9b39df] text-white text-[10px] comfort:text-[11.5px] font-black uppercase tracking-[3px]">
                Welcome Back
              </div>
              <h1 className="text-center text-[26px] font-black uppercase tracking-tight leading-[1.15]">
                Enter Your<br />Beta Pass
              </h1>
              <p className="text-center text-[13px] comfort:text-[14px] leading-relaxed text-[#A8A8B8] max-w-[300px] mx-auto">
                The 4–6 digits you picked when you joined. Gets you back into your crate on this device.
              </p>

              <AccessWaveform />

              <div className="h-px bg-[#47106B]/40 max-w-[300px] w-full mx-auto" />

              <form onSubmit={handlePassLogin} className="flex flex-col items-center gap-3">
                <span className="text-[10px] comfort:text-[11.5px] font-black uppercase tracking-[3px] text-[#A8A8B8]">Your Beta Pass</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={pass}
                  onChange={(e) => setPass(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="0000"
                  autoFocus
                  className="w-full h-[58px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 text-white text-center text-[24px] font-bold tracking-[8px] placeholder-[#A8A8B8]/30 focus:outline-none focus:border-[#7424A9] font-sans"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || pass.length < 4}
                  className="w-full h-[52px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[13px] comfort:text-[14px] font-extrabold uppercase tracking-[2px] disabled:opacity-50 flex items-center justify-center gap-2 mt-1"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                    <>
                      <span>Enter Crate</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <button
                type="button"
                onClick={() => { setStep('code'); setError(null); }}
                className="text-[11.5px] comfort:text-[12px] text-[#A8A8B8] hover:text-white underline decoration-dotted self-center comfort:min-h-[40px] comfort:px-3"
              >
                Use an invite code instead
              </button>
            </>
          ) : (
            <>
              <div className="self-center inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] bg-[#7424A9]/20 border border-[#7424A9]/60">
                <span className="text-[10px] comfort:text-[11.5px] font-extrabold uppercase tracking-wider text-[#c99ee8]">Code accepted</span>
              </div>
              <div className="flex flex-col gap-2.5 text-center">
                <h1 className="text-[22px] font-black uppercase tracking-tighter">One Quick Thing</h1>
                <p className="text-[13.5px] comfort:text-[14px] leading-relaxed text-[#A8A8B8]">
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
                  className="w-full h-[52px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 text-white text-center text-[16px] placeholder-[#A8A8B8]/60 focus:outline-none focus:border-[#7424A9]"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !name.trim()}
                  className="w-full h-[52px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[13px] comfort:text-[14px] font-extrabold uppercase tracking-[2px] disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                    <>
                      <span>Let's Go</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </>
          )}

          {error && (
            <p className="text-[12px] comfort:text-[13px] text-center text-[#C96470] leading-snug">{error}</p>
          )}
        </div>

        <p className="relative z-10 text-[11px] comfort:text-[12px] text-center text-[#A8A8B8]/70 leading-relaxed mt-4">
          {step === 'welcome' || step === 'code' || step === 'confirm'
            ? "Private beta · invite-only · one tester per code"
            : step === 'pass'
              ? "Forgot it? Ask whoever invited you to look it up."
              : "This only happens once on this device."}
        </p>
      </div>
    </div>
  );
};
