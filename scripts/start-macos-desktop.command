#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -d .venv ]]; then
  python3 -m venv .venv
fi
source .venv/bin/activate
python -m pip install -q --upgrade pip
python -m pip install -q -r requirements.txt
python -m pip install -q 'pywebview>=5.0,<7.0'
if [[ ! -f .env ]]; then cp .env.example .env; fi
exec python -m meshops.desktop
