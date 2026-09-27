import React, { useState } from 'react';
import { Loader2, ArrowRight } from 'lucide-react';
import { setDevicePass, DeviceInfo } from '../lib/access';
import { CrateLogo } from './CrateLogo';
import { AccessWaveform } from './AccessWaveform';

interface SetPassScreenProps {
  device: DeviceInfo;
  onDone: () => void;
}

/**
 * Asks a tester to pick the short number they'll use to get back into the beta elsewhere. Shown
 * once to anyone without one, which includes the testers who joined before passes existed.
 */
export const SetPassScreen: React.FC<SetPassScreenProps> = ({ device, onDone }) => {
  const [pass, setPass] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (pass.length < 4) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await setDevicePass(device.deviceId, pass);
      onDone();
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't save that. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex justify-center min-h-screen bg-[#020904] text-white antialiased font-sans">
      <div className="w-full max-w-[390px] min-h-[100dvh] flex flex-col bg-[#041208] border-x-[1.5px] border-[#47106B] px-6 py-12 relative overflow-hidden">
        <div className="absolute -top-20 -right-20 w-[220px] h-[220px] bg-[#7424A9] opacity-20 blur-[70px] rounded-full pointer-events-none" />
        <div className="absolute -bottom-24 -left-16 w-[200px] h-[200px] bg-[#1F6131] opacity-15 blur-[70px] rounded-full pointer-events-none" />

        <div className="flex items-center justify-center gap-2 mb-8 relative z-10">
          <CrateLogo size={32} />
          <span className="text-[19px] font-black tracking-tighter uppercase">Crate</span>
        </div>

        <div className="flex-1 flex flex-col justify-center gap-5 relative z-10">
          <div className="self-center px-3 py-1.5 rounded-[3px] bg-[#7424A9] border border-[#9b39df] text-white text-[10px] font-black uppercase tracking-[3px]">
            You're In, {device.name}
          </div>
          <h1 className="text-center text-[26px] font-black uppercase tracking-tight leading-[1.15]">
            A Private AI Beta<br />For DJs Who Dig Deeper
          </h1>
          <p className="text-center text-[13px] leading-relaxed text-[#A8A8B8] max-w-[300px] mx-auto">
            No algorithm pushing the same overplayed tracks. Real sound matching — tempo, key, energy — so the deep cuts find <span className="text-white font-semibold">you</span> first.
          </p>

          <AccessWaveform />

          <div className="h-px bg-[#47106B]/40 max-w-[300px] w-full mx-auto" />

          <form onSubmit={handleSubmit} className="flex flex-col items-center gap-3">
            <span className="text-[10px] font-black uppercase tracking-[3px] text-[#A8A8B8]">Choose Your Beta Pass</span>
            <span className="-mt-1.5 text-[11.5px] text-[#A8A8B8]">4–6 digits</span>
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
            <p className="text-[12px] text-center text-[#A8A8B8] leading-snug max-w-[290px]">
              You'll need it for your next entry — on any phone or browser.
            </p>
            <button
              type="submit"
              disabled={isSubmitting || pass.length < 4}
              className="w-full h-[52px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[13px] font-extrabold uppercase tracking-[2px] disabled:opacity-50 flex items-center justify-center gap-2 mt-1"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : (
                <>
                  <span>Save My Pass</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {error && <p className="text-[12px] text-center text-[#C96470] leading-snug">{error}</p>}
        </div>

        <p className="relative z-10 text-[11px] text-center text-[#A8A8B8]/70 leading-relaxed mt-4">
          Write it down — you'll need it on your other devices
        </p>
      </div>
    </div>
  );
};
