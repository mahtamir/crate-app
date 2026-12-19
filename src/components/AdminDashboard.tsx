import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { LabPanel } from './LabPanel';
import { GrowthPanel } from './GrowthPanel';
import { OutreachPanel } from './OutreachPanel';
import { PickPanel } from './PickPanel';
import { PickHeartsPanel } from './PickHeartsPanel';
import { Loader2, Lock, Copy, Check, Share2, Trash2, Image as ImageIcon, Mic } from 'lucide-react';
import { copyToClipboard } from '../lib/clipboard';
import { buildInviteUrl } from '../lib/access';

interface FeedbackMessage {
  id: string;
  deviceId: string;
  testerName: string;
  category: 'bug' | 'idea' | 'hello';
  message: string;
  attachmentKind: 'photo' | 'voice' | null;
  attachmentUrl: string | null;
  status: 'new' | 'seen' | 'done';
  adminReply: string | null;
  repliedAt: string | null;
  createdAt: string;
}

const CATEGORY_LABEL: Record<FeedbackMessage['category'], string> = {
  bug: '🐛 Bug',
  idea: '💡 Idea',
  hello: '💬 Hello',
};

interface BroadcastRow {
  id: string;
  message: string;
  createdAt: string;
}

const BroadcastPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const [broadcasts, setBroadcasts] = useState<BroadcastRow[]>([]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const load = () => {
    axios.get('/api/admin/broadcasts', { headers: { 'x-admin-key': adminKey } }).then((res) => setBroadcasts(res.data.broadcasts)).catch(() => {});
  };

  useEffect(load, [adminKey]);

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    const message = draft.trim();
    if (!message) return;
    setIsSending(true);
    setSent(false);
    axios
      .post('/api/admin/broadcast', { message }, { headers: { 'x-admin-key': adminKey } })
      .then(() => {
        setDraft('');
        setSent(true);
        load();
        setTimeout(() => setSent(false), 2000);
      })
      .finally(() => setIsSending(false));
  };

  const handleSaveEdit = (id: string) => {
    const message = editDraft.trim();
    if (!message) return;
    axios
      .post(`/api/admin/broadcast/${id}/edit`, { message }, { headers: { 'x-admin-key': adminKey } })
      .then(() => {
        setEditingId(null);
        load();
      });
  };

  const handleDelete = (id: string) => {
    if (!window.confirm("Delete this announcement? Testers who haven't seen it yet won't see it at all.")) return;
    axios.post(`/api/admin/broadcast/${id}/delete`, {}, { headers: { 'x-admin-key': adminKey } }).then(load);
  };

  return (
    <div className="bg-[#1a1a2e] border-[1.5px] border-[#2ebd54]/60 rounded-[4px] p-4 flex flex-col gap-3">
      <div>
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#2ebd54]">📣 Message everyone</span>
        <p className="text-[11px] text-[#A8A8B8] mt-0.5">Shows up in every tester's feedback bubble - good for "shipped a fix" updates.</p>
      </div>
      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="e.g. Fixed the search bug from earlier - try it now!"
          className="flex-1 h-[38px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3 text-white text-[16px] focus:outline-none focus:border-[#7424A9]"
        />
        <button
          type="submit"
          disabled={isSending || !draft.trim()}
          className="h-[38px] px-4 bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[11.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center gap-1.5"
        >
          {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : sent ? 'Sent!' : 'Send to all'}
        </button>
      </form>
      {broadcasts.length > 0 && (
        <div className="flex flex-col gap-2 pt-1">
          {broadcasts.map((b) =>
            editingId === b.id ? (
              <div key={b.id} className="flex gap-2">
                <input
                  type="text"
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  autoFocus
                  className="flex-1 h-[34px] bg-[#041208]/90 border-[1.5px] border-[#7424A9] rounded-[4px] px-2.5 text-white text-[13px] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleSaveEdit(b.id)}
                  className="h-[34px] px-3 bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[10.5px] font-extrabold uppercase"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="h-[34px] px-3 bg-transparent border-[1.5px] border-[#47106B] rounded-[4px] text-[#A8A8B8] text-[10.5px] font-extrabold uppercase"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div key={b.id} className="text-[11.5px] text-[#A8A8B8] flex items-start gap-2 group">
                <span className="shrink-0 text-[10px] font-mono mt-0.5">{new Date(b.createdAt).toLocaleDateString()}</span>
                <span className="text-white flex-1">{b.message}</span>
                <button
                  type="button"
                  onClick={() => { setEditingId(b.id); setEditDraft(b.message); }}
                  className="shrink-0 text-[10px] font-bold uppercase text-[#A8A8B8] hover:text-white underline decoration-dotted"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(b.id)}
                  className="shrink-0 text-[10px] font-bold uppercase text-[#C96470] hover:text-white underline decoration-dotted"
                >
                  Delete
                </button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};

const FeedbackInbox: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const [messages, setMessages] = useState<FeedbackMessage[] | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);

  const load = () => {
    axios
      .get('/api/admin/feedback', { headers: { 'x-admin-key': adminKey } })
      .then((res) => setMessages(res.data.messages))
      .catch(() => setMessages([]));
  };

  useEffect(load, [adminKey]);

  useEffect(() => {
    if (!messages) return;
    for (const m of messages) {
      if (m.status === 'new') axios.post(`/api/admin/feedback/${m.id}/seen`, {}, { headers: { 'x-admin-key': adminKey } }).catch(() => {});
    }
  }, [messages, adminKey]);

  const handleReply = (id: string) => {
    const reply = (replyDrafts[id] || '').trim();
    if (!reply) return;
    setSendingId(id);
    axios
      .post(`/api/admin/feedback/${id}/reply`, { reply }, { headers: { 'x-admin-key': adminKey } })
      .then(() => {
        setReplyDrafts((prev) => ({ ...prev, [id]: '' }));
        setEditingReplyId(null);
        load();
      })
      .finally(() => setSendingId(null));
  };

  const handleClearReply = (id: string) => {
    if (!window.confirm("Delete your reply? If they haven't seen it yet, they never will.")) return;
    axios.post(`/api/admin/feedback/${id}/reply/clear`, {}, { headers: { 'x-admin-key': adminKey } }).then(load);
  };

  if (!messages) {
    return <div className="flex items-center justify-center py-16 text-[#A8A8B8]"><Loader2 className="w-5 h-5 animate-spin" /></div>;
  }

  if (messages.length === 0) {
    return <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-4 py-6 text-center text-[#A8A8B8] text-[12.5px]">No feedback yet.</div>;
  }

  return (
    <div className="flex flex-col gap-3">
      {messages.map((m) => (
        <div key={m.id} className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-extrabold uppercase tracking-wider">{CATEGORY_LABEL[m.category]}</span>
              <span className="text-[11.5px] text-[#c99ee8] font-bold">{m.testerName}</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-[3px] text-[10px] font-extrabold uppercase ${
                m.status === 'done' ? 'bg-[#2ebd54]/15 text-[#2ebd54]' : m.status === 'seen' ? 'bg-[#A8A8B8]/12 text-[#A8A8B8]' : 'bg-[#7424A9]/20 text-[#c99ee8]'
              }`}
            >
              {m.status}
            </span>
          </div>

          {m.message && <p className="text-[13px] text-white leading-relaxed whitespace-pre-wrap">{m.message}</p>}

          {m.attachmentUrl && m.attachmentKind === 'photo' && (
            <a href={`${m.attachmentUrl}?key=${encodeURIComponent(adminKey)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[11.5px] text-[#A8A8B8] hover:text-white underline decoration-dotted w-fit">
              <ImageIcon className="w-3.5 h-3.5" /> View photo
            </a>
          )}
          {m.attachmentUrl && m.attachmentKind === 'voice' && (
            <audio controls src={`${m.attachmentUrl}?key=${encodeURIComponent(adminKey)}`} className="h-9 max-w-full" />
          )}

          <span className="text-[10.5px] text-[#A8A8B8]">{new Date(m.createdAt).toLocaleString()}</span>

          {m.adminReply && editingReplyId !== m.id ? (
            <div className="mt-1 pl-3 border-l-[2px] border-[#2ebd54] flex flex-col gap-1.5">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#2ebd54] mb-0.5">Your reply</div>
              <p className="text-[12.5px] text-[#A8A8B8]">{m.adminReply}</p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => { setEditingReplyId(m.id); setReplyDrafts((prev) => ({ ...prev, [m.id]: m.adminReply || '' })); }}
                  className="text-[10px] font-bold uppercase text-[#A8A8B8] hover:text-white underline decoration-dotted w-fit"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleClearReply(m.id)}
                  className="text-[10px] font-bold uppercase text-[#C96470] hover:text-white underline decoration-dotted w-fit"
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2 mt-1">
              <input
                type="text"
                value={replyDrafts[m.id] || ''}
                onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))}
                placeholder="Reply..."
                autoFocus={editingReplyId === m.id}
                className="flex-1 h-9 bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3 text-white text-[13px] focus:outline-none focus:border-[#7424A9]"
              />
              <button
                type="button"
                onClick={() => handleReply(m.id)}
                disabled={sendingId === m.id || !(replyDrafts[m.id] || '').trim()}
                className="h-9 px-3.5 bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[11px] font-extrabold uppercase tracking-wider disabled:opacity-50"
              >
                {sendingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : editingReplyId === m.id ? 'Save' : 'Send'}
              </button>
              {editingReplyId === m.id && (
                <button
                  type="button"
                  onClick={() => setEditingReplyId(null)}
                  className="h-9 px-3 bg-transparent border-[1.5px] border-[#47106B] rounded-[4px] text-[#A8A8B8] text-[11px] font-extrabold uppercase"
                >
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

const KEY_STORAGE = 'crate.admin.key.v1';

interface CodeRow {
  code: string;
  label: string;
  kind: 'personal' | 'referral';
  invitedBy: string;
  status: 'not_started' | 'active' | 'inactive';
  lastActive: string | null;
  createdAt: string;
  pass: string | null;
  deviceId: string | null;
  searches: number;
  saves: number;
  plays: number;
  copies: number;
  spotifyExits: number;
  quiet: boolean;
}

interface PeriodStats {
  searches: number; plays: number; saves: number; copies: number; spotifyExits: number; activeTesters: number; newTesters: number;
}
interface Trend {
  thisWeek: PeriodStats;
  lastWeek: PeriodStats;
  totals: PeriodStats;
  daily: { day: string; searches: number; plays: number; saves: number }[];
}
type Range = 'total' | 'week';

interface Overview {
  range?: Range;
  totalDevices: number;
  activeThisWeek: number;
  searchesThisWeek: number;
  totalSaves: number;
  trend?: Trend;
  rows: CodeRow[];
  /** Visitors from the portfolio link (/try), kept out of every tester number above. */
  guests?: { total: number; activeThisWeek: number; searchesThisWeek: number };
}

/** "+12 in the last 7 days" - green up, red down, grey when nothing moved. */
const Change: React.FC<{ n: number; what: string }> = ({ n, what }) => (
  <div className={`text-[10.5px] mt-1 ${n > 0 ? 'text-[#2ebd54]' : n < 0 ? 'text-[#C96470]' : 'text-[#A8A8B8]'}`}>
    {n === 0 ? `no change ${what}` : `${n > 0 ? '+' : '−'}${Math.abs(n)} ${what}`}
  </div>
);

const StatTile: React.FC<{ value: number; label: string; tone?: string; change?: { n: number; what: string } }> = ({ value, label, tone, change }) => (
  <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
    <div className={`text-[26px] font-black ${tone ?? ''}`}>{value}</div>
    <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">{label}</div>
    {change && <Change n={change.n} what={change.what} />}
  </div>
);

/** Searches for each of the last 7 days (UTC), as plain bars. A day with nothing logged is a flat 0. */
const DailyBars: React.FC<{ days: Trend['daily'] }> = ({ days }) => {
  const max = Math.max(1, ...days.map((d) => d.searches));
  return (
    <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8] mb-3">Searches per day, last 7 days</div>
      <div className="flex items-end gap-2 h-[72px]">
        {days.map((d) => (
          <div key={d.day} className="flex-1 flex flex-col items-center justify-end h-full gap-1" title={`${d.day}: ${d.searches} searches, ${d.plays} plays, ${d.saves} saves`}>
            <span className="text-[10px] tabular-nums text-[#c99ee8]">{d.searches}</span>
            <div className="w-full bg-[#7424A9] rounded-[2px]" style={{ height: `${Math.max(2, Math.round((d.searches / max) * 44))}px` }} />
          </div>
        ))}
      </div>
      <div className="flex gap-2 mt-1.5">
        {days.map((d) => <span key={d.day} className="flex-1 text-center text-[9.5px] text-[#A8A8B8]">{d.day.slice(5)}</span>)}
      </div>
    </div>
  );
};

const linkFor = buildInviteUrl;

const StatusBadge: React.FC<{ status: CodeRow['status'] }> = ({ status }) => (
  <span
    className={`px-2 py-0.5 rounded-[3px] text-[10.5px] font-extrabold uppercase whitespace-nowrap ${
      status === 'active'
        ? 'bg-[#2ebd54]/15 text-[#2ebd54]'
        : 'bg-[#A8A8B8]/12 text-[#A8A8B8]'
    }`}
  >
    {status === 'not_started' ? 'not started' : status}
  </span>
);

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

interface PoolStats {
  total: number;
  matchable: number;
  noPreview: number;
  noPreviewButHasIsrc: number;
  previewBacklog: number;
  previewUnavailable: number;
  withLabel: number;
  labelBacklog: number;
  withKey: number;
  withEnergy: number;
  withValence: number;
  artists: number;
  expandedArtists: number;
  bpmBands: { band: string; total: number; matchable: number }[];
  topArtists: { artist: string; total: number; matchable: number }[];
}

interface VotedMatch { seed: string; artist: string; title: string; count: number; reasons?: { reason: string; count: number }[] }
interface VoteSummary { likes: number; dislikes: number; savedAndFlagged?: number; topDisliked: VotedMatch[]; topLiked: VotedMatch[] }

/** What testers said about matches: the thumbs, and which search each match was wrong or right for. */
const MatchFeedbackPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const [votes, setVotes] = useState<VoteSummary | null>(null);

  useEffect(() => {
    axios
      .get('/api/admin/votes', { headers: { 'x-admin-key': adminKey } })
      .then((res) => setVotes(res.data))
      .catch(() => setVotes(null));
  }, [adminKey]);

  if (!votes) return null;

  const list = (title: string, rows: VotedMatch[], tone: string) => (
    <div className="flex flex-col gap-2">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">{title}</div>
      <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-2">
        {rows.length === 0 && <div className="text-[11.5px] text-[#A8A8B8]">Nothing yet.</div>}
        {rows.map((r, i) => (
          <div key={i} className="flex items-start justify-between gap-3 text-[11.5px]">
            <div className="min-w-0">
              <div className="truncate">{r.artist} — {r.title}</div>
              <div className="truncate text-[10.5px] text-[#A8A8B8]">for "{r.seed}"</div>
              {r.reasons && r.reasons.length > 0 && (
                <div className="text-[10.5px] text-[#C96470]">
                  {r.reasons.map((x) => (x.count > 1 ? `${x.reason} ×${x.count}` : x.reason)).join(' · ')}
                </div>
              )}
            </div>
            <span className={`shrink-0 font-bold tabular-nums ${tone}`}>×{r.count}</span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Match feedback</div>
      <div className="grid grid-cols-3 gap-3.5">
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
          <div className="text-[26px] font-black text-[#2ebd54]">{votes.likes}</div>
          <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">Saved from a match</div>
        </div>
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
          <div className="text-[26px] font-black text-[#C96470]">{votes.dislikes}</div>
          <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">Marked not related</div>
        </div>
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
          <div className="text-[26px] font-black text-[#E0B050]">{votes.savedAndFlagged ?? 0}</div>
          <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">Saved, but not a match</div>
        </div>
      </div>
      {list('Most "not related"', votes.topDisliked, 'text-[#C96470]')}
      {list('Most liked', votes.topLiked, 'text-[#2ebd54]')}
    </div>
  );
};

/** The track library behind matching. Read-only: it reports, it never changes anything. */
const LibraryPanel: React.FC<{ adminKey: string }> = ({ adminKey }) => {
  const [stats, setStats] = useState<PoolStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    axios
      .get('/api/admin/pool', { headers: { 'x-admin-key': adminKey } })
      .then((res) => setStats(res.data))
      .catch(() => setError("Couldn't load the library stats."));
  }, [adminKey]);

  if (error) return <div className="text-[12px] text-[#C96470]">{error}</div>;
  if (!stats) return <div className="flex items-center justify-center py-16 text-[#A8A8B8]"><Loader2 className="w-5 h-5 animate-spin" /></div>;

  const pct = (n: number) => (stats.total > 0 ? Math.round((n / stats.total) * 100) : 0);
  const maxBand = Math.max(1, ...stats.bpmBands.map((b) => b.total));
  const Tile: React.FC<{ value: React.ReactNode; label: string; tone?: string }> = ({ value, label, tone }) => (
    <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4">
      <div className={`text-[26px] font-black ${tone ?? ''}`}>{value}</div>
      <div className="text-[11px] text-[#A8A8B8] uppercase tracking-wider mt-0.5">{label}</div>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <Tile value={stats.total} label="Tracks collected" />
        <Tile value={stats.matchable} label="Usable for matching" tone="text-[#2ebd54]" />
        <Tile value={stats.artists} label="Artists" />
        <Tile value={stats.expandedArtists} label="Artists grown from" />
      </div>

      {stats.noPreview > 0 && (
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#C96470]/50 rounded-[4px] p-4 flex flex-col gap-1">
          <div className="text-[12px] font-bold text-[#C96470] uppercase tracking-wider">
            {stats.noPreview} tracks ({pct(stats.noPreview)}%) can't be matched yet
          </div>
          <div className="text-[11.5px] text-[#A8A8B8] leading-relaxed">
            They have no preview clip, and matching only returns tracks that can be played.
            {stats.previewBacklog > 0 && ` ${stats.previewBacklog} are still waiting on a preview lookup.`}
            {stats.previewUnavailable > 0 && ` ${stats.previewUnavailable} were looked up and Deezer has no clip for them.`}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Measured data</div>
        <div className="grid grid-cols-3 gap-3.5">
          <Tile value={`${pct(stats.withKey)}%`} label="Have key" />
          <Tile value={`${pct(stats.withEnergy)}%`} label="Have energy" />
          <Tile value={`${pct(stats.withValence)}%`} label="Have mood" />
          <Tile value={`${pct(stats.withLabel)}%`} label="Have label" />
          <Tile value={stats.labelBacklog} label="Labels to fetch" />
          <Tile value={stats.previewBacklog} label="Previews to fetch" />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">
          By tempo — green is what a search at that BPM can actually return
        </div>
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-1.5">
          {stats.bpmBands.length === 0 && <div className="text-[11.5px] text-[#A8A8B8]">No tracks yet.</div>}
          {stats.bpmBands.map((b) => (
            <div key={b.band} className="flex items-center gap-2.5 text-[11px]">
              <span className="w-16 shrink-0 font-mono text-[#A8A8B8]">{b.band}</span>
              <div className="flex-1 h-3.5 bg-[#020904] rounded-[2px] overflow-hidden flex">
                <div className="h-full bg-[#2ebd54]" style={{ width: `${(b.matchable / maxBand) * 100}%` }} />
                <div className="h-full bg-[#C96470]/40" style={{ width: `${((b.total - b.matchable) / maxBand) * 100}%` }} />
              </div>
              <span className="w-20 shrink-0 text-right tabular-nums">
                <span className="text-[#2ebd54] font-bold">{b.matchable}</span>
                <span className="text-[#A8A8B8]"> / {b.total}</span>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Biggest artists in the library</div>
        <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-1.5">
          {stats.topArtists.length === 0 && <div className="text-[11.5px] text-[#A8A8B8]">No tracks yet.</div>}
          {stats.topArtists.map((a) => (
            <div key={a.artist} className="flex items-center justify-between gap-3 text-[11.5px]">
              <span className="truncate">{a.artist}</span>
              <span className="shrink-0 tabular-nums">
                <span className="text-[#2ebd54] font-bold">{a.matchable}</span>
                <span className="text-[#A8A8B8]"> / {a.total}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <MatchFeedbackPanel adminKey={adminKey} />
    </div>
  );
};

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
  const [tab, setTab] = useState<'testers' | 'feedback' | 'library' | 'lab' | 'growth' | 'outreach' | 'pick'>('testers');
  // Total = everything since the start; week = the last 7 days. Drives the tiles and each tester's counts.
  const [range, setRange] = useState<Range>('total');

  const load = (adminKey: string, r: Range = range) => {
    setIsLoading(true);
    setError(null);
    axios
      .get('/api/admin/overview', { headers: { 'x-admin-key': adminKey }, params: { range: r } })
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

  const handleShare = async (code: string) => {
    const url = linkFor(code);
    if (navigator.share) {
      navigator.share({ title: 'Crate', text: "You're invited to Crate", url }).catch(() => {});
    } else {
      handleCopy(code);
    }
  };

  const handleDeleteCode = (code: string, name: string) => {
    if (!key) return;
    if (!window.confirm(`Delete "${name}" (${code}) for good? The code stops working and any saved usage history for it is removed. This can't be undone.`)) return;
    axios
      .post('/api/admin/delete-code', { code }, { headers: { 'x-admin-key': key } })
      .then(() => load(key))
      .catch((err) => setError(err.response?.data?.error || "Couldn't delete that code."));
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
              className="w-full h-[46px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3.5 text-white text-center text-[16px] focus:outline-none focus:border-[#7424A9]"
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

        {/* Wraps onto a second line on a phone: six tabs are wider than the screen in one row. */}
        <div className="flex flex-wrap gap-x-2 gap-y-1.5">
          <button
            type="button"
            onClick={() => setTab('testers')}
            className={`px-3.5 h-8 rounded-[4px] text-[11px] font-extrabold uppercase tracking-wider border-[1.5px] ${
              tab === 'testers' ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'border-transparent text-[#A8A8B8] hover:text-white'
            }`}
          >
            Testers
          </button>
          <button
            type="button"
            onClick={() => setTab('feedback')}
            className={`px-3.5 h-8 rounded-[4px] text-[11px] font-extrabold uppercase tracking-wider border-[1.5px] ${
              tab === 'feedback' ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'border-transparent text-[#A8A8B8] hover:text-white'
            }`}
          >
            Feedback
          </button>
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`px-3.5 h-8 rounded-[4px] text-[11px] font-extrabold uppercase tracking-wider border-[1.5px] ${
              tab === 'library' ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'border-transparent text-[#A8A8B8] hover:text-white'
            }`}
          >
            Library
          </button>
          <button
            onClick={() => setTab('lab')}
            className={`px-3.5 h-8 rounded-[4px] text-[11px] font-extrabold uppercase tracking-wider border-[1.5px] ${
              tab === 'lab' ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'border-transparent text-[#A8A8B8] hover:text-white'
            }`}
          >
            Lab
          </button>
          <button
            onClick={() => setTab('growth')}
            className={`px-3.5 h-8 rounded-[4px] text-[11px] font-extrabold uppercase tracking-wider border-[1.5px] ${
              tab === 'growth' ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'border-transparent text-[#A8A8B8] hover:text-white'
            }`}
          >
            Growth
          </button>
          <button
            onClick={() => setTab('outreach')}
            className={`px-3.5 h-8 rounded-[4px] text-[11px] font-extrabold uppercase tracking-wider border-[1.5px] ${
              tab === 'outreach' ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'border-transparent text-[#A8A8B8] hover:text-white'
            }`}
          >
            Outreach
          </button>
          <button
            onClick={() => setTab('pick')}
            className={`px-3.5 h-8 rounded-[4px] text-[11px] font-extrabold uppercase tracking-wider border-[1.5px] ${
              tab === 'pick' ? 'bg-[#7424A9]/20 border-[#7424A9] text-white' : 'border-transparent text-[#A8A8B8] hover:text-white'
            }`}
          >
            Pick
          </button>
        </div>

        {tab === 'growth' ? (
          <GrowthPanel adminKey={key} />
        ) : tab === 'outreach' ? (
          <OutreachPanel adminKey={key} />
        ) : tab === 'pick' ? (
          <PickPanel adminKey={key} />
        ) : tab === 'lab' ? (
          <LabPanel adminKey={key} />
        ) : tab === 'library' ? (
          <LibraryPanel adminKey={key} />
        ) : tab === 'feedback' ? (
          <div className="flex flex-col gap-4">
            <PickHeartsPanel adminKey={key} />
            <BroadcastPanel adminKey={key} />
            <FeedbackInbox adminKey={key} />
          </div>
        ) : !overview ? (
          <div className="flex items-center justify-center py-16 text-[#A8A8B8]"><Loader2 className="w-5 h-5 animate-spin" /></div>
        ) : (
          <>
            {overview.trend ? (() => {
              const t = overview.trend;
              const week = range === 'week';
              const vsLast = 'vs the 7 days before';
              const inWeek = 'in the last 7 days';
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-[4px] border-[1.5px] border-[#47106B] overflow-hidden" role="group" aria-label="Time range">
                      {(['total', 'week'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => { setRange(r); if (key) load(key, r); }}
                          aria-pressed={range === r}
                          className={`px-3.5 h-[32px] text-[11px] font-extrabold uppercase tracking-wider transition-colors ${range === r ? 'bg-[#7424A9]/30 text-white' : 'text-[#A8A8B8] hover:text-white'}`}
                        >
                          {r === 'total' ? 'Total' : 'Last 7 days'}
                        </button>
                      ))}
                    </div>
                    <span className="text-[10.5px] text-[#A8A8B8]">
                      {week ? 'The last 7 days, compared with the 7 days before. Testers below: this week only.' : 'Everything since the start, with what changed in the last 7 days. Testers below: all time.'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
                    {week ? (
                      <>
                        <StatTile value={t.thisWeek.newTesters} label="New testers" change={{ n: t.thisWeek.newTesters - t.lastWeek.newTesters, what: vsLast }} />
                        <StatTile value={t.thisWeek.activeTesters} label="Active testers" tone="text-[#2ebd54]" change={{ n: t.thisWeek.activeTesters - t.lastWeek.activeTesters, what: vsLast }} />
                        <StatTile value={t.thisWeek.searches} label="Searches" change={{ n: t.thisWeek.searches - t.lastWeek.searches, what: vsLast }} />
                        <StatTile value={t.thisWeek.plays} label="Plays" change={{ n: t.thisWeek.plays - t.lastWeek.plays, what: vsLast }} />
                        <StatTile value={t.thisWeek.saves} label="Tracks saved" tone="text-[#c99ee8]" change={{ n: t.thisWeek.saves - t.lastWeek.saves, what: vsLast }} />
                      </>
                    ) : (
                      <>
                        <StatTile value={overview.totalDevices} label="Total testers" change={{ n: t.thisWeek.newTesters, what: inWeek }} />
                        <StatTile value={overview.activeThisWeek} label="Active this week" tone="text-[#2ebd54]" />
                        <StatTile value={t.totals.searches} label="Searches" change={{ n: t.thisWeek.searches, what: inWeek }} />
                        <StatTile value={t.totals.plays} label="Plays" change={{ n: t.thisWeek.plays, what: inWeek }} />
                        <StatTile value={overview.totalSaves} label="Tracks saved" tone="text-[#c99ee8]" change={{ n: t.thisWeek.saves, what: inWeek }} />
                      </>
                    )}
                  </div>
                  <DailyBars days={t.daily} />
                </>
              );
            })() : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <StatTile value={overview.totalDevices} label="Total testers" />
                <StatTile value={overview.activeThisWeek} label="Active this week" tone="text-[#2ebd54]" />
                <StatTile value={overview.searchesThisWeek} label="Searches this week" />
                <StatTile value={overview.totalSaves} label="Tracks saved" tone="text-[#c99ee8]" />
              </div>
            )}

            {overview.guests && overview.guests.total > 0 && (
              <p className="text-[11.5px] text-[#A8A8B8] leading-relaxed">
                <span className="font-extrabold uppercase tracking-wider text-white">Portfolio guests</span>{' '}
                (the /try link, not counted above): {overview.guests.total} in total · {overview.guests.activeThisWeek} active this week · {overview.guests.searchesThisWeek} searches this week
              </p>
            )}

            <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-4 flex flex-col gap-3">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#A8A8B8]">Create a new invite code</span>
              <form onSubmit={handleCreateCode} className="flex gap-2">
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Who is this for? e.g. Hossein"
                  className="flex-1 min-w-0 h-[38px] bg-[#041208]/90 border-[1.5px] border-[#47106B] rounded-[4px] px-3 text-white text-[16px] focus:outline-none focus:border-[#7424A9]"
                />
                <button
                  type="submit"
                  disabled={isCreating || !newLabel.trim()}
                  className="h-[38px] px-4 bg-[#1F6131] border-[1.5px] border-[#2ebd54] rounded-[4px] text-white text-[11.5px] font-extrabold uppercase tracking-wider disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isCreating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Create'}
                </button>
              </form>
            </div>

            {/* Mobile: one compact row per code - name/code, invited-by, last activity and status
                stay as plain info; copy and share are icon-only to keep rows short. */}
            <div className="flex flex-col gap-2 sm:hidden">
              {overview.rows.map((r) => (
                <div key={r.code} className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className={`font-bold truncate ${r.status === 'not_started' ? 'text-[#A8A8B8]' : 'text-white'}`}>{r.label}</span>
                      <StatusBadge status={r.status} />
                      {r.quiet && <span className="px-1.5 py-0.5 rounded-[3px] text-[9px] font-extrabold uppercase bg-[#C96470]/15 text-[#C96470] whitespace-nowrap">quiet 2w+</span>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopy(r.code)}
                        className="w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white"
                        aria-label="Copy invite link"
                        title="Copy invite link"
                      >
                        {copiedCode === r.code ? <Check className="w-3.5 h-3.5 text-[#2ebd54]" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleShare(r.code)}
                        className="w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#1F6131]/60 text-[#2ebd54] hover:text-white hover:bg-[#1F6131]"
                        aria-label="Share invite link"
                        title="Share invite link"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                          type="button"
                          onClick={() => handleDeleteCode(r.code, r.label)}
                          className="w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#C96470]/50 text-[#C96470] hover:text-white hover:bg-[#C96470]"
                          aria-label="Delete invite code"
                          title="Delete this code"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                  </div>
                  {r.status !== 'not_started' && (
                    <div className="flex items-center gap-3 text-[10.5px] text-[#A8A8B8]">
                      <span><span className="text-[#c99ee8] font-bold">{r.searches}</span> searches</span>
                      <span><span className="text-[#2ebd54] font-bold">{r.saves}</span> saves</span>
                      <span><span className="text-white font-bold">{r.plays}</span> plays</span>
                      <span><span className="text-[#2ebd54] font-bold">{r.copies}</span> copies</span>
                      <span><span className="text-[#A8A8B8] font-bold">{r.spotifyExits}</span> to Spotify</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#A8A8B8]">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono text-[#c99ee8] truncate">{r.code}</span>
                      {r.pass && (
                        <>
                          <span>·</span>
                          <span className="font-mono text-[#2ebd54] truncate" title="Their beta pass">pass {r.pass}</span>
                        </>
                      )}
                      <span>·</span>
                      <span className="truncate">by {r.invitedBy}</span>
                      <span>·</span>
                      <span className="truncate">{r.lastActive ? timeAgo(r.lastActive) : 'never active'}</span>
                    </div>
                    {r.status !== 'not_started' && (
                      <button
                        type="button"
                        onClick={() => handleResetCode(r.code, r.label)}
                        className="font-bold uppercase tracking-wider text-[#A8A8B8] hover:text-white underline decoration-dotted shrink-0"
                        title="Let them redeem this code again on a new device"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  {copyFailedCode === r.code && (
                    <div className="flex flex-col gap-1 pt-0.5">
                      <span className="text-[10.5px] text-[#C96470]">Couldn't copy automatically - select the link below and copy it by hand.</span>
                      <input
                        type="text"
                        readOnly
                        value={linkFor(r.code)}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full h-8 bg-[#041208] border-[1.5px] border-[#47106B] rounded-[4px] px-2.5 text-[11px] font-mono text-[#c99ee8]"
                      />
                    </div>
                  )}
                </div>
              ))}
              {overview.rows.length === 0 && (
                <div className="bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] px-4 py-6 text-center text-[#A8A8B8] text-[12.5px]">No codes yet.</div>
              )}
            </div>

            {/* Desktop / tablet: full table */}
            <div className="hidden sm:block bg-[#1a1a2e] border-[1.5px] border-[#47106B] rounded-[4px] overflow-hidden">
              <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-[12.5px]">
                <thead>
                  <tr className="border-b-[1.5px] border-[#47106B]/40">
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Name / Code</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Invited by</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Status</th>
                    <th className="text-center px-3 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Searches</th>
                    <th className="text-center px-3 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Saves</th>
                    <th className="text-center px-3 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Plays</th>
                    <th className="text-center px-3 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Copies</th>
                    <th className="text-center px-3 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">To Spotify</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold">Last active</th>
                    <th className="text-left px-4 py-2.5 text-[10px] uppercase tracking-wider text-[#A8A8B8] font-extrabold"></th>
                  </tr>
                </thead>
                <tbody>
                  {overview.rows.map((r, i) => (
                    <React.Fragment key={r.code}>
                      <tr className={i !== overview.rows.length - 1 || copyFailedCode === r.code ? 'border-b border-[#47106B]/20' : ''}>
                        <td className="px-4 py-2.5">
                          <span className={`font-bold ${r.status === 'not_started' ? 'text-[#A8A8B8]' : 'text-white'}`}>{r.label}</span>
                          <div className="text-[10.5px] font-mono text-[#c99ee8] truncate mt-0.5">
                            {r.code}
                            {r.pass && <span className="text-[#2ebd54]" title="Their beta pass"> · pass {r.pass}</span>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-[#c99ee8]">{r.invitedBy}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <StatusBadge status={r.status} />
                            {r.quiet && <span className="px-1.5 py-0.5 rounded-[3px] text-[9px] font-extrabold uppercase bg-[#C96470]/15 text-[#C96470] whitespace-nowrap">quiet 2w+</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center text-[#c99ee8] font-bold">{r.status !== 'not_started' ? r.searches : '—'}</td>
                        <td className="px-3 py-2.5 text-center text-[#2ebd54] font-bold">{r.status !== 'not_started' ? r.saves : '—'}</td>
                        <td className="px-3 py-2.5 text-center text-white font-bold">{r.status !== 'not_started' ? r.plays : '—'}</td>
                        <td className="px-3 py-2.5 text-center text-[#2ebd54] font-bold">{r.status !== 'not_started' ? r.copies : '—'}</td>
                        <td className="px-3 py-2.5 text-center text-[#A8A8B8] font-bold">{r.status !== 'not_started' ? r.spotifyExits : '—'}</td>
                        <td className="px-4 py-2.5 text-[#A8A8B8]">{r.lastActive ? timeAgo(r.lastActive) : '—'}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() => handleCopy(r.code)}
                              className="w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#47106B]/60 text-[#A8A8B8] hover:text-white"
                              aria-label="Copy invite link"
                              title="Copy invite link"
                            >
                              {copiedCode === r.code ? <Check className="w-3.5 h-3.5 text-[#2ebd54]" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleShare(r.code)}
                              className="w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#1F6131]/60 text-[#2ebd54] hover:text-white hover:bg-[#1F6131]"
                              aria-label="Share invite link"
                              title="Share invite link"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => handleDeleteCode(r.code, r.label)}
                                className="w-7 h-7 flex items-center justify-center rounded-[4px] border-[1.5px] border-[#C96470]/50 text-[#C96470] hover:text-white hover:bg-[#C96470]"
                                aria-label="Delete invite code"
                                title="Delete this code"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            {r.status !== 'not_started' && (
                              <button
                                type="button"
                                onClick={() => handleResetCode(r.code, r.label)}
                                className="ml-1 text-[10.5px] font-bold uppercase tracking-wider text-[#A8A8B8] hover:text-white underline decoration-dotted whitespace-nowrap"
                                title="Let them redeem this code again on a new device"
                              >
                                Reset access
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {copyFailedCode === r.code && (
                        <tr className={i !== overview.rows.length - 1 ? 'border-b border-[#47106B]/20' : ''}>
                          <td colSpan={10} className="px-4 pb-3 -mt-1">
                            <div className="flex flex-col gap-1">
                              <span className="text-[10.5px] text-[#C96470]">Couldn't copy automatically - select the link below and copy it by hand.</span>
                              <input
                                type="text"
                                readOnly
                                value={linkFor(r.code)}
                                onFocus={(e) => e.currentTarget.select()}
                                className="w-full h-8 bg-[#041208] border-[1.5px] border-[#47106B] rounded-[4px] px-2.5 text-[11px] font-mono text-[#c99ee8]"
                              />
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                  {overview.rows.length === 0 && (
                    <tr><td colSpan={10} className="px-4 py-6 text-center text-[#A8A8B8]">No codes yet.</td></tr>
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
