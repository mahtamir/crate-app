#!/bin/bash
# bash worker/saver.sh <slice number> <branch to push to>      (from the repo root)
# Every 10 minutes, while the analysis runs: write finished 2000-track chunks and push them. Then one final save.
K=$1; BRANCH=$2
cd "$(dirname "$0")/.."
OUT=worker_out/slice$K
push() {
  git add "$OUT"
  if ! git diff --cached --quiet; then
    git commit -q -m "worker $K: chunks saved" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
    for wait in 0 2 4 8 16; do sleep $wait; git push -q origin HEAD:"$BRANCH" 2>&1 && { echo "$(date -u +%H:%M) pushed to $BRANCH"; break; } || echo "$(date -u +%H:%M) push failed, retrying"; done
  fi
}
while pgrep -f "worker/analyze_pool.py" >/dev/null; do
  python3 worker/checkpoint.py save --run run --repo "$OUT" --chunk 2000 && push
  sleep "${SAVER_SLEEP:-600}"
done
python3 worker/checkpoint.py save --run run --repo "$OUT" --chunk 2000 --final && push
echo "$(date -u +%H:%M) analysis ended, everything saved"
