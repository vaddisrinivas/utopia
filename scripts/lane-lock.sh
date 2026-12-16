#!/usr/bin/env bash
# Run a command holding one of N machine-wide slots (default 5), so parallel lanes don't overload the machine.
#   scripts/lane-lock.sh <command...>        e.g. scripts/lane-lock.sh npx vitest run --maxWorkers=2 test/x.test.ts
#   LANE_SLOTS=2 scripts/lane-lock.sh ...
set -uo pipefail
n=${LANE_SLOTS:-5}; dir="$HOME/.cache/utopia-lane-slots"; mkdir -p "$dir"
while :; do
  for i in $(seq 1 "$n"); do
    lockf -s -t 0 "$dir/$i" "$@"; rc=$?
    [[ $rc -eq 75 ]] || exit $rc   # 75 = slot busy (EX_TEMPFAIL); anything else is the command's own exit code
  done
  sleep 2
done
