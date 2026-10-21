# Worker instructions (Crate sound fingerprints)

One of several machines each fingerprinting its own slice of the library (worker/slices/sliceK.txt).
Everything runs from the repo root. Never push anywhere except the branch you were given.
1. `bash worker/setup.sh`
2. `bash worker/control.sh`   -> must print CONTROL PASSED. If it prints CONTROL FAILED, stop and report the output.
3. Analysis (resumable; safe to re-run any time):
   `./venv/bin/python worker/analyze_pool.py --ids worker/slices/slice$K.txt --out run --workers W --threads 1 --models models >> run.log 2>&1`
   with W about 2.5 x the number of cores.
4. Saver (separate process): `bash worker/saver.sh $K claude/pool-vectors-w$K >> saver.log 2>&1`
5. When the analysis ends, run step 3 once more (it picks up anything marked retry-later), then step 4's final save.
