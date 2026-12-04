// SOURCE PROBE (2026-12-04) - can free, legal sources answer for real Crate tracks?
//
//   npx tsx scripts/sourceprobe.ts                  the real run (on the server only): 50 random playable tracks
//   npx tsx scripts/sourceprobe.ts --controls-only  just the two controls; touches no database
//
// THROWAWAY and READ-ONLY: it only SELECTs from the database, writes one JSON file under data/, changes no schema, no matching,
// no cron, no pm2. Not in package.json, not scheduled. The only outside requests are to Internet Archive and (when a free
// JAMENDO_CLIENT_ID is set in the environment) Jamendo, one request a second, with a generic User-Agent.
//
// The question and the verdict table were agreed BEFORE any result (handoff brief, 2026-12-04):
//   exact-file hit rate >= 40%  -> build the gateway with Archive.org + Jamendo resolvers
//   10% to 40%                  -> build the gateway as paste-your-own-link only
//   < 10%                       -> stop; build the cheap "Get this track" deep-link button instead
//
// Four buckets, exactly one per track - a failed request is NEVER a zero:
//   EXACT           a file whose title matches this track, credited to this artist, in usable audio (FLAC, OGG, MP3 >= 192 kbps; Jamendo: a download it allows)
//   MENTIONED ONLY  the track and artist appear in an item (mix, show, tracklist, compilation) but there is no per-track file. NOT a match.
//   NONE            nothing found
//   ERROR           a request failed, timed out or could not be read - we do not know
//
// Controls run FIRST and the probe stops if either fails: a positive one (a real file taken live from an Archive.org netlabel item,
// pushed through the same classifier) must come back EXACT, and a nonsense pair must come back NONE.
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const UA = 'CrateSourceProbe/1.0 (crate-ai.duckdns.org)';
const SERVER_HOST = 'srv8359654402';
const MIN_LIVE_PLAYABLE = 10_000; // the stale local copy had ~1,000; the live pool is tens of thousands
const MAX_ITEM_LOOKUPS = 5;       // Archive items opened per track (the search asks for 10)
const MIX_SECONDS = 15 * 60;      // a file longer than this is a mix or a show, never "the track"

type Bucket = 'EXACT' | 'MENTIONED ONLY' | 'NONE' | 'ERROR';
interface SourceResult { bucket: Bucket; evidence?: string; error?: string; note?: string }
interface Row { id: number; artist: string; title: string }

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const opt = (name: string) => { const a = args.find((x) => x.startsWith(name + '=')); return a ? a.slice(name.length + 1) : undefined; };
const SAMPLE_N = Number(opt('--n') ?? 50);
const JAMENDO_KEY = process.env.JAMENDO_CLIENT_ID || '';

// ---- polite, sequential HTTP: 1 request a second, 10 s timeout, one retry ---------------------------------------------------
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastAt = 0;
let requestCount = 0;

async function getJson(url: string): Promise<{ ok: boolean; json?: any; error?: string }> {
  let lastError = 'unknown';
  for (let attempt = 0; attempt < 2; attempt++) {
    const wait = 1000 - (Date.now() - lastAt);
    if (wait > 0) await sleep(wait);
    lastAt = Date.now();
    requestCount++;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10_000);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctl.signal });
      if (!res.ok) { lastError = `HTTP ${res.status}`; continue; }
      const text = await res.text();
      try { return { ok: true, json: JSON.parse(text) }; } catch { lastError = 'unreadable (not JSON)'; continue; }
    } catch (e: any) {
      lastError = e?.name === 'AbortError' ? 'timeout (10 s)' : String(e?.message ?? e);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: lastError };
}

