# Makes artists_agg.jsonl(.gz) from Discogs' monthly releases dump (CC0): per main artist (Discogs artist id), styles over their ELECTRONIC releases; artists with 3+ such releases. Run OFF the server (about 9 minutes on 4 cores).
# Same controls as scripts/discogs_aggregate.py (releases read must be 19,575,942 for the 2026-11-01 dump); known answer: artist 1 (The Persuader) = Deep House 8, Tech House 6.
# NOTE: names are not unique on Discogs. Matching these rows to Crate artists needs a namesake rule (not built yet): this file has no labels per artist.
# One pass over Discogs' monthly releases dump (CC0): per MAIN ARTIST (by Discogs artist id), the styles over their electronic releases.
#   python3 aggregate_artists.py releases.xml.gz artists_agg.jsonl [--limit-mb N]
# Only releases with the genre "Electronic" are counted (Crate is electronic music; keeps the table small). Artists with 3+ such releases are written.
import sys, re, subprocess, json, html, time
from multiprocessing import Pool
ART = re.compile(rb'<artists>(.*?)</artists>', re.S); AID = re.compile(rb'<id>(\d+)</id><name>(.*?)</name>')
STY = re.compile(rb'<style>(.*?)</style>'); YR = re.compile(rb'<released>(\d{4})')
SPLIT = re.compile(rb'(?=<release id=")')
SKIP = {b"Various", b"Unknown Artist", b"No Artist"}
def work(chunk):
    agg = {}; n = 0; el = 0
    for b in SPLIT.split(chunk):
        if not b.startswith(b'<release id="'): continue
        n += 1
        if b"<genre>Electronic</genre>" not in b: continue
        a = ART.search(b)
        if not a: continue
        arts = [(int(i), nm) for i, nm in AID.findall(a.group(1)) if nm not in SKIP]
        if not arts: continue
        el += 1
        sty = STY.findall(b); y = YR.search(b); y = int(y.group(1)) if y else None
        for aid, nm in arts:
            r = agg.get(aid)
            if r is None: r = agg[aid] = [nm, 0, {}, 9999, 0]
            r[1] += 1
            for s in sty: r[2][s] = r[2].get(s, 0) + 1
            if y and 1900 <= y <= 2100:
                if y < r[3]: r[3] = y
                if y > r[4]: r[4] = y
    return n, el, agg
def merge(tot, agg):
    for aid, r in agg.items():
        t = tot.get(aid)
        if t is None: tot[aid] = r; continue
        t[1] += r[1]
        for s, c in r[2].items(): t[2][s] = t[2].get(s, 0) + c
        t[3] = min(t[3], r[3]); t[4] = max(t[4], r[4])
def chunks(stream, size, limit):
    buf = b""; read = 0
    while True:
        data = stream.read(size)
        if not data: break
        read += len(data); buf += data
        cut = buf.rfind(b'<release id="')
        if cut > 0: yield buf[:cut]; buf = buf[cut:]
        if limit and read >= limit: break
    if buf and not limit: yield buf
def main():
    path, out = sys.argv[1], sys.argv[2]
    limit = int(sys.argv[sys.argv.index("--limit-mb") + 1]) * 1_000_000 if "--limit-mb" in sys.argv else 0
    gz = subprocess.Popen(["gzip", "-dc", path], stdout=subprocess.PIPE, bufsize=1 << 20)
    tot = {}; releases = 0; elec = 0; t0 = time.time(); pending = []; done = 0; lastgb = 0
    with Pool(3) as pool:
        def drain(all_=False):
            nonlocal releases, elec
            while pending and (all_ or len(pending) >= 7):
                n, el, agg = pending.pop(0).get(); releases += n; elec += el; merge(tot, agg)
        for c in chunks(gz.stdout, 16 << 20, limit):
            pending.append(pool.apply_async(work, (c,))); done += len(c); drain()
            if done // 5_000_000_000 > lastgb:
                lastgb = done // 5_000_000_000
                print(f"progress: {done/1e9:.0f} GB unpacked, {releases:,} releases, {len(tot):,} artists, {time.time()-t0:.0f}s", flush=True)
        drain(True)
    gz.terminate()
    rows = sorted(tot.items(), key=lambda kv: -kv[1][1]); written = 0
    with open(out, "w") as f:
        for aid, r in rows:
            if r[1] < 3: continue
            written += 1
            f.write(json.dumps({"id": aid, "name": html.unescape(r[0].decode("utf8", "replace")), "n": r[1], "years": [r[3] if r[3] != 9999 else None, r[4] or None],
                "styles": [[html.unescape(s.decode("utf8", "replace")), c] for s, c in sorted(r[2].items(), key=lambda x: -x[1])[:6]]}, ensure_ascii=False) + "\n")
    print(f"DONE: consumed {done} bytes, {releases:,} releases read, {elec:,} electronic, {len(tot):,} artists seen, {written:,} written (3+ electronic releases), {time.time()-t0:.0f}s", flush=True)
main()
