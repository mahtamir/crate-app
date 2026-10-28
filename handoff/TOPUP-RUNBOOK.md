# Fingerprint top-up runbook (written 2026-10-25)

Songs added to the library after the last import have no sound fingerprint and get the OLD ranking (case 1 in `NEXT-SESSION-SCORING.md`).
This is how to give them one. Server steps are Mahta's, one command at a time; cloud steps are a Claude session's. All on branch
`claude/stoic-fermi-kel1b4` (merge to `main` only when she says so; a session may be blocked from pushing to `main`).

## A. See what is missing (server, read-only)
```
cd ~/Crate-pc && git fetch origin claude/stoic-fermi-kel1b4 && git checkout --detach FETCH_HEAD && CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run --silent soundmissing -- --tried $HOME/sound-run/index.tsv,$HOME/sound-topup-run/index.tsv,$HOME/sound-topup2-run/index.tsv,$HOME/sound-topup3-run/index.tsv
```
Prints playable / with fingerprint / NEW (to fingerprint), artists, by day, and a time estimate. Add every finished top-up's `index.tsv` to `--tried`.

## B. Write the list for the workers (server)
Same command plus `--out`; the file lands in `dist/` under a random name, public until deleted:
```
cd ~/Crate-pc && F=ids-$(head -c6 /dev/urandom | od -An -tx1 | tr -d ' \n').txt && CRATE_DB_PATH=/root/Crate/data/crate.sqlite npm run --silent soundmissing -- --tried $HOME/sound-run/index.tsv,$HOME/sound-topup-run/index.tsv,$HOME/sound-topup2-run/index.tsv,$HOME/sound-topup3-run/index.tsv --out ~/Crate/dist/$F && echo "FILE: $F"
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

## E. Adding artists (server; options added 2026-10-25)
`npm run add -- --now "Artist"` checks the name on Deezer, writes `data/seeds.txt` and grows that artist at once: the artist, its related artists
and their catalogues (up to 25 extra tracks per related artist). New env options (`engine/discover.ts`, unset = old behaviour exactly):
`CRATE_RELATED_ARTISTS` (how many related, default 10) and `CRATE_RELATED_MAX_FANS` (skip related artists with more Deezer fans, take the next ones).
The artist you name is never filtered. Run it from `~/Crate-pc` with `CRATE_DB_PATH`, `CRATE_SEEDS_PATH=/root/Crate/data/seeds.txt`, `DOTENV_CONFIG_PATH=/root/Crate/.env`
(the live app code is not touched). Then `npm run previews` attaches preview clips (growth stores most tracks without one; only playable tracks can be
fingerprinted), then B, C, D. Estimate: ~40% of stored tracks end up playable (CLAUDE.md fact). Deezer's quota is shared with live searches: pause between artists.

## F. Log of runs
- topup1 2026-10-25: 2,512 tracks, 2,475 vectors. topup2 2026-10-25: 2,139 / 2,111. **topup3 2026-10-26: 4,477 / 4,359** (118 without: 117 no Deezer preview, 1 clip too short), 4 workers, ~$1.67, ~20 min.
  After the import: 60,234 of 62,455 playable tracks have a vector (96.4%, measured by `soundimport` on the live DB). The `--tried` list above now has all four index files.
- Gotcha (2026-10-26): `ps aux | grep -c "[n]pm run --silent previews"` is the WRONG way to see whether previews are still running (the process is renamed); use `pgrep -f "scripts/grow.ts"`.
  A `pgrep -f scripts/add` check can read 0 during the 30 s pause between artists of a fetch loop; use `ps aux | grep -c "[a]dd -- --now"` (matches the loop's own command line).
- **topup4 2026-10-26: 4,508 tracks / 4,415 vectors** (93 without: 91 no Deezer preview, 2 clip too short), 4 workers, ~$1.64, ~35 min (one worker started ~25 min late and its push lagged: check each branch with `git ls-tree`, not only the session status). Branch `claude/pool-vectors-topup4`; restore from a fresh clone verified (4,508 lines, 4,415 vectors). Add `$HOME/sound-topup4-run/index.tsv` to `--tried` after importing it.
- **topup5 2026-10-26: 2,512 tracks / 2,498 vectors** (14 without: no Deezer preview), 3 workers, ~$1.1. Branch `claude/pool-vectors-topup5`, restore from a fresh clone verified. One worker's machine HUNG in `setup.sh` (`pip install --pre essentia-tensorflow` never finished, no error, 0 CPU for 30 min, idle session): a fresh session on a new branch (`y3b`) redid its slice in ~25 min. If a worker is silent 15+ min after setup, message it, then replace it; do not wait. Add `$HOME/sound-topup5-run/index.tsv` to `--tried` after importing.
- **topup6 2026-10-28: 5,470 of 5,471 tracks / 5,315 vectors** (155 without: 148 no Deezer preview, 7 clip too short), 4 workers, ~35 min, ~$1.6. Branch `claude/pool-vectors-topup6`, restore from a fresh clone verified. ONE track (80986) was missing from worker z3's chunk (1,367 of 1,368 rows): it is in no index, so the next `soundmissing` list includes it again; accepting one missing is fine, the id-list check is the control. Add `$HOME/sound-topup6-run/index.tsv` to `--tried` after importing.
