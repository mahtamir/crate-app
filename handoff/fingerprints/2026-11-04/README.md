# Fingerprints made 2026-11-04 (4,803 vectors)

The tracks in the list `soundmissing --export` wrote on the live server (7,262 rows) that were not already tried on 2026-11-02/03:
4,850 fresh tracks, mostly the artists fetched on 11-04. Same machine, package and control as before (4 control tracks, cosine 1.00000
on 2026-11-02; not re-run for this batch).

Result: 4,803 with a vector, 45 "no preview" (Deezer returned no clip to this machine), 2 left unrecorded (temporary error, again on a
retry). The run took 2,909 s (1.67 clips/s); earlier runs went about 11 clips/s and the cause of the difference is not established.

`index.tsv`: trackId, deezerId, row-or-"-", reason. `vectors.f16`: 4,803 rows of 2,560 bytes (12.3 MB). Import (dry run first):
`CRATE_DB_PATH=... npm run soundimport -- handoff/fingerprints/2026-11-04/index.tsv handoff/fingerprints/2026-11-04/vectors.f16`

Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
NOTE: 12 MB of binary data. This branch is not meant to be merged into main as is.
