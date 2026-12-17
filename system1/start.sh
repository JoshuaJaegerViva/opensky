#!/usr/bin/env bash
# Starts Sage for Opensky. The first run downloads about 2.5 GB.
# To reuse what you already have, set SAGE_PYTHON and SAGE_MODEL.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
home="${SAGE_HOME:-$HOME/.cache/opensky-system1}"
python="${SAGE_PYTHON:-$home/venv/bin/python}"
model="${SAGE_MODEL:-$home/sage}"

if [[ "$(uname -sm)" != "Darwin arm64" ]]; then
  echo "Sage needs a Mac with an Apple chip." >&2
  exit 1
fi
if [[ ! -x "$python" || ! -f "$model/inference.py" ]]; then
  command -v uv >/dev/null || { echo "Install uv first: https://docs.astral.sh/uv/" >&2; exit 1; }
  free=$(df -g "$HOME" | awk 'NR==2 {print $4}')
  if (( free < 6 )); then
    echo "Free at least 6 GB of storage first. You have $free GB." >&2
    exit 1
  fi
fi
if [[ ! -x "$python" ]]; then
  uv venv --python 3.12 "$home/venv"
  uv pip install --python "$python" intern-decision-mlx==0.1.0 mlx-vlm==0.7.12 mlx==0.32.5
fi
if [[ ! -f "$model/inference.py" ]]; then
  "$(dirname "$python")/python" -c '
import sys
from huggingface_hub import snapshot_download
snapshot_download("internlm/Sage-Decision-1.5-0.8B", local_dir=sys.argv[1])' "$model"
fi
exec "$python" -I "$here/server.py" --model "$model" "$@"
