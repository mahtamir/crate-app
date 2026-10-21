#!/bin/bash
# Run from the repo root:  bash worker/setup.sh      (installs Essentia + the one model file; about 10 minutes)
set -e
python3 -m venv venv
./venv/bin/pip install -q --upgrade pip
./venv/bin/pip install -q --pre essentia-tensorflow
mkdir -p models
[ -s models/discogs-effnet-bs64-1.pb ] || curl -sSL -o models/discogs-effnet-bs64-1.pb https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bs64-1.pb
ls -l models
./venv/bin/python -c "import essentia, numpy; print('essentia', essentia.__version__, 'numpy', numpy.__version__)"
python3 --version
nproc
