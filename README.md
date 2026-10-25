# Crate sound fingerprints - top-up 1 (data only)

2,512 tracks added to the library after the first run (2026-10-20..25). 2,475 have a vector (1280 float16 numbers, Essentia
Discogs-EffNet); 37 have none (no Deezer preview). Checked against the id list exported from the server: nothing missing, no Deezer id
mismatch. Rebuild the two files `scripts/soundimport.ts` reads:

    python3 checkpoint.py restore --run ~/sound-topup-run --repo .

then `npm run soundimport -- ~/sound-topup-run/index.tsv ~/sound-topup-run/vectors.f16 --write` (the import checks track id AND Deezer id).
Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
