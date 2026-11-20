# Makes label_countries.jsonl(.gz) from Discogs' monthly releases dump (CC0): per label id, the countries printed on its releases. Run OFF the server (about 9 minutes on 4 cores).
# Same controls as the other passes (releases read must be 19,575,942 for the 2026-11-01 dump). Discogs has no "home country" field for a label; engine/labelstyle.ts pickCountry turns these counts into one.
#   python3 scripts/discogs_aggregate_countries.py releases.xml.gz label_countries.jsonl ; gzip -9 label_countries.jsonl
# One pass over Discogs' monthly releases dump (CC0): per label id, the countries printed on its releases (what Discogs records as each release's country).
#   python3 aggregate_countries.py releases.xml.gz label_countries.jsonl
import sys, re, subprocess, json, html, time
from multiprocessing import Pool
LABS = re.compile(rb'<labels>(.*?)</labels>', re.S); LAB = re.compile(rb'<label name=".*?"(?: catno=".*?")? id="(\d+)"')
CTRY = re.compile(rb'<country>(.*?)</country>'); SPLIT = re.compile(rb'(?=<release id=")')
def work(chunk):
    agg = {}; n = 0
    for b in SPLIT.split(chunk):
        if not b.startswith(b'<release id="'): continue
        n += 1
        m = LABS.search(b)
        if not m: continue
        ids = {int(i) for i in LAB.findall(m.group(1))}
        if not ids: continue
        c = CTRY.search(b); c = c.group(1) if c else b""
        for i in ids:
            r = agg.get(i)
            if r is None: r = agg[i] = [0, {}]
            r[0] += 1
            if c: r[1][c] = r[1].get(c, 0) + 1
    return n, agg
def merge(tot, agg):
    for i, r in agg.items():
        t = tot.get(i)
        if t is None: tot[i] = r; continue
        t[0] += r[0]
        for c, k in r[1].items(): t[1][c] = t[1].get(c, 0) + k
def chunks(stream, size):
    buf = b""
    while True:
        data = stream.read(size)
        if not data: break
        buf += data; cut = buf.rfind(b'<release id="')
        if cut > 0: yield buf[:cut]; buf = buf[cut:]
    if buf: yield buf
def main():
    path, out = sys.argv[1], sys.argv[2]
    gz = subprocess.Popen(["gzip", "-dc", path], stdout=subprocess.PIPE, bufsize=1 << 20)
    tot = {}; releases = 0; t0 = time.time(); pending = []; done = 0; last = 0
    with Pool(3) as pool:
        def drain(all_=False):
            nonlocal releases
            while pending and (all_ or len(pending) >= 7):
                n, agg = pending.pop(0).get(); releases += n; merge(tot, agg)
        for c in chunks(gz.stdout, 16 << 20):
            pending.append(pool.apply_async(work, (c,))); done += len(c); drain()
            if done // 10_000_000_000 > last:
                last = done // 10_000_000_000; print(f"progress: {done/1e9:.0f} GB unpacked, {releases:,} releases, {len(tot):,} labels, {time.time()-t0:.0f}s", flush=True)
        drain(True)
    gz.terminate(); w = 0
    with open(out, "w") as f:
        for i, r in tot.items():
            if r[0] < 3: continue
            w += 1
            f.write(json.dumps({"id": i, "n": r[0], "withCountry": sum(r[1].values()), "countries": [[html.unescape(c.decode("utf8", "replace")), k] for c, k in sorted(r[1].items(), key=lambda x: -x[1])[:4]]}, ensure_ascii=False) + "\n")
    print(f"DONE: {releases:,} releases read, {len(tot):,} labels seen, {w:,} written, {time.time()-t0:.0f}s", flush=True)
main()
