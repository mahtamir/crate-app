import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Loader2, Lock, Copy, Check } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';

const KEY_STORAGE = 'crate.admin.key.v1';

interface Overview {
  totalDevices: number;
  activeThisWeek: number;
  searchesThisWeek: number;
  devices: { name: string; invitedBy: string; status: 'active' | 'inactive'; lastActive: string; code: string }[];
  pendingCodes: { code: string; label: string; kind: 'personal' | 'referral' }[];
}

function linkFor(code: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('invite', code);
  return url.toString();
}

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export const AdminDashboard: React.FC = () => {
  const [key, setKey] = useState<string | null>(() => {
    try { return localStorage.getItem(KEY_STORAGE); } catch { return null; }
  });
  const [passwordInput, setPasswordInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copyFailedCode, setCopyFailedCode] = useState<string | null>(null);

  const load = (adminKey: string) => {
    setIsLoading(true);
    setError(null);
    axios
      .get('/api/admin/overview', { headers: { 'x-admin-key': adminKey } })
      .then((res) => {
        setOverview(res.data);
        try { localStorage.setItem(KEY_STORAGE, adminKey); } catch {}
        setKey(adminKey);
      })
      .catch(() => {
        setError('Wrong password.');
        try { localStorage.removeItem(KEY_STORAGE); } catch {}
        setKey(null);
      })
      .finally(() => setIsLoading(false));
  };

  useEffect(() => {
    if (key) load(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateCode = (e?: React.FormEvent) => {
    e?.preventDefault();
    const label = newLabel.trim();
    if (!label || !key) return;
    setIsCreating(true);
    axios
      .post('/api/admin/create-code', { label }, { headers: { 'x-admin-key': key } })
      .then(() => {
        setNewLabel('');
        load(key);
      })
      .catch(() => setError("Couldn't create that code."))
      .finally(() => setIsCreating(false));
  };

  const handleCopy = async (code: string) => {
    const ok = await copyToClipboard(linkFor(code));
    if (ok) {
      setCopiedCode(code);
      setCopyFailedCode(null);
      setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 1800);
    } else {
      setCopyFailedCode(code);
    }
  };

  const handleResetCode = (code: string, name: string) => {
    if (!key) return;
    if (!window.confirm(`Let "${name}" back in with their same code on a new device? Do this if they lost access (new phone, cleared browser data, etc).`)) return;
    axios
      .post('/api/admin/reset-code', { code }, { headers: { 'x-admin-key': key } })
      .then(() => load(key))
      .catch(() => setError("Couldn't reset that code."));
  };

  if (!key) {
    return (
      <div className="flex justify-center min-h-screen bg-[#020904] text-white antialiased font-sans">
        <div className="w-full max-w-[390px] min-h-[100dvh] flex flex-col items-center justify-center gap-5 px-6">
          <Lock className="w-6 h-6 text-[#A8A8B8]" />
          <form
            onSubmit={(e) => { e.preventDefault(); if (passwordInput) load(passwordInput); }}
            className="w-full flex flex-col gap-3"
          >
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Admin password"
              autoFocus
              className="w-full h-[46px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 text-white text-center text-[14px] focus:outline-none focus:border-[#7424A9]"
            />
            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-[46px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[12.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Enter'}
            </button>
            {error && <p className="text-[12px] text-center text-[#C96470]">{error}</p>}
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#020904] text-white antialiased font-sans flex justify-center">
      <div className="w-full max-w-[960px] px-6 py-8 flex flex-col gap-6">
        <div>
          <h1 className="text-[19px] font-black uppercase tracking-tighter">Crate — Beta Dashboard</h1>
          <p className="text-[11.5px] text-[#A8A8B8] mt-0.5">Only visible to you.</p>
        </div>

        {!overview ? (
          <div className="flex items-center justify-center py-16 text-[#A8A8B8]"><Loader2 className="w-5 h-5 animate-spin" /></div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3.5">
              <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
                <div className="text-[26px] font-black">{overview.totalDevices}</div>
                <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">Total testers</div>
              </div>
              <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
                <div className="text-[26px] font-black text-[#2ebd54]">{overview.activeThisWeek}</div>
                <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">Active this week</div>
              </div>
              <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
                <div className="text-[26px] font-black">{overview.searchesThisWeek}</div>
                <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">Searches this week</div>
              </div>
            </div>

            <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-3">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Create a new invite code</span>
              <form onSubmit={handleCreateCode} className="flex gap-2">
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Who is this for? e.g. Hossein"
                  className="flex-1 h-[38px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3 text-white text-[12.5px] focus:outline-none focus:border-[#7424A9]"
                />
                <button
                  type="submit"
                  disabled={isCreating || !newLabel.trim()}
                  className="h-[38px] px-4 bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[11.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isCreating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Create'}
                </button>
              </form>

              {overview.pendingCodes.length > 0 && (
                <div className="flex flex-col gap-1.5 mt-1">
                  {overview.pendingCodes.map((c) => (
                    <div key={c.code} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#041208] border border-[#47106B]/40 rounded-[4px]">
                        <div className="min-w-0">
                          <span className="text-[12px] font-bold">{c.label}</span>
                          <span className="text-[10px] text-[#A8A8B8] ml-2 uppercase tracking-wider">{c.kind}</span>
                          <div className="text-[10.5px] font-mono text-[#c99ee8] truncate">{c.code}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(c.code)}
                          className="shrink-0 w-8 h-8 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white"
                          aria-label="Copy invite link"
                        >
                          {copiedCode === c.code ? <Check className="w-3.5 h-3.5 text-[#2ebd54]" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      {copyFailedCode === c.code && (
                        <div className="flex flex-col gap-1 px-1">
                          <span className="text-[10.5px] text-[#C96470]">Couldn't copy automatically - select the link below and copy it by hand.</span>
                          <input
                            type="text"
                            readOnly
                            value={linkFor(c.code)}
                            onFocus={(e) => e.currentTarget.select()}
                            className="w-full h-8 bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-2.5 text-[11px] font-mono text-[#c99ee8]"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] overflow-hidden">
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="border-b-[1.5px] border-[#47106B]/40">
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Name</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Invited by</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Status</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Last active</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold"></th>
                  </tr>
                </thead>
                <tbody>
                  {overview.devices.map((d, i) => (
                    <tr key={i} className={i !== overview.devices.length - 1 ? 'border-b border-[#47106B]/20' : ''}>
                      <td className="px-4 py-2.5 font-bold">{d.name}</td>
                      <td className="px-4 py-2.5 text-[#c99ee8]">{d.invitedBy}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-[3px] text-[10.5px] font-extrabold uppercase ${
                            d.status === 'active' ? 'bg-[#2ebd54]/15 text-[#2ebd54]' : 'bg-[#A8A8B8]/12 text-[#A8A8B8]'
                          }`}
                        >
                          {d.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[#A8A8B8]">{timeAgo(d.lastActive)}</td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => handleResetCode(d.code, d.name)}
                          className="text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] hover:text-white underline decoration-dotted"
                          title="Let them redeem this code again on a new device"
                        >
                          Reset access
                        </button>
                      </td>
                    </tr>
                  ))}
                  {overview.devices.length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-6 text-center text-[#A8A8B8]">No testers yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
