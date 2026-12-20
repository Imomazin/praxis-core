#!/usr/bin/env bash
# Bundle and run a TypeScript script that imports engine modules (dev utility).
set -euo pipefail
src="$1"; shift
out="$(mktemp -d)/run.mjs"
npx rolldown "$src" --format esm --platform node -o "$out" >/dev/null
node "$out" "$@"
