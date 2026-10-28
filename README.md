# Crate sound fingerprints - top-up 6 (data only)

5,471 tracks were on the id list (artist fetches of list 9 and the previews run after top-up 5, 2026-10-27/28). 5,470 came back: 5,315 have a vector
(1280 float16 numbers, Essentia Discogs-EffNet), 155 have none (148 no Deezer preview, 7 clips too short). One track (80986) was not returned by its worker
and is not in the index, so the next `soundmissing` list picks it up again. Checked against the id list exported from the server: no Deezer id mismatch, nothing unknown.

    python3 checkpoint.py restore --run ~/sound-topup6-run --repo .

then `npm run soundimport -- $HOME/sound-topup6-run/index.tsv $HOME/sound-topup6-run/vectors.f16 --write` (checks track id AND Deezer id).
Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