// ---- names ------------------------------------------------------------------------------------------------------------------
const VERSION_SUFFIX = /\s*[(\[\-\u2013]\s*(original mix|extended mix|radio edit|album version|club mix|original|extended)\s*[)\]]?\s*$/i;
const normText = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
const normTitle = (s: string) => normText(s.replace(VERSION_SUFFIX, ''));
const hasWord = (haystack: string, needle: string) => needle.length > 0 && ` ${haystack} `.includes(` ${needle} `);
const searchText = (s: string) => s.replace(VERSION_SUFFIX, '').replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
const asList = (v: unknown): string[] => (Array.isArray(v) ? v : v == null ? [] : [v]).map(String);

// ---- Internet Archive -------------------------------------------------------------------------------------------------------
function audioUsable(f: any): boolean {
  const fmt = String(f.format ?? '');
  const name = String(f.name ?? '');
  if (/flac/i.test(fmt)) return true;
  if (/ogg vorbis/i.test(fmt) || /\.(ogg|oga)$/i.test(name)) return true;
  if (/mp3/i.test(fmt)) {
    if (/vbr/i.test(fmt)) return true;
    const m = fmt.match(/(\d+)\s*kbps/i);
    if (m) return Number(m[1]) >= 192;
    const br = parseInt(String(f.bitrate ?? ''), 10);
    return Number.isFinite(br) && br >= 192;
  }
  return false;
}

function lengthSeconds(l: unknown): number | null {
  if (l == null || l === '') return null;
  const s = String(l);
  if (s.includes(':')) { const p = s.split(':').map(Number); return p.some(Number.isNaN) ? null : p.reduce((a, x) => a * 60 + x, 0); }
  const n = parseFloat(s);
  return Number.isNaN(n) ? null : n;
}

/** The names a file goes by, normalised. The second form drops a leading "artist - " when the file name carries the artist. */
function fileTitles(f: any, artistN: string): { title: string; artistInName: boolean }[] {
  const out: { title: string; artistInName: boolean }[] = [];
  const bases = [f.title, String(f.name ?? '').replace(/^.*\//, '').replace(/\.[A-Za-z0-9]{2,5}$/, '')].filter((x) => typeof x === 'string' && x.trim());
  for (const base of bases) {
    const noNumber = String(base).replace(/^\d{1,3}\s*[-._)]*\s+/, '').replace(/^\d{1,3}[-._)]\s*/, '');
    const n = normTitle(noNumber);
    out.push({ title: n, artistInName: false });
    if (n.startsWith(artistN + ' ')) out.push({ title: n.slice(artistN.length + 1), artistInName: true });
  }
  return out;
}

function classifyItem(meta: any, files: any[], artistN: string, titleN: string, identifier: string): { exact?: string; mentioned: boolean } {
  const itemCredit = normText(asList(meta?.creator).join(' '));
  for (const f of files) {
    if (!audioUsable(f)) continue;
    const secs = lengthSeconds(f.length);
    if (secs !== null && secs > MIX_SECONDS) continue;
    const fileCredit = normText(`${asList(f.creator).join(' ')} ${asList(f.artist).join(' ')}`);
    for (const cand of fileTitles(f, artistN)) {
      // The title must match the whole track title, not just contain it
      if (cand.title !== titleN) continue;
      const credited = cand.artistInName || hasWord(itemCredit, artistN) || hasWord(fileCredit, artistN);
      if (credited) return { exact: `${identifier}/${f.name} (${f.format})`, mentioned: true };
    }
  }
  // Not a file for this track. Is the track still spoken of in this item (a mix, a show, a tracklist, a compilation)?
  const everything = normText([meta?.title, meta?.description, ...asList(meta?.subject), meta?.creator, ...files.map((f) => `${f.name ?? ''} ${f.title ?? ''}`)].flat().filter(Boolean).map(String).join(' '));
  return { mentioned: hasWord(everything, titleN) && hasWord(everything, artistN) };
}

