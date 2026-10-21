#!/bin/bash
# Run from the repo root after setup.sh. Fingerprints 4 tracks that the main machine already did and compares.
# Prints CONTROL PASSED or CONTROL FAILED. Do not start the real run unless it passed.
cd "$(dirname "$0")/.."
./venv/bin/python - <<'PY'
import json
c = json.load(open("worker/control.json"))
open("ctl_ids.txt", "w").write("trackId,deezerId\n" + "".join(f"{x['trackId']},{x['deezerId']}\n" for x in c))
PY
rm -rf ctl_out
./venv/bin/python worker/analyze_pool.py --ids ctl_ids.txt --out ctl_out --workers 2 --threads 1 --models models 2>&1 | grep -v WARNING | tail -3
cd worker && ../venv/bin/python check_control.py ../ctl_out
