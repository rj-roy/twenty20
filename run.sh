#!/usr/bin/env bash
# Launch 20·20·20 on Linux as a standalone app window (Chrome/Chromium),
# falling back to the default browser.
set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-8080}"
URL="http://localhost:${PORT}/"
PY="${PYTHON:-python3}"

"$PY" serve.py --port "$PORT" &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT INT TERM

# Give the server a moment to bind.
for _ in $(seq 1 30); do
  if curl -fsS "$URL" >/dev/null 2>&1; then break; fi
  sleep 0.1
done

APP_ARGS=(--app="$URL" --window-size=560,940 --user-data-dir="${TMPDIR:-/tmp}/twenty20-profile")

if command -v google-chrome >/dev/null 2>&1; then
  google-chrome "${APP_ARGS[@]}" >/dev/null 2>&1 &
elif command -v google-chrome-stable >/dev/null 2>&1; then
  google-chrome-stable "${APP_ARGS[@]}" >/dev/null 2>&1 &
elif command -v chromium >/dev/null 2>&1; then
  chromium "${APP_ARGS[@]}" >/dev/null 2>&1 &
elif command -v microsoft-edge >/dev/null 2>&1; then
  microsoft-edge "${APP_ARGS[@]}" >/dev/null 2>&1 &
elif command -v brave-browser >/dev/null 2>&1; then
  brave-browser "${APP_ARGS[@]}" >/dev/null 2>&1 &
else
  xdg-open "$URL" >/dev/null 2>&1 || true
fi

wait "$SERVER_PID"
