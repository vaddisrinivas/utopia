#!/bin/bash
# scripts/smoke-local.sh <dir>: serve a built site on a free localhost port and run the release's site smoke (scripts/smoke-release.sh site) against it.
set -eu
D=${1:?usage: smoke-local.sh <dir>}; [ -d "$D" ] || { echo "smoke-local: $D is not a directory" >&2; exit 1; }
P=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
python3 -m http.server "$P" --bind 127.0.0.1 --directory "$D" >/dev/null 2>&1 & S=$!
trap 'kill $S 2>/dev/null || true' EXIT
for _ in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null "http://127.0.0.1:$P/" && break; sleep 0.3; done
SMOKE_WAIT=1 "$(dirname "$0")/smoke-release.sh" site "http://127.0.0.1:$P"
