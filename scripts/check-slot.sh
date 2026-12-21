#!/usr/bin/env bash
# Run a heavy command through the pueue group `checks` (parallel 2): checks queue instead of piling onto the machine.
#   scripts/check-slot.sh <command...>     waits for its turn and for load < 20, runs in $PWD, exits with the command's own code
#   CHECK_SLOTS=2 (parallel), CHECK_LOAD=20 (no second heavy check above this 1-min load), CHECK_GROUP=checks
# Queue: `pueue status -g checks`; cancel your own job: `pueue kill <id>` (id printed below). Output: `pueue log <id>`.
set -euo pipefail
export RUST_LOG=warn PATH="/opt/homebrew/bin:$PATH"
g=${CHECK_GROUP:-checks}; max=${CHECK_LOAD:-20}
pueue group add "$g" >/dev/null 2>&1 || true   # idempotent: "already exists" is the expected failure
pueue parallel -g "$g" "${CHECK_SLOTS:-2}" >/dev/null
load() { sysctl -n vm.loadavg | awk '{printf "%d", $2}'; }
running() { pueue status -g "$g" --json | python3 -c 'import json,sys; print(sum("Running" in t["status"] for t in json.load(sys.stdin)["tasks"].values()))'; }
while [[ $(load) -ge $max && $(running) -gt 0 ]]; do sleep 5; done   # loop lives here, never in a command string
id=$(pueue add -g "$g" -w "$PWD" -p -- "$(printf '%q ' "$@")")
echo "check-slot: job $id in group $g, ahead: $(running) running, load $(load)" >&2
exec "${PQ:-$HOME/Projects/env/bin/pq}" wait "$id" 100000
