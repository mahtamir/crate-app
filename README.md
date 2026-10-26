# Crate sound fingerprints - top-up 2 (data only)

2,139 tracks added 2026-10-25 (the artist fetch). 2,111 have a vector (1280 float16 numbers, Essentia Discogs-EffNet); 28 have none
(27 no Deezer preview, 1 clip too short). Checked against the id list exported from the server: nothing missing, no Deezer id mismatch.

    python3 checkpoint.py restore --run ~/sound-topup2-run --repo .

then `npm run soundimport -- $HOME/sound-topup2-run/index.tsv $HOME/sound-topup2-run/vectors.f16 --write` (checks track id AND Deezer id).
Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
