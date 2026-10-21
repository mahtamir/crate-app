# Known-answer control: analyse 4 tracks whose fingerprints were made on the main machine, and compare.
# A worker whose Essentia / TensorFlow / ffmpeg differ from the main machine would make fingerprints that do not
# line up with the rest. Passing = every cosine >= 0.995. Usage: python check_control.py <outdir>
import sys, json, base64, numpy as np
out = sys.argv[1]
ctl = json.load(open("control.json"))
idx = [l.rstrip("\n").split("\t") for l in open(out + "/index.tsv")]
vec = np.fromfile(out + "/vectors.f16", dtype=np.float16).reshape(-1, 1280).astype(np.float64)
by_track = {int(p[0]): int(p[2]) for p in idx if p[2] != "-"}
worst = 1.0; seen = 0
for c in ctl:
    if c["trackId"] not in by_track: print("missing", c["trackId"]); continue
    ref = np.frombuffer(base64.b64decode(c["vec"]), dtype=np.float16).astype(np.float64)
    got = vec[by_track[c["trackId"]]]
    cs = float(ref @ got / (np.linalg.norm(ref) * np.linalg.norm(got))); worst = min(worst, cs); seen += 1
    print(c["trackId"], f"cosine {cs:.5f}")
ok = seen == len(ctl) and worst >= 0.995
print("CONTROL", "PASSED" if ok else "FAILED", f"(worst {worst:.5f}, {seen}/{len(ctl)} compared)")
sys.exit(0 if ok else 1)
