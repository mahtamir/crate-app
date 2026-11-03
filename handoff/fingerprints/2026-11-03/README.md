# Fingerprints made 2026-11-03 (61 vectors)

The tracks that were NOT in `handoff/fingerprints/2026-11-02/index.tsv` (already tried) when `soundmissing --export` was run again on the
live server: 63 fresh tracks. 61 got a vector (0 without a clip); 2 stayed unrecorded after a temporary error (the same kind of error as
before - run again to pick them up). Same machine, same package, same control as 2026-11-02 (4 control tracks, cosine 1.00000).

`index.tsv`: trackId, deezerId, row-or-"-", reason. `vectors.f16`: 61 rows of 2,560 bytes. Import (dry run first):
`CRATE_DB_PATH=... npm run soundimport -- handoff/fingerprints/2026-11-03/index.tsv handoff/fingerprints/2026-11-03/vectors.f16`

Licence: models CC BY-NC-ND 4.0, Essentia AGPL-3.0, non-commercial; private free beta; not for redistribution.
