# Merge the chunk sets from several machines into ONE set of 2000-track chunks, checking as it goes.
#   python merge_all.py --ids ids.txt --out merged  SRC [SRC ...]
# where each SRC is a directory that contains cNNNN.tsv/.f16 pairs (a `chunks` folder). Prints what is missing.
import os, sys, argparse
ap = argparse.ArgumentParser(); ap.add_argument("--ids"); ap.add_argument("--out"); ap.add_argument("--chunk", type=int, default=2000)
ap.add_argument("src", nargs="+"); a = ap.parse_args()
ROW = 2560
seen = {}; dups = 0; lines = []; blob = bytearray()
for src in a.src:
    names = sorted(f[:-4] for f in os.listdir(src) if f.endswith(".tsv"))
    n_here = 0
    for n in names:
        data = open(f"{src}/{n}.f16", "rb").read()
        part = [l for l in open(f"{src}/{n}.tsv").read().splitlines() if l]
        rows = sum(1 for l in part if l.split("\t")[2] != "-")
        assert len(data) == rows * ROW, f"{src}/{n}: {len(data)} bytes for {rows} rows"
        k = 0
        for l in part:
            p = l.split("\t"); tid = int(p[0])
            if tid in seen: dups += 1; (k := k + (0 if p[2] == "-" else 1)); continue
            seen[tid] = True
            if p[2] != "-": blob += data[k * ROW:(k + 1) * ROW]; k += 1; p[2] = str(len(blob) // ROW - 1)
            lines.append("\t".join(p)); n_here += 1
    print(f"{src}: {len(names)} chunks, {n_here} new tracks")
want = {int(l.split(",")[0]): int(l.split(",")[1]) for l in open(a.ids).read().splitlines()[1:]}
missing = [t for t in want if t not in seen]; extra = [t for t in seen if t not in want]
# every Deezer id must be the one in the id list
bad = sum(1 for l in lines if want.get(int(l.split("\t")[0])) not in (None, int(l.split("\t")[1])))
os.makedirs(a.out + "/chunks", exist_ok=True)
vec_at = 0
for i in range(0, len(lines), a.chunk):
    part = lines[i:i + a.chunk]; nrows = sum(1 for l in part if l.split("\t")[2] != "-")
    name = f"{a.out}/chunks/c{i // a.chunk + 1:04d}"
    open(name + ".f16", "wb").write(bytes(blob[vec_at * ROW:(vec_at + nrows) * ROW])); vec_at += nrows
    open(name + ".tsv", "w").write("\n".join(part) + "\n")
nvec = len(blob) // ROW
nofail = {}
for l in lines:
    p = l.split("\t")
    if p[2] == "-": nofail[p[3]] = nofail.get(p[3], 0) + 1
print(f"\nMERGED: {len(lines)} tracks, {nvec} with a vector, duplicates dropped {dups}")
print(f"in the id list: {len(want)} | missing: {len(missing)} | not in list: {len(extra)} | Deezer id mismatch: {bad}")
print("no-vector reasons:", nofail)
if missing: open(a.out + "/missing_ids.txt", "w").write("trackId,deezerId\n" + "".join(f"{t},{want[t]}\n" for t in missing))
print("missing ids written to", a.out + "/missing_ids.txt" if missing else "nothing missing")
