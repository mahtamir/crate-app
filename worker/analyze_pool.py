# Batch: Essentia embedding (1280 numbers) for every playable track. Resumable, order is a fixed shuffle so any partial result is a
# uniform sample. Each clip is downloaded to a temp file, analysed, deleted. Only numbers are kept.
#   vectors.f16  appended rows of 1280 float16      index.tsv  trackId \t deezerId \t row | - \t error
import os, sys, time, json, random, tempfile, urllib.request, argparse
ap = argparse.ArgumentParser()
ap.add_argument("--ids"); ap.add_argument("--out"); ap.add_argument("--workers", type=int, default=4)
ap.add_argument("--threads", type=int, default=1); ap.add_argument("--limit", type=int, default=0); ap.add_argument("--models")
a = ap.parse_args()
os.environ.update(OMP_NUM_THREADS=str(a.threads), TF_NUM_INTRAOP_THREADS=str(a.threads), TF_NUM_INTEROP_THREADS="1", TF_CPP_MIN_LOG_LEVEL="3")
import numpy as np
from multiprocessing import Pool
_emb = None
PERMANENT = {"no preview", "clip too short", "deezer:800"}
def init():
    global _emb
    from essentia.standard import TensorflowPredictEffnetDiscogs
    _emb = TensorflowPredictEffnetDiscogs(graphFilename=a.models + "/discogs-effnet-bs64-1.pb", output="PartitionedCall:1")
def work(row):
    from essentia.standard import MonoLoader
    tid, did = row; err = "?"
    for attempt in range(3):
        try:
            meta = json.load(urllib.request.urlopen(f"https://api.deezer.com/track/{did}", timeout=20))
            if "error" in meta:
                code = meta["error"].get("code")
                if code == 800: return tid, did, None, "deezer:800"          # no such track: permanent
                err = "deezer:" + str(code); time.sleep(5 * (attempt + 1)); continue   # quota etc: wait and retry
            url = meta.get("preview")
            if not url: return tid, did, None, "no preview"
            with tempfile.NamedTemporaryFile(suffix=".mp3") as f:
                f.write(urllib.request.urlopen(url, timeout=30).read()); f.flush()
                audio = MonoLoader(filename=f.name, sampleRate=16000, resampleQuality=4)()
            if len(audio) < 16000 * 5: return tid, did, None, "clip too short"
            return tid, did, _emb(audio).mean(axis=0).astype(np.float16).tobytes(), ""
        except Exception as e:
            err = type(e).__name__ + ":" + str(e)[:50]; time.sleep(2 * (attempt + 1))
    return tid, did, None, err
if __name__ == "__main__":
    os.makedirs(a.out, exist_ok=True)
    rows = [l.strip().split(",") for l in open(a.ids)][1:]
    rows = [(int(r[0]), int(r[1])) for r in rows]
    random.Random(20261021).shuffle(rows)
    idx_f, vec_f = a.out + "/index.tsv", a.out + "/vectors.f16"
    done = set(); nrows = 0
    if os.path.exists(idx_f):
        raw = open(idx_f, "rb").read()
        if raw and not raw.endswith(b"\n"):                   # cut a half-written last line off the file itself
            open(idx_f, "wb").write(raw[: raw.rfind(b"\n") + 1])
        for l in open(idx_f):
            if not l.endswith("\n"): continue          # half-written last line
            p = l.rstrip("\n").split("\t"); done.add(int(p[0]))
            if p[2] != "-": nrows += 1
    # A crash can leave vector bytes the index never recorded (or half a line). Appending after them would
    # shift every later row, so cut both files back to what the index vouches for before going on.
    if os.path.exists(vec_f):
        want = nrows * 2560
        if os.path.getsize(vec_f) != want:
            print(f"vectors.f16 holds {os.path.getsize(vec_f)} bytes, index vouches for {want}: trimming", flush=True)
            with open(vec_f, "r+b") as vf0: vf0.truncate(want)
    todo = [r for r in rows if r[0] not in done]
    if a.limit: todo = todo[:a.limit]
    print(f"{len(rows)} tracks, {len(done)} done, {len(todo)} to do, workers {a.workers}, threads {a.threads}", flush=True)
    t0 = time.time(); n = 0; fails = 0; transient = 0
    with Pool(a.workers, initializer=init) as pool, open(idx_f, "a") as ix, open(vec_f, "ab") as vf:
        for tid, did, vec, err in pool.imap(work, todo, chunksize=2):
            if vec is None and err not in PERMANENT:       # network / quota trouble: not an answer, leave it for the next pass
                transient += 1; continue
            if vec is None: ix.write(f"{tid}\t{did}\t-\t{err}\n"); fails += 1
            else: vf.write(vec); ix.write(f"{tid}\t{did}\t{nrows}\t\n"); nrows += 1
            n += 1
            if n % 50 == 0:
                ix.flush(); vf.flush()
                print(f"{n}/{len(todo)}  {n/(time.time()-t0):.2f} clips/s  fails {fails}  retry-later {transient}", flush=True)
        ix.flush(); vf.flush()
    print(f"retry-later (not recorded, run again to pick them up): {transient}", flush=True)
    print(f"finished {n} in {time.time()-t0:.0f}s ({n/(time.time()-t0):.2f} clips/s), {fails} without a usable clip", flush=True)
