import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Loader2 } from 'lucide-react';

/**
 * Mahta's Pick (admin only, CRATE_NEW_HOME). No schedule: set it whenever, replace it whenever,
 * clear it early if you want. It expires on its own after 24h either way - see db.getDailyPick.
 * Resolved through the same search pipeline as a real search, so anything findable works here.
 */

interface PickState {
  track: { artist: string; title: string; coverArt: string | null } | null;
  note: string | null;
  setAt: string;
}

function hoursLeft(setAt: string): number {
  const ageMs = Date.now() - new Date(setAt).getTime();
  return Math.max(0, Math.ceil(24 - ageMs / 3600000));
}

export const PickPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const headers = { 'x-admin-key': adminKey };
  const [current, setCurrent] = useState<PickState | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [artists, setArtists] = useState<{ artist: string; addedAt: string }[]>([]);
  const [artistsLoading, setArtistsLoading] = useState(true);
  const [artistInput, setArtistInput] = useState('');
  const [artistBusy, setArtistBusy] = useState(false);
  const [artistError, setArtistError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    axios.get('/api/admin/daily-pick', { headers })
      .then((r) => setCurrent(r.data?.pick ?? null))
      .catch(() => setError('Could not load. Check the password.'))
      .finally(() => setLoading(false));
  };

  const loadArtists = () => {
    setArtistsLoading(true);
    axios.get('/api/admin/curated-artists', { headers })
      .then((r) => setArtists(r.data?.artists ?? []))
      .catch(() => setArtistError('Could not load the artist pool.'))
      .finally(() => setArtistsLoading(false));
  };

  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(loadArtists, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAddArtist = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!artistInput.trim()) return;
    setArtistBusy(true);
    setArtistError(null);
    axios.post('/api/admin/curated-artists', { artist: artistInput.trim() }, { headers })
      .then(() => { setArtistInput(''); loadArtists(); })
      .catch((e) => setArtistError(e?.response?.data?.error ?? "Couldn't add that."))
      .finally(() => setArtistBusy(false));
  };

  const handleRemoveArtist = (name: string) => {
    setArtistBusy(true);
    axios.post('/api/admin/curated-artists/remove', { artist: name }, { headers })
      .then(loadArtists)
      .catch(() => setArtistError('Could not remove it.'))
      .finally(() => setArtistBusy(false));
  };

  const handleSet = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    axios.post('/api/admin/daily-pick', { query: query.trim(), note: note.trim() || undefined }, { headers })
      .then(() => { setQuery(''); setNote(''); load(); })
      .catch((e) => setError(e?.response?.data?.error ?? "Couldn't set that."))
      .finally(() => setBusy(false));
  };

  const handleClear = () => {
    setBusy(true);
    axios.post('/api/admin/daily-pick/clear', {}, { headers })
      .then(load)
      .catch(() => setError('Could not clear it.'))
      .finally(() => setBusy(false));
  };

  const field = 'h-9 bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-2.5 text-white text-[12.5px] focus:outline-none focus:border-[#7424A9]';

  return (
    <div className="flex flex-col gap-5 max-w-md">
      <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">How this works</div>
        <p className="text-[12px] text-[#A8A8B8] leading-snug">
          No schedule - set a track whenever you feel like it. Testers see it on home for 24 hours, then it quietly
          disappears on its own unless you replace it. It's never used as a search seed, just shown as a gift.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-10 text-[#A8A8B8]"><Loader2 className="w-5 h-5 animate-spin" /></div>
      ) : (
        <>
          <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8] mb-2">Right now</div>
            {current?.track ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-white truncate">{current.track.title}</div>
                  <div className="text-[11.5px] text-[#A8A8B8] truncate">{current.track.artist}</div>
                  <div className="text-[10.5px] text-[#2ebd54] mt-1">{hoursLeft(current.setAt)}h left on home</div>
                </div>
                <button type="button" onClick={handleClear} disabled={busy}
                  className="shrink-0 h-8 px-3 rounded-[4px] border-[1.5px] border-[#C96470] text-[#C96470] text-[10.5px] font-bold uppercase tracking-wider hover:bg-[#C96470]/10 disabled:opacity-50">
                  Clear now
                </button>
              </div>
            ) : (
              <p className="text-[12px] text-[#A8A8B8]">Nothing set - home shows no pick right now.</p>
            )}
          </div>

          <form onSubmit={handleSet} className="flex flex-col gap-2.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Set a new pick</div>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Artist and track title…"
              className={field}
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (why you picked it)"
              maxLength={140}
              className={field}
            />
            <button type="submit" disabled={busy || !query.trim()}
              className="h-9 rounded-[4px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] text-white text-[12px] font-extrabold uppercase tracking-wider disabled:opacity-50">
              {busy ? 'Setting…' : 'Set as today’s pick'}
            </button>
            {error && <p className="text-[12px] text-[#C96470]">{error}</p>}
          </form>

          <div className="border-t-[1.5px] border-[#47106B]/40 pt-5 flex flex-col gap-2.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Artists worth digging into (home door)</div>
            <p className="text-[12px] text-[#A8A8B8] leading-snug">
              Hand-pick the pool. Home shows up to 10 of these, reshuffled once a day - add as many as you want, it never
              shows more than 10 at once.
            </p>
            <form onSubmit={handleAddArtist} className="flex gap-2">
              <input
                type="text"
                value={artistInput}
                onChange={(e) => setArtistInput(e.target.value)}
                placeholder="Artist name…"
                className={field + ' flex-1'}
              />
              <button type="submit" disabled={artistBusy || !artistInput.trim()}
                className="h-9 px-3.5 rounded-[4px] bg-[#1F6131] border-[1.5px] border-[#2ebd54] text-white text-[11.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 shrink-0">
                Add
              </button>
            </form>
            {artistError && <p className="text-[12px] text-[#C96470]">{artistError}</p>}
            {artistsLoading ? (
              <div className="flex items-center justify-center py-6 text-[#A8A8B8]"><Loader2 className="w-4 h-4 animate-spin" /></div>
            ) : artists.length === 0 ? (
              <p className="text-[12px] text-[#A8A8B8]">No artists in the pool yet - the home door stays empty until you add some.</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {artists.map((a) => (
                  <div key={a.artist} className="flex items-center justify-between h-9 px-2.5 rounded-[4px] bg-[#041208]/90 border-[1.5px] border-[#47106B]">
                    <span className="text-[12.5px] text-white truncate">{a.artist}</span>
                    <button type="button" onClick={() => handleRemoveArtist(a.artist)} disabled={artistBusy}
                      className="text-[10.5px] font-bold uppercase text-[#C96470] hover:text-[#e08a98] disabled:opacity-50 shrink-0 ml-2">
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
