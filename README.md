# Crate sound fingerprints - complete set (data only)

Essentia Discogs-EffNet embeddings (1280 float16 numbers per track) for the 53,258 tracks in the Crate library export of
2026-10-21: 51,289 have a vector; 1,969 have none (no Deezer preview, too short, or a broken clip) and are listed in the
`.tsv` files with the reason. Merged from five machines; every track appears exactly once; the Deezer id of every line was
checked against the exported id list; control tracks reproduce the reference to cosine 1.000000.

`chunks/cNNNN.tsv`: `trackId <tab> deezerId <tab> row-or-"-" <tab> reason`. `chunks/cNNNN.f16`: the vectors of the lines that
have a row, in order, 2,560 bytes each. Rebuild the two files `scripts/soundimport.ts` reads:

    python3 checkpoint.py restore --run ~/sound-run --repo .

then `npm run soundimport -- ~/sound-run/index.tsv ~/sound-run/vectors.f16` (dry run first).
Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
