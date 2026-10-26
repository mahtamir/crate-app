# Crate sound fingerprints - top-up 4 (data only)

4,508 tracks added 2026-10-26 (the artist fetches of list 6 and the previews run after top-up 3). 4,415 have a vector (1280 float16 numbers, Essentia Discogs-EffNet); 93 have none
(91 no Deezer preview, 2 clips too short). Checked against the id list exported from the server: nothing missing, no Deezer id mismatch.

    python3 checkpoint.py restore --run ~/sound-topup4-run --repo .

then `npm run soundimport -- $HOME/sound-topup4-run/index.tsv $HOME/sound-topup4-run/vectors.f16 --write` (checks track id AND Deezer id).
Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