async function archiveCheck(artist: string, title: string): Promise<SourceResult> {
  const artistN = normText(artist);
  const titleN = normTitle(title);
  if (!artistN || !titleN) return { bucket: 'ERROR', error: 'name has no letters or digits a search can use' };
  const q = `"${searchText(artist)}" AND "${searchText(title)}"`;
  const search = await getJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=creator&rows=10&output=json`);
  if (!search.ok) return { bucket: 'ERROR', error: `search: ${search.error}` };
  const docs: any[] | undefined = search.json?.response?.docs;
  if (!Array.isArray(docs)) return { bucket: 'ERROR', error: 'search: unexpected answer shape' };
  if (docs.length === 0) return { bucket: 'NONE' };

  // Items whose title or credit already shows the artist or the title go first
  const score = (d: any) => { const t = normText(`${d.title ?? ''} ${asList(d.creator).join(' ')}`); return (hasWord(t, artistN) ? 1 : 0) + (hasWord(t, titleN) ? 1 : 0); };
  const ordered = [...docs].sort((a, b) => score(b) - score(a)).slice(0, MAX_ITEM_LOOKUPS);

  let mentionedIn: string | undefined;
  let failedLookups = 0;
  for (const d of ordered) {
    const id = String(d.identifier ?? '');
    if (!id) continue;
    const m = await getJson(`https://archive.org/metadata/${encodeURIComponent(id)}`);
    if (!m.ok) { failedLookups++; continue; }
    if (!m.json?.metadata) continue; // an item that no longer exists answers {}
    const r = classifyItem(m.json.metadata, Array.isArray(m.json.files) ? m.json.files : [], artistN, titleN, id);
    if (r.exact) return { bucket: 'EXACT', evidence: r.exact };
    if (r.mentioned && !mentionedIn) mentionedIn = id;
  }
  const note = docs.length > ordered.length ? `opened ${ordered.length} of ${docs.length} search hits` : undefined;
  if (failedLookups > 0) return { bucket: 'ERROR', error: `${failedLookups} item lookup(s) failed, so an exact file cannot be ruled out`, note };
  if (mentionedIn) return { bucket: 'MENTIONED ONLY', evidence: mentionedIn, note };
  return { bucket: 'NONE', note };
}

// ---- Jamendo (only with a free client id) -----------------------------------------------------------------------------------
async function jamendoCheck(artist: string, title: string): Promise<SourceResult> {
  const artistN = normText(artist);
  const titleN = normTitle(title);
  if (!artistN || !titleN) return { bucket: 'ERROR', error: 'name has no letters or digits a search can use' };
  const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(JAMENDO_KEY)}&format=json&name=${encodeURIComponent(searchText(title))}&artist_name=${encodeURIComponent(searchText(artist))}&limit=5`;
  const res = await getJson(url);
  if (!res.ok) return { bucket: 'ERROR', error: res.error };
  // Jamendo answers HTTP 200 even for a refused key; its own status field says so
  if (res.json?.headers?.status !== 'success') return { bucket: 'ERROR', error: `Jamendo said: ${String(res.json?.headers?.error_message ?? res.json?.headers?.status ?? 'no status').slice(0, 120)}` };
  const results: any[] = Array.isArray(res.json?.results) ? res.json.results : [];
  let listedButLocked: string | undefined;
  for (const r of results) {
    if (normTitle(String(r.name ?? '')) !== titleN) continue;
    const a = normText(String(r.artist_name ?? ''));
    if (!(a === artistN || hasWord(a, artistN) || hasWord(artistN, a))) continue;
    if (r.audiodownload_allowed === true && r.audiodownload) return { bucket: 'EXACT', evidence: `Jamendo track ${r.id}` };
    listedButLocked = `Jamendo track ${r.id}`;
  }
  return listedButLocked ? { bucket: 'NONE', note: `listed on Jamendo (${listedButLocked}) but the download is not allowed` } : { bucket: 'NONE' };
}

// ---- controls ---------------------------------------------------------------------------------------------------------------
interface Control { name: string; pass: boolean; detail: string }

async function positiveControlArchive(): Promise<Control> {
  const name = 'positive (Archive): a real netlabel file must come back EXACT';
  const s = await getJson('https://archive.org/advancedsearch.php?q=collection%3Anetlabels+AND+mediatype%3Aaudio&fl[]=identifier&rows=5&output=json');
  if (!s.ok) return { name, pass: false, detail: `could not even list netlabel items: ${s.error}` };
  const docs: any[] = s.json?.response?.docs ?? [];
  for (const d of docs) {
    const id = String(d.identifier ?? '');
    const m = await getJson(`https://archive.org/metadata/${encodeURIComponent(id)}`);
    if (!m.ok || !m.json?.metadata) continue;
    const creator = asList(m.json.metadata.creator)[0];
    if (!creator) continue;
    for (const f of (m.json.files ?? []) as any[]) {
      if (!audioUsable(f)) continue;
      const secs = lengthSeconds(f.length);
      if (secs !== null && secs > MIX_SECONDS) continue;
      const rawTitle = String(f.title ?? String(f.name ?? '').replace(/^.*\//, '').replace(/\.[A-Za-z0-9]{2,5}$/, '')).replace(/^\d{1,3}\s*[-._)]*\s+/, '').trim();
      if (rawTitle.length < 3 || normTitle(rawTitle).length < 3) continue;
      const artist = asList(f.creator)[0] ?? creator;
      const got = await archiveCheck(artist, rawTitle);
      return { name, pass: got.bucket === 'EXACT', detail: `took "${artist}" / "${rawTitle}" from ${id}; the classifier said ${got.bucket}${got.error ? ' (' + got.error + ')' : ''}` };
    }
  }
  return { name, pass: false, detail: 'no netlabel item with a usable artist and file title was found, so the control could not be built' };
}

