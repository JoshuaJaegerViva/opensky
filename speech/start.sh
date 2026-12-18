#!/usr/bin/env bash
# Starts Opensky's local speech server: Parakeet hears, Qwen3-TTS speaks.
# The first run downloads about 2 GB. Both models run only on this Mac.
# To reuse a Python you already have, set SPEECH_PYTHON.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
home="${SPEECH_HOME:-$HOME/.cache/opensky-speech}"
python="${SPEECH_PYTHON:-$home/venv/bin/python}"

if [[ "$(uname -sm)" != "Darwin arm64" ]]; then
  echo "The local speech server needs a Mac with an Apple chip." >&2
  exit 1
fi
if [[ ! -x "$python" ]]; then
  command -v uv >/dev/null || { echo "Install uv first: https://docs.astral.sh/uv/" >&2; exit 1; }
  free=$(df -g "$HOME" | awk 'NR==2 {print $4}')
  if (( free < 5 )); then
    echo "Free at least 5 GB of storage first. You have $free GB." >&2
    exit 1
  fi
  uv venv --python 3.12 "$home/venv"
  uv pip install --python "$python" mlx-audio==0.6.12 mlx==0.32.5
fi
# Download the exact versions Opensky was tested with, or reuse them.
read -r hear speak < <(SPEECH_LINKS="$home/models" "$python" -I "$here/models.py")
exec "$python" -I "$here/server.py" --hear "$hear" --speak "$speak" "$@"
