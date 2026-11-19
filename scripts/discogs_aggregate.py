# Makes labels_agg.jsonl(.gz) from Discogs' monthly releases dump (CC0, https://data.discogs.com/). Run OFF the server (it took about 10 minutes on 4 cores; the dump is ~11 GB; memory use was not measured, the machine had 16 GB).
#   curl -L -o releases.xml.gz "https://data.discogs.com/?download=data%2F<year>%2Fdiscogs_<yyyymmdd>_releases.xml.gz"   and check it against discogs_<yyyymmdd>_CHECKSUM.txt
#   python3 scripts/discogs_aggregate.py releases.xml.gz labels_agg.jsonl ; gzip -9 labels_agg.jsonl
# Controls used when it was built (2026-11-19): the count of "<release id=" read must equal an independent count over the same bytes (19,575,942 for the 2026-11-01 dump), and
# label 5 (Svek, the label of release 1) must come out Deep House / Tech House / Techno. See handoff/DELIVERY-2026-11-19-LABEL-STYLES.md.
# One pass over Discogs' monthly releases dump (CC0): per label id, how many releases, which genres/styles, year range, main artists.
#   python3 aggregate.py releases.xml.gz out.jsonl [--limit-mb N]
import sys, re, subprocess, json, html, time, collections
from multiprocessing import Pool
LABS = re.compile(rb'<labels>(.*?)</labels>', re.S)
LAB = re.compile(rb'<label name="(.*?)"(?: catno=".*?")? id="(\d+)"')
STY = re.compile(rb'<style>(.*?)</style>'); GEN = re.compile(rb'<genre>(.*?)</genre>')
YR = re.compile(rb'<released>(\d{4})'); ART = re.compile(rb'<artists>(.*?)</artists>', re.S); NAM = re.compile(rb'<name>(.*?)</name>')
SPLIT = re.compile(rb'(?=<release id=")')
ART_CAP = 300
def work(chunk):
    agg = {}; n = 0
    for b in SPLIT.split(chunk):
        if not b.startswith(b'<release id="'): continue
        n += 1
        m = LABS.search(b)
        if not m: continue
        labs = {int(i): nm for nm, i in LAB.findall(m.group(1))}
        if not labs: continue
        sty = STY.findall(b); gen = GEN.findall(b); y = YR.search(b); y = int(y.group(1)) if y else None
        a = ART.search(b); names = [x for x in NAM.findall(a.group(1)) if x != b"Various"] if a else []
        for lid, nm in labs.items():
            r = agg.get(lid)
            if r is None: r = agg[lid] = [nm, 0, {}, {}, 9999, 0, {}]
            r[1] += 1
            for s in sty: r[2][s] = r[2].get(s, 0) + 1
            for g in gen: r[3][g] = r[3].get(g, 0) + 1
            if y and 1900 <= y <= 2100:
                if y < r[4]: r[4] = y
                if y > r[5]: r[5] = y
            for x in names:
                if x in r[6] or len(r[6]) < ART_CAP: r[6][x] = r[6].get(x, 0) + 1
    return n, agg
def merge(tot, agg):
    for lid, r in agg.items():
        t = tot.get(lid)
        if t is None: tot[lid] = r; continue
        t[1] += r[1]
        for k in (2, 3):
            for s, c in r[k].items(): t[k][s] = t[k].get(s, 0) + c
        t[4] = min(t[4], r[4]); t[5] = max(t[5], r[5])
        for x, c in r[6].items():
            if x in t[6] or len(t[6]) < 4 * ART_CAP: t[6][x] = t[6].get(x, 0) + c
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
    tot = {}; releases = 0; t0 = time.time(); pending = []; done_mb = 0
    with Pool(3) as pool:
        def drain(all_=False):
            nonlocal releases
            while pending and (all_ or len(pending) >= 7):
                n, agg = pending.pop(0).get(); releases += n; merge(tot, agg)
        for c in chunks(gz.stdout, 16 << 20, limit):
            pending.append(pool.apply_async(work, (c,))); done_mb += len(c) / 1e6; drain()
            if int(done_mb) % 1000 < 17 and int(done_mb) >= 1000 and not getattr(main, "last", 0) == int(done_mb) // 1000:
                main.last = int(done_mb) // 1000
                print(f"progress: {done_mb/1000:.0f} GB unpacked, {releases:,} releases, {len(tot):,} labels, {time.time()-t0:.0f}s", flush=True)
        drain(True)
    gz.terminate()
    rows = sorted(tot.items(), key=lambda kv: -kv[1][1])
    with open(out, "w") as f:
        for lid, r in rows:
            if r[1] < 3: continue
            f.write(json.dumps({"id": lid, "name": html.unescape(r[0].decode("utf8", "replace")), "n": r[1], "years": [r[4] if r[4] != 9999 else None, r[5] or None],
                "styles": [[html.unescape(s.decode("utf8", "replace")), c] for s, c in sorted(r[2].items(), key=lambda x: -x[1])[:8]],
                "genres": [[html.unescape(s.decode("utf8", "replace")), c] for s, c in sorted(r[3].items(), key=lambda x: -x[1])[:4]],
                "artists": [[html.unescape(s.decode("utf8", "replace")), c] for s, c in sorted(r[6].items(), key=lambda x: -x[1])[:30]]}, ensure_ascii=False) + "\n")
    print(f"DONE: consumed {done_mb*1e6:.0f} bytes, {releases:,} releases read, {len(tot):,} labels seen, {sum(1 for r in tot.values() if r[1]>=3):,} written (3+ releases), {time.time()-t0:.0f}s", flush=True)
main()
