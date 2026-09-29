import React, { useEffect, useRef, useState } from 'react';
import { X, Camera } from 'lucide-react';
import {
  submitFeedback,
  fetchMyFeedback,
  fetchBroadcasts,
  isDismissed,
  dismiss,
  hasUnseenInbox,
  FeedbackCategory,
  MyFeedbackMessage,
  Broadcast,
} from '../lib/feedback';

interface FeedbackBubbleProps {
  deviceId: string;
  hasDockedPlayer: boolean;
}

type Stage = 'closed' | 'inbox' | 'choose' | 'compose' | 'sending' | 'sent';

const CATEGORIES: { value: FeedbackCategory; emoji: string; label: string }[] = [
  { value: 'bug', emoji: '🐛', label: 'Found something broken' },
  { value: 'idea', emoji: '💡', label: 'Have an idea' },
  { value: 'hello', emoji: '💬', label: 'Just want to say something' },
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

const MAX_ATTACHMENT_DIMENSION = 1600;

/**
 * A phone-camera photo can be several megabytes straight off the library, and this app sends
 * attachments as base64 JSON - full resolution meant a slow send for what's usually just a
 * screenshot someone needs to glance at. Downscaling and re-encoding as JPEG on-device keeps the
 * screenshot perfectly legible while cutting typical uploads down to a few hundred KB.
 */
function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, MAX_ATTACHMENT_DIMENSION / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No canvas context'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not load image'));
    };
    img.src = objectUrl;
  });
}

