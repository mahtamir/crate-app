# Fingerprint top-up runbook (written 2026-10-25)

Songs added to the library after the last import have no sound fingerprint and get the OLD ranking (case 1 in `NEXT-SESSION-SCORING.md`).
This is how to give them one. Server steps are Mahta's, one command at a time; cloud steps are a Claude session's. All on branch
`claude/stoic-fermi-kel1b4` (merge to `main` only when she says so; a session may be blocked from pushing to `main`).

## A. See what is missing (server, read-only)
```
cd ~/Crate-pc && git fetch origin claude/stoic-fermi-kel1b4 && git checkout --detach FETCH_HEAD && CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run --silent soundmissing -- --tried ~/sound-run/index.tsv,~/sound-topup-run/index.tsv
```
Prints playable / with fingerprint / NEW (to fingerprint), artists, by day, and a time estimate. Add every finished top-up's `index.tsv` to `--tried`.

## B. Write the list for the workers (server)
Same command plus `--out`; the file lands in `dist/` under a random name, public until deleted:
```
cd ~/Crate-pc && F=ids-$(head -c6 /dev/urandom | od -An -tx1 | tr -d ' \n').txt && CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run --silent soundmissing -- --tried ~/sound-run/index.tsv,~/sound-topup-run/index.tsv --out ~/Crate/dist/$F && echo "FILE: $F"
```
Tell the session the `FILE:` name. Afterwards: `rm ~/Crate/dist/ids-*.txt`.

## C. Fingerprint (cloud session, needs usage; ~1.6 songs/s per machine, ~5 min setup)
1. `curl -o ids.txt http://crate-ai.duckdns.org/<FILE>`; check header `trackId,deezerId`, unique ids.
2. Split round-robin into N slices (3 workers handle ~2,500 songs in ~12 min), write `worker/slices/topupK.txt` on branch `claude/pool-worker`, push.
3. One session per slice (`create_session`, `source_url` https://github.com/mahtaaaaa/Crate, `source_revision` `claude/pool-worker`;
   it must be a branch with `package.json` or the environment's setup script fails). Each runs `bash worker/setup.sh && bash worker/control.sh`
   (must print CONTROL PASSED), then two tracked background tasks: `./venv/bin/python worker/analyze_pool.py --ids worker/slices/topupK.txt --out run --workers 10 --threads 1 --models models`
   and `SAVER_SLEEP=60 bash worker/saver.sh tK claude/pool-vectors-tK`. Small prompts: workers cost about $0.30-0.40 each.
4. When done: `python3 worker/merge_all.py --ids ids.txt --out merged <the chunks dirs>` (on branch `claude/pool-vectors`); require missing 0 and mismatch 0;
   publish `chunks/` + `checkpoint.py` + README on a new branch `claude/pool-vectors-topupN` (the 2026-10-25 one is `topup1`: 2,512 tracks, 2,475 vectors).
   Archive the worker sessions.

## D. Import (server, Mahta)
```
cd ~/Crate-pc && git fetch origin claude/pool-vectors-topupN && git worktree add --detach ~/sound-topupN FETCH_HEAD && python3 ~/sound-topupN/checkpoint.py restore --run ~/sound-topupN-run --repo ~/sound-topupN
cd ~/Crate-pc && CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run --silent soundimport -- ~/sound-topupN-run/index.tsv ~/sound-topupN-run/vectors.f16 --write
```
Expect: `would be written` = vectors, every `skipped` line 0. If it says the database is busy, run it again (safe). No restart needed: the app reads `track_sound` live.
Then run A again to see the new coverage.

## E. Adding artists (server)
`npm run add -- --now "Artist"` (in `~/Crate`) checks the name on Deezer, writes `data/seeds.txt` and grows that artist at once: the artist, **10** related
artists (fixed in `engine/discover.ts` `RELATED_ARTISTS`), their catalogues, up to 25 extra tracks per related artist. **There is no popularity filter**:
commercial related artists can come in. A "top 5, non-commercial" option does not exist yet (needs a code change + test). Without `--now` the
name waits for the nightly grow, whose artist fetch was reported off on 10-13 (UNVERIFIED now). Songs added this way have NO fingerprint until C and D
are done, so searches near them fall back to the old order: do C and D the same day. Keep batches small (10 artists), look at the report from A, then decide.