async function negativeControlArchive(): Promise<Control> {
  const name = 'negative (Archive): a nonsense pair must come back NONE';
  const got = await archiveCheck('Qzxvn Brtlwp', 'Hhrkmzzq Ddplvx');
  return { name, pass: got.bucket === 'NONE', detail: `the classifier said ${got.bucket}${got.error ? ' (' + got.error + ')' : ''}` };
}

async function controlsJamendo(): Promise<Control[]> {
  const out: Control[] = [];
  const list = await getJson(`https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(JAMENDO_KEY)}&format=json&limit=20&order=popularity_total`);
  const pos = 'positive (Jamendo): a real downloadable Jamendo track must come back EXACT';
  if (!list.ok || list.json?.headers?.status !== 'success') {
    out.push({ name: pos, pass: false, detail: `could not list Jamendo tracks: ${list.ok ? String(list.json?.headers?.error_message ?? 'refused').slice(0, 120) : list.error}` });
  } else {
    const t = (list.json.results ?? []).find((r: any) => r.audiodownload_allowed === true && r.audiodownload && r.name && r.artist_name);
    if (!t) out.push({ name: pos, pass: false, detail: 'no downloadable track in the first 20, so the control could not be built' });
    else { const got = await jamendoCheck(String(t.artist_name), String(t.name)); out.push({ name: pos, pass: got.bucket === 'EXACT', detail: `took "${t.artist_name}" / "${t.name}"; the classifier said ${got.bucket}${got.error ? ' (' + got.error + ')' : ''}` }); }
  }
  const neg = await jamendoCheck('Qzxvn Brtlwp', 'Hhrkmzzq Ddplvx');
  out.push({ name: 'negative (Jamendo): a nonsense pair must come back NONE', pass: neg.bucket === 'NONE', detail: `the classifier said ${neg.bucket}${neg.error ? ' (' + neg.error + ')' : ''}` });
  return out;
}

