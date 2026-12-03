#!/usr/bin/env bash
# Starts the Berwarna AI server on this laptop so the phone (same Wi-Fi) can use it.
# Needs Ollama running with a vision model (see OLLAMA_MODEL in backend/.env, default qwen3.5:4b below).
# Usage: backend/run-laptop-server.sh [port]
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-8000}"
[ -x .venv/bin/uvicorn ] || { echo "Belum ada .venv. Jalankan: uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt" >&2; exit 1; }
export OLLAMA_MODEL="${OLLAMA_MODEL:-qwen3.5:4b}"
echo "Alamat untuk ponsel: http://$(ipconfig getifaddr en0 2>/dev/null || echo '<IP-laptop>'):$PORT  (model: $OLLAMA_MODEL)"
exec .venv/bin/uvicorn main:app --host 0.0.0.0 --port "$PORT"
