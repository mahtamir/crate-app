# Crate sound fingerprints - top-up 3 (data only)

4,477 tracks added 2026-10-26 (the artist fetches of lists 3-5). 4,359 have a vector (1280 float16 numbers, Essentia Discogs-EffNet); 118 have none
(117 no Deezer preview, 1 clip too short). Checked against the id list exported from the server: nothing missing, no Deezer id mismatch.

    python3 checkpoint.py restore --run ~/sound-topup3-run --repo .

then `npm run soundimport -- $HOME/sound-topup3-run/index.tsv $HOME/sound-topup3-run/vectors.f16 --write` (checks track id AND Deezer id).
Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