// ---- known-answer cases for the classifier (no network; runs first, every time) ---------------------------------------------
function selfTest(): Control[] {
  const A = normText('Artist A');
  const S = normTitle('Song One');
  const run = (meta: any, files: any[], titleN = S) => classifyItem(meta, files, A, titleN, 'test-item');
  const cases: { name: string; ok: boolean }[] = [
    { name: 'a real file, right artist, FLAC -> EXACT', ok: !!run({ creator: 'Artist A' }, [{ name: '01 Song One.flac', format: 'Flac', length: '312' }]).exact },
    { name: 'VBR MP3 counts as usable -> EXACT', ok: !!run({ creator: 'Artist A' }, [{ name: 'Song One.mp3', format: 'VBR MP3', length: '300' }]).exact },
    { name: 'a 128 kbps MP3 is NOT usable', ok: !run({ creator: 'Artist A' }, [{ name: 'Song One.mp3', format: '128Kbps MP3', length: '300' }]).exact },
    { name: 'the right title under the WRONG artist is not EXACT', ok: !run({ creator: 'Someone Else' }, [{ name: 'Song One.flac', format: 'Flac', length: '300' }]).exact },
    { name: 'a 40-minute file named after the track (a mix) is not EXACT', ok: !run({ creator: 'Artist A' }, [{ name: 'Song One.mp3', format: 'VBR MP3', length: '2400' }]).exact },
    { name: 'a remix with a similar title is a different recording, not EXACT', ok: !run({ creator: 'Artist A' }, [{ name: 'Song One (Other Remix).flac', format: 'Flac', length: '300' }]).exact },
    { name: 'the artist carried in the file name counts (compilation by "Various")', ok: !!run({ creator: 'Various' }, [{ name: 'Artist A - Song One.mp3', format: 'VBR MP3', length: '300' }]).exact },
    { name: '"(Original Mix)" on our title still finds the plain file', ok: !!run({ creator: 'Artist A' }, [{ name: 'Song One.flac', format: 'Flac', length: '300' }], normTitle('Song One (Original Mix)')).exact },
    { name: 'a 2-hour mix whose tracklist names the track is MENTIONED ONLY, never EXACT', ok: (() => { const r = run({ title: 'Deep Sessions 12', creator: 'Some DJ', description: 'Tracklist: Artist A - Song One, Other - Thing' }, [{ name: 'session12.mp3', format: 'VBR MP3', length: '7200' }]); return !r.exact && r.mentioned; })() },
    { name: 'an item that never names the track is neither', ok: (() => { const r = run({ title: 'Unrelated', creator: 'Other', description: 'nothing here' }, [{ name: 'a.mp3', format: 'VBR MP3', length: '200' }]); return !r.exact && !r.mentioned; })() },
  ];
  return cases.map((c) => ({ name: `classifier: ${c.name}`, pass: c.ok, detail: c.ok ? 'as expected' : 'WRONG ANSWER' }));
}

// ---- numbers ----------------------------------------------------------------------------------------------------------------
/** 95% Wilson interval for k of n, in percent. */
function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, (c - h) * 100), Math.min(100, (c + h) * 100)];
}

function verdictFor(ratePct: number): string {
  if (ratePct >= 40) return 'EXACT-file hit rate >= 40%: "Build the gateway with Archive.org + Jamendo resolvers wired in."';
  if (ratePct >= 10) return 'EXACT-file hit rate 10-40%: "Build the gateway as paste-your-own-link only. No resolvers."';
  return 'EXACT-file hit rate < 10%: "Stop. Build the cheap \'Get this track\' deep-link button instead (Beatport / Bandcamp / Discogs search links; no files, no storage, no TTL)."';
}

