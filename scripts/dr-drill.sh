#!/usr/bin/env bash
# Disaster-recovery drill, local only: `scripts/dr-drill.sh <data-dir>` (relay-data, runner-data). Backs the directory up to a tarball, restores it to a scratch
# directory and compares every file. Exit 0 = the backup restores byte for byte; the scratch copy is always removed. Never writes into <data-dir>.
set -euo pipefail
src=${1:?usage: scripts/dr-drill.sh <data-dir>}
[[ -d $src ]] || { echo "dr-drill: $src is not a directory" >&2; exit 2; }
work=$(mktemp -d "${TMPDIR:-/tmp}/utopia-dr.XXXXXX")
trap 'rm -rf "$work"' EXIT
tar -czf "$work/backup.tgz" -C "$src" .
mkdir "$work/restore"
tar -xzf "$work/backup.tgz" -C "$work/restore"
files=$(find "$src" -type f | wc -l | tr -d ' ')
if diff -r "$src" "$work/restore" >/dev/null; then
  echo "dr-drill ok: $files files, $(wc -c < "$work/backup.tgz" | tr -d ' ') bytes archived, restore identical"
else
  echo "dr-drill FAIL: restored copy differs from $src" >&2; exit 1
fi
