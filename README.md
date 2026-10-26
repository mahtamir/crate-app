# Crate sound fingerprints - top-up 5 (data only)

2,512 tracks added 2026-10-26 (the artist fetches of lists 7 and 8 and the previews run after top-up 4). 2,498 have a vector (1280 float16 numbers, Essentia Discogs-EffNet); 14 have none
(no Deezer preview). Checked against the id list exported from the server: nothing missing, no Deezer id mismatch.

    python3 checkpoint.py restore --run ~/sound-topup5-run --repo .

then `npm run soundimport -- $HOME/sound-topup5-run/index.tsv $HOME/sound-topup5-run/vectors.f16 --write` (checks track id AND Deezer id).
Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
