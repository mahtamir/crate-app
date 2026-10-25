# Save completed chunks of the analysis into a git working copy, and (restore mode) rebuild the run files from them.
#   python checkpoint.py save    --run run --repo pv [--chunk 4000] [--final]
#   python checkpoint.py restore --run run2 --repo pv
import os, sys, argparse
ap = argparse.ArgumentParser(); ap.add_argument("mode"); ap.add_argument("--run"); ap.add_argument("--repo")
ap.add_argument("--chunk", type=int, default=4000); ap.add_argument("--final", action="store_true"); a = ap.parse_args()
ROW = 1280 * 2
def read_index(run):
    lines = [l.rstrip("\n") for l in open(run + "/index.tsv")] if os.path.exists(run + "/index.tsv") else []
    vsize = os.path.getsize(run + "/vectors.f16") if os.path.exists(run + "/vectors.f16") else 0
    ok = []                                  # only lines whose vector bytes are really on disk
    for l in lines:
        p = l.split("\t")
        if p[2] != "-" and (int(p[2]) + 1) * ROW > vsize: break
        ok.append(l)
    return ok
if a.mode == "save":
    lines = read_index(a.run); os.makedirs(a.repo + "/chunks", exist_ok=True)
    full = len(lines) // a.chunk
    n_chunks = full + (1 if a.final and len(lines) % a.chunk else 0)
    new = 0
    with open(a.run + "/vectors.f16", "rb") as vf:
        for k in range(n_chunks):
            name = f"{a.repo}/chunks/c{k+1:04d}"
            if os.path.exists(name + ".tsv"): continue
            part = lines[k * a.chunk:(k + 1) * a.chunk]
            rows = [int(l.split("\t")[2]) for l in part if l.split("\t")[2] != "-"]
            data = b""
            if rows:
                vf.seek(rows[0] * ROW); data = vf.read(len(rows) * ROW)
                assert len(data) == len(rows) * ROW and rows == list(range(rows[0], rows[0] + len(rows)))
            open(name + ".f16", "wb").write(data)
            open(name + ".tsv", "w").write("\n".join(part) + "\n")      # written last: a .tsv means the chunk is complete
            new += 1
    print(f"{len(lines)} analysed so far, {n_chunks} chunks on disk, {new} new")
elif a.mode == "restore":
    os.makedirs(a.run, exist_ok=True)
    names = sorted(f[:-4] for f in os.listdir(a.repo + "/chunks") if f.endswith(".tsv"))
    out_idx, nrows = [], 0
    with open(a.run + "/vectors.f16", "wb") as vf:
        for n in names:
            data = open(f"{a.repo}/chunks/{n}.f16", "rb").read(); vf.write(data)
            for l in open(f"{a.repo}/chunks/{n}.tsv").read().splitlines():
                p = l.split("\t")
                if p[2] != "-": p[2] = str(nrows); nrows += 1
                out_idx.append("\t".join(p))
    open(a.run + "/index.tsv", "w").write("\n".join(out_idx) + "\n")
    print(f"restored {len(out_idx)} lines, {nrows} vectors from {len(names)} chunks")
