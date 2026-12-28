#!/usr/bin/env sh
set -eu

PORT="${1:-4173}"
./scripts/build.sh dist

if command -v bun >/dev/null 2>&1; then
  exec bun vendor/blood-web/js/serve.mjs dist "$PORT"
elif command -v node >/dev/null 2>&1; then
  exec node scripts/serve.mjs dist "$PORT"
elif command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT" --directory dist
else
  echo "Built dist/. Serve it with any static HTTP server." >&2
  exit 1
fi
