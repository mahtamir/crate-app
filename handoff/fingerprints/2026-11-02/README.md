# Fingerprints made 2026-11-02 (350 vectors)

Essentia Discogs-EffNet embeddings (1280 float16 numbers per track) for tracks that had no fingerprint, made on one cloud machine
(4 cores, 10 workers, 254 s) from the list `soundmissing --export` wrote on the live server (2,764 tracks with a Deezer id; 35 more
playable tracks have no Deezer id and were left out).

Known-answer control before the run: 4 tracks fingerprinted earlier on the main machine reproduced with cosine 1.00000.

Result: 350 with a vector, 2,394 "no preview" (Deezer returned no clip and `readable=False` for every one of 20 re-asked slowly; 5 control
tracks that succeeded showed a clip), 18 "clip too short", 2 left unrecorded (temporary error twice). Cause of "no preview" NOT established:
it was measured from a cloud machine's address only.

`index.tsv`: trackId, deezerId, row-or-"-", reason. `vectors.f16`: 350 rows of 2,560 bytes. Import (dry run first):
`CRATE_DB_PATH=... npm run soundimport -- handoff/fingerprints/2026-11-02/index.tsv handoff/fingerprints/2026-11-02/vectors.f16`

Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