export const FeedbackBubble: React.FC<FeedbackBubbleProps> = ({ deviceId, hasDockedPlayer }) => {
  const [stage, setStage] = useState<Stage>('closed');
  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const [message, setMessage] = useState('');
  const [attachment, setAttachment] = useState<{ dataUrl: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [myMessages, setMyMessages] = useState<MyFeedbackMessage[]>([]);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [hasUnread, setHasUnread] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadMine = () => {
    Promise.all([fetchMyFeedback(deviceId).catch(() => []), fetchBroadcasts(deviceId).catch(() => [])]).then(([messages, bc]) => {
      setMyMessages(messages);
      setBroadcasts(bc);
      setHasUnread(hasUnseenInbox(messages, bc));
    });
  };

  useEffect(() => {
    loadMine();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  // A reply/announcement only needs to be seen once - after that it's dismissed for good so the
  // inbox doesn't pile up. Pending messages (no reply yet) are never dismissed; they stay until
  // replied so a tester always knows something's still in queue.
  const visibleReplies = myMessages.filter((m) => !m.adminReply || !isDismissed(m.id));
  const visibleBroadcasts = broadcasts.filter((b) => !isDismissed(b.id));

  // Leaving the inbox (closing it, or moving on to send something new) is what "having seen it"
  // means - dismissing right when it opens would make the item vanish before it ever rendered.
  const dismissInboxIfShown = () => {
    if (stage !== 'inbox') return;
    dismiss([...myMessages.filter((m) => m.adminReply).map((m) => m.id), ...broadcasts.map((b) => b.id)]);
  };

  const reset = () => {
    dismissInboxIfShown();
    setStage('closed');
    setCategory(null);
    setMessage('');
    setAttachment(null);
    setError(null);
  };

  const goToCompose = () => {
    dismissInboxIfShown();
    setStage('choose');
  };

  const openBubble = () => {
    // Anything waiting (a reply, an announcement, or a message still pending one) lands on the
    // inbox first, instead of it sitting unseen behind the "found a bug?" picker.
    setStage(visibleReplies.length > 0 || visibleBroadcasts.length > 0 ? 'inbox' : 'choose');
    setHasUnread(false);
  };

  const handlePickCategory = (value: FeedbackCategory) => {
    setCategory(value);
    setStage('compose');
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImage(file).catch(() => readFileAsDataUrl(file));
      setAttachment({ dataUrl });
      setError(null);
    } catch {
      setError("Couldn't read that photo - try another one.");
    }
  };

  const handleSend = async () => {
    if (!category) return;
    if (!message.trim() && !attachment) {
      setError('Type something, or attach a screenshot.');
      return;
    }
    setStage('sending');
    setError(null);
    try {
      await submitFeedback(deviceId, category, message, attachment ? { kind: 'photo', dataUrl: attachment.dataUrl } : null);
      setStage('sent');
      loadMine();
      setTimeout(reset, 2200);
    } catch (err: any) {
      setError(err.response?.data?.error || "Couldn't send that - try again?");
      setStage('compose');
    }
  };

  const bubbleBottom = hasDockedPlayer ? 'calc(76px + env(safe-area-inset-bottom, 12px) + 14px)' : 'calc(env(safe-area-inset-bottom, 12px) + 16px)';
  const fadeHeight = hasDockedPlayer ? 150 : 110;

  return (
    <>
      {/* Bottom fade: sits behind the mini-player/bubble so the scrolling list fades out smoothly
          instead of being hard-clipped by the floating elements sitting on top of it. */}
      <div
        className="absolute left-0 right-0 bottom-0 pointer-events-none z-40"
        style={{
          height: fadeHeight,
          background: 'linear-gradient(to bottom, rgba(4,18,8,0) 0%, rgba(4,18,8,0.75) 55%, rgba(4,18,8,0.96) 100%)',
        }}
      />

      <button
        type="button"
        onClick={openBubble}
        className="absolute right-4 z-50 w-[54px] h-[54px] rounded-full flex items-center justify-center gap-1 cursor-pointer"
        style={{
          bottom: bubbleBottom,
          background: 'rgba(0,0,0,0.2)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          border: '1px solid #333333',
          boxShadow: '0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.06)',
        }}
        aria-label="Send feedback"
        title={hasUnread ? 'Mahta replied to your message' : 'Found a bug or have an idea?'}
      >
        <span className="w-[5px] h-[5px] rounded-full bg-[#d8d8d8] opacity-50 translate-y-[1px]" />
        <span className="w-[5px] h-[5px] rounded-full bg-[#d8d8d8] opacity-95 -translate-y-[2px]" />
        <span className="w-[5px] h-[5px] rounded-full bg-[#d8d8d8] opacity-70" />
        {hasUnread && (
          <span className="absolute -top-0.5 -right-0.5 flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#2ebd54] opacity-75" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-[#2ebd54] border-[1.5px] border-[#020904]" />
          </span>
        )}
      </button>

      {stage !== 'closed' && (
        <div className="fixed inset-0 z-[60] flex justify-center bg-black/70" onClick={stage === 'sending' ? undefined : reset}>
          <div
            className="w-full max-w-[390px] bg-[#041208] border-[1.5px] border-[#47106B] border-b-0 mt-auto px-5 pt-2.5 pb-[30px]"
            onClick={(e) => e.stopPropagation()}
            style={{ marginTop: 'auto', borderTopLeftRadius: 4, borderTopRightRadius: 4 }}
          >
            <div className="relative flex justify-center mb-4">
              <div className="w-12 h-1.5 rounded-full bg-[#47106B]" />
              {stage !== 'sending' && (
                <button
                  type="button"
                  onClick={reset}
                  className="absolute right-0 -top-1.5 w-[26px] h-[26px] rounded-full bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center text-[#A8A8B8] hover:text-white"
                  aria-label="Close"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {stage === 'inbox' && (
              <>
                <div className="text-[21px] font-black uppercase tracking-tight mb-1.5">Your messages</div>
                <p className="text-[13px] text-[#A8A8B8] mb-4 leading-relaxed">New replies and updates - this clears once you've seen it.</p>
                <div className="flex flex-col gap-2.5 max-h-[45vh] overflow-y-auto mb-3.5">
                  {visibleBroadcasts.map((b) => (
                    <div key={b.id} className="bg-[#1a1a2e] border-[1.5px] border-[#2ebd54]/60 rounded-[4px] p-3.5">
                      <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#2ebd54] mb-1.5">
                        {b.deviceId ? '💬 From Mahta, just for you' : '📣 From Mahta, to everyone'}
                      </div>
                      <p className="text-[13px] text-white leading-relaxed">{b.message}</p>
                    </div>
                  ))}
                  {visibleReplies.map((m) => (
                    <div key={m.id} className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-3.5">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-[14px]">{CATEGORIES.find((c) => c.value === m.category)?.emoji}</span>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">
                          {new Date(m.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      {m.message && <p className="text-[13px] text-white leading-relaxed">{m.message}</p>}
                      {m.adminReply ? (
                        <div className="mt-2.5 pl-3 border-l-[2px] border-[#2ebd54]">
                          <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#2ebd54] mb-0.5">Mahta replied</div>
                          <p className="text-[12.5px] text-[#A8A8B8] leading-relaxed">{m.adminReply}</p>
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#A8A8B8]/60 italic mt-1.5">No reply yet</p>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={goToCompose}
                  className="w-full h-12 bg-[#1a1a2e] border-[1.5px] border-[#A8A8B8] rounded-[4px] text-white text-[13px] font-extrabold uppercase tracking-[1.5px]"
                >
                  + Send something new
                </button>
              </>
            )}

            {stage === 'choose' && (
              <>
                <div className="text-[21px] font-black uppercase tracking-tight mb-1.5">Hey yo 👋</div>
                <p className="text-[13px] text-[#A8A8B8] mb-5 leading-relaxed">Found a bug or have an idea? Let me know.</p>
                <div className="flex flex-col gap-2">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => handlePickCategory(c.value)}
                      className="flex items-center gap-3 px-3.5 py-3.5 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] text-left hover:border-[#7424A9]"
                    >
                      <span className="text-[19px]">{c.emoji}</span>
                      <span className="text-[14px] font-bold text-white">{c.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {(stage === 'compose' || stage === 'sending') && category && (
              <>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#A8A8B8] mb-3.5">
                  <span className="text-[14px]">{CATEGORIES.find((c) => c.value === category)?.emoji}</span>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-white">
                    {CATEGORIES.find((c) => c.value === category)?.label}
                  </span>
                </div>

                <p className="text-[12.5px] text-[#A8A8B8] mb-3 leading-relaxed">
                  Send me a screenshot or just type it out — I'll work on it and let you know.
                </p>

                <textarea
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    setError(null);
                  }}
                  disabled={stage === 'sending'}
                  placeholder="What's up?"
                  rows={4}
                  className="w-full bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-3 text-white text-[14px] placeholder:text-[#A8A8B8]/50 focus:outline-none focus:border-[#7424A9] resize-none"
                />

                {attachment && (
                  <div className="mt-2 flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 text-[11.5px] text-[#2ebd54] font-bold">
                      <span>✓ Photo attached</span>
                      <button type="button" onClick={() => setAttachment(null)} className="text-[#A8A8B8] hover:text-white underline decoration-dotted">
                        remove
                      </button>
                    </div>
                    <img src={attachment.dataUrl} alt="Attached screenshot" className="max-h-32 rounded-[4px] border-[1.5px] border-[#47106B] object-contain" />
                  </div>
                )}

                <div className="flex items-center gap-2 mt-3">
                  {/* No `capture` attribute here on purpose - that forces straight to the camera on
                      most mobile browsers and skips the photo library, which is exactly where a
                      screenshot of a bug lives. This gives the normal library/camera/files picker. */}
                  <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoChange} />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={stage === 'sending'}
                    className="w-[38px] h-[38px] rounded-[4px] bg-[#1a1a2e] border-[1.5px] border-[#47106B] flex items-center justify-center text-[#A8A8B8] hover:text-white shrink-0"
                    aria-label="Attach a photo"
                    title="Attach a photo"
                  >
                    <Camera className="w-[17px] h-[17px]" />
                  </button>
                </div>

                {error && <p className="text-[12px] text-[#C96470] mt-3">{error}</p>}

                <button
                  type="button"
                  onClick={handleSend}
                  disabled={stage === 'sending'}
                  className="w-full h-12 mt-4 bg-[#1a1a2e] border-[1.5px] border-[#A8A8B8] rounded-[4px] text-white text-[13px] font-extrabold uppercase tracking-[1.5px] disabled:opacity-50"
                >
                  {stage === 'sending' ? 'Sending…' : 'Send'}
                </button>
              </>
            )}

            {stage === 'sent' && (
              <div className="flex flex-col items-center text-center py-2">
                <div className="w-[52px] h-[52px] rounded-full bg-[#1a1a2e] border-[1.5px] border-[#A8A8B8] flex items-center justify-center mb-4">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                </div>
                <div className="text-[16px] font-black uppercase tracking-tight text-white mb-2">You're in Mahta's inbox now.</div>
                <div className="text-[13px] text-[#A8A8B8] leading-relaxed">Keep sending stuff — don't let her rest 😃</div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