// ---- main -------------------------------------------------------------------------------------------------------------------
(async () => {
  const host = os.hostname();
  const onServer = host.includes(SERVER_HOST);
  const controlsOnly = flag('--controls-only');
  const testRun = flag('--allow-any-host'); // plumbing test only: the output says so in capitals and is never a result

  console.log(`\nSOURCE PROBE   ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC   host: ${host}`);
  if (!controlsOnly && !onServer && !testRun) {
    console.log(`\nSTOP: this machine is "${host}", not ${SERVER_HOST}. The real run reads the live database, which only the server has.`);
    console.log('If your prompt says macbaby@Macie, that is the laptop: it has no database. Run this over ssh on the server.');
    process.exit(1);
  }
  if (testRun) console.log('\n*** TEST RUN (--allow-any-host): checks the plumbing only. THESE NUMBERS ARE NOT A RESULT. ***');

  // 0. Known-answer cases for the classifier itself (offline)
  const st = selfTest();
  console.log(`\nCLASSIFIER SELF-TEST (offline, known answers): ${st.filter((c) => c.pass).length} of ${st.length} correct`);
  for (const c of st.filter((x) => !x.pass)) console.log(`  FAIL  ${c.name}`);
  if (st.some((c) => !c.pass)) { console.log('\nThe classifier gives a wrong answer on a case with a known answer. Nothing was sampled.'); process.exit(2); }

  // 1. Controls, first
  console.log('\nCONTROLS (built before the sample; the probe stops if one fails)');
  const controls: Control[] = [await positiveControlArchive(), await negativeControlArchive()];
  if (JAMENDO_KEY) controls.push(...(await controlsJamendo()));
  else console.log('  (Jamendo: no JAMENDO_CLIENT_ID set, so Jamendo is NOT TESTED - this probe is Archive.org only)');
  for (const c of controls) console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.name}\n        ${c.detail}`);
  if (controls.some((c) => !c.pass)) {
    console.log('\nA control failed, so no number from this probe could be trusted. Nothing was sampled. Fix the probe first.');
    process.exit(2);
  }
  if (controlsOnly) { console.log('\nBoth controls passed. (--controls-only: no database touched, nothing sampled.)'); return; }

  // 2. The database: read-only, and it must look like the LIVE one
  const dbPath = opt('--db') || process.env.CRATE_DB_PATH || path.resolve(process.cwd(), 'data', 'crate.sqlite');
  let db: DatabaseSync;
  try { db = new DatabaseSync(dbPath, { readOnly: true }); } catch { db = new DatabaseSync(dbPath); } // only ever SELECTs, either way
  const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const total = one('SELECT COUNT(*) n FROM tracks');
  const playable = one("SELECT COUNT(*) n FROM tracks WHERE preview_url IS NOT NULL AND preview_url != ''");
  const artists = one('SELECT COUNT(DISTINCT deezer_artist_id) n FROM tracks');
  console.log(`\nPOOL at the time of the probe (${dbPath})\n  tracks ${total.toLocaleString()}   playable ${playable.toLocaleString()}   distinct artists ${artists.toLocaleString()}`);
  console.log('  (also paste `npm run shape` next to this; it is the figure to quote)');
  if (!testRun && playable < MIN_LIVE_PLAYABLE) {
    console.log(`\nSTOP: only ${playable.toLocaleString()} playable tracks. That is a stale local copy, not the live pool. Nothing was sampled.`);
    process.exit(3);
  }

  // 3. The sample: random across ALL playable tracks, not off the top of any page
  const n = Math.max(1, Math.min(SAMPLE_N, 200));
  const sample = db.prepare("SELECT id, artist, title FROM tracks WHERE preview_url IS NOT NULL AND preview_url != '' ORDER BY RANDOM() LIMIT ?").all(n) as unknown as Row[];
  console.log(`\nSAMPLE: ${sample.length} tracks chosen at random from the ${playable.toLocaleString()} playable tracks. Asking ${JAMENDO_KEY ? 'Internet Archive and Jamendo' : 'Internet Archive only'}, one request a second...`);

  const results: { row: Row; archive: SourceResult; jamendo: SourceResult | null; bucket: Bucket }[] = [];
  for (let i = 0; i < sample.length; i++) {
    const row = sample[i];
    const archive = await archiveCheck(row.artist, row.title);
    const jamendo = JAMENDO_KEY ? await jamendoCheck(row.artist, row.title) : null;
    const all = [archive, jamendo].filter(Boolean) as SourceResult[];
    // EXACT if any source has the file. Otherwise any failed request means we do not know. Otherwise a mention, otherwise nothing.
    const bucket: Bucket = all.some((r) => r.bucket === 'EXACT') ? 'EXACT' : all.some((r) => r.bucket === 'ERROR') ? 'ERROR' : all.some((r) => r.bucket === 'MENTIONED ONLY') ? 'MENTIONED ONLY' : 'NONE';
    results.push({ row, archive, jamendo, bucket });
    process.stderr.write(`\r  ${i + 1}/${sample.length}   (${requestCount} requests so far)`);
  }
  process.stderr.write('\n');

  // 4. Report
  const count = (b: Bucket) => results.filter((r) => r.bucket === b).length;
  const exact = count('EXACT'), mentioned = count('MENTIONED ONLY'), none = count('NONE'), errors = count('ERROR');
  const rate = (exact / results.length) * 100;
  const [lo, hi] = wilson(exact, results.length);
  console.log(`\nRESULT${testRun ? ' (TEST RUN - NOT A RESULT)' : ''}`);
  console.log(`  EXACT ${exact}   MENTIONED ONLY ${mentioned}   NONE ${none}   ERROR ${errors}      (of ${results.length}; ${requestCount} requests in all)`);
  console.log(`  Hit rate: ${rate.toFixed(0)}% - ${results.length} tracks, chosen at random from ${testRun ? 'the playable tracks in this TEST database (not the live pool)' : 'playable tracks in the live pool'}. 95% range about ${lo.toFixed(0)}% to ${hi.toFixed(0)}%.`);
  if (errors > 5) console.log(`  UNRELIABLE: ${errors} tracks ended in ERROR (a failed request is not a "no"). The real rate could be higher than shown. Look at the errors in the JSON before using any number.`);
  console.log(`  Jamendo: ${JAMENDO_KEY ? 'tested' : 'NOT TESTED (no client id) - Archive.org only'}`);
  console.log(`  Verdict by the agreed table: ${verdictFor(rate)}${errors > 5 ? '  [provisional: too many errors]' : ''}`);
  for (const edge of [10, 40]) if (lo < edge && hi > edge) console.log(`  Note: the 95% range crosses the ${edge}% line. At this sample size the probe cannot tell which side of ${edge}% the true rate is on.`);
  console.log('  Cannot speak for: your own Bandcamp purchases or promo inbox (a different, probably better source); anything finer than "near zero" vs "worth building".');
  if (exact > 0) { console.log('\n  EXACT hits (open these by hand before believing them):'); for (const r of results.filter((x) => x.bucket === 'EXACT')) console.log(`    ${r.row.artist} - ${r.row.title}   ->   ${[r.archive, r.jamendo].find((s) => s?.bucket === 'EXACT')?.evidence}`); }
  if (errors > 0) { console.log('\n  ERRORS:'); for (const r of results.filter((x) => x.bucket === 'ERROR').slice(0, 10)) console.log(`    ${r.row.artist} - ${r.row.title}   ${r.archive.error ?? r.jamendo?.error ?? ''}`); }

  const outPath = opt('--out') || path.resolve(process.cwd(), 'data', 'sourceprobe-2026-12-04.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({
    testRun, host, startedAt: new Date().toISOString(), requests: requestCount,
    db: { path: dbPath, tracks: total, playable, artists },
    controls, jamendoTested: !!JAMENDO_KEY,
    summary: { n: results.length, exact, mentionedOnly: mentioned, none, error: errors, ratePct: rate, wilson95Pct: [lo, hi] },
    sample: results,
  }, null, 2));
  console.log(`\nFull result (including the ${results.length} chosen tracks): ${outPath}`);
})().catch((e) => { console.error('\nprobe crashed:', e); process.exit(1); });
