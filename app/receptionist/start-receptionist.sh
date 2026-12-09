#!/bin/sh
set -eu
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22.13 or later is required. See SETUP.md." >&2
  exit 1
fi
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$DIR/launch.mjs" "$@"
