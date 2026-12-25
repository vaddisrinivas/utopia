#!/bin/sh
# 100,000 entries in a locked app, synced between two devices. Not in the gate: today it runs out of memory in a merge round (known limit).
# Run this to check a cure, or that the limit still loses nothing. Exit 0: cured (raise the size in test/lock-table.test.ts). Exit 2: still
# out of memory, both devices still open with every row. Exit 1: anything else, data lost included.
cd "$(dirname "$0")/.." || exit 1
dir=$(mktemp -d) || exit 1
run() { LOCK_N=100000 npx --no-install vitest run test/lock-table.test.ts -t 'a very large edit' --maxWorkers=1 >"$dir/$1.log" 2>&1; }
if LOCK_KEEP="$dir/journal" run edit; then echo "100,000 passes (logs: $dir)"; exit 0; fi
grep -q 'heap out of memory' "$dir/edit.log" || { echo "failed, not out of memory: $dir/edit.log"; exit 1; }
LOCK_OPEN="$dir/journal" run open || { echo "out of memory, and what is stored is not intact: $dir/open.log"; exit 1; }
rm "$dir/journal"
echo "still out of memory; nothing lost (logs: $dir)"
exit 2
