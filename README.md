# Pool sound vectors (work in progress, data only)

Essentia Discogs-EffNet embeddings (1280 numbers per track, float16) for the playable tracks of the Crate library,
computed from each 30-second Deezer preview. Each clip was downloaded to a temporary file, analysed and deleted; only
these numbers are kept. Source list: 53,258 tracks (internal track id, Deezer id) exported 2026-10-21.

Files, in `chunks/`: `cNNNN.tsv` has one line per track in the order analysed: `trackId <tab> deezerId <tab> row <tab> error`
(`row` is `-` and `error` says why when there was no usable clip). `cNNNN.f16` holds the vectors of the lines that have a
row, in order, 2,560 bytes each (1280 x float16, little-endian). A `.tsv` is written last, so its presence means the pair is complete.

Rebuild the run files (and resume the job, which skips tracks already in `index.tsv`):
    python checkpoint.py restore --run run --repo .
then start `analyze_pool.py` again with `--out run` (see the Crate repo, branch claude/stoic-fermi-kel1b4, handoff notes).

Licence note: the models are CC BY-NC-ND 4.0 (non-commercial) and the library is AGPL-3.0 for non-commercial use (MTG-UPF).
This is a private, free, non-commercial beta. Not for redistribution.
