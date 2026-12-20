#!/usr/bin/env bash
# Merge a lane and say plainly what happened. Last line is always `MERGED <sha> <subject>` or `NOT MERGED: <reason>`, checked against master itself; exit 0 only on MERGED.
#   scripts/merge-lane.sh <ID> "<title>"     (R* lanes get "necessity: primitive" for freeze.mts)
set -uo pipefail
id=${1:?id}; title=${2:?title}
root=$(git rev-parse --path-format=absolute --git-common-dir | sed 's#/.git$##'); cd "$root" || exit 1
B="$HOME/.cache/utopia-batch"; mkdir -p "$B"; echo 0 > "$B/count"
if [[ -f $B/failed ]]; then cat "$B/failed" >> docs/roadmap/prep/verify-failures.log 2>/dev/null; rm "$B/failed"; echo "note: earlier batch verify failure saved to prep/verify-failures.log"; fi
[[ $id == R* ]] && title=$"$title"$'\n\nnecessity: primitive'
before=$(git rev-parse master)
log=$(mktemp); scripts/lane.sh merge "$id" "$title" >"$log" 2>&1; rc=$?
grep -vE '^\s+at |node:internal' "$log" | tail -25
after=$(git rev-parse master)
if [[ $after != "$before" ]]; then # ratchet (ADR 0090): lower the src ceiling after a successful merge; its errors must not read as a failed merge
  npx tsx scripts/core-allow.mts ratchet 2>/dev/null | grep -q "ceiling" && git commit -q -m "core-allow: ratchet src ceiling down (ADR 0090)" -- docs/decisions/core-allow.yaml 2>/dev/null
  node docs/roadmap/prep/status.mjs >/dev/null 2>&1
fi
reason=$(grep -E "refused|aborted|FAILED|not clean|conflicts|integrate" "$log" | head -1)
sha=$(git log master --grep="^$id: " --format=%H -n 1 --since="10 minutes ago")
line=$(npx tsx -e 'import{verdict}from"./scripts/plumb.mts";const[,,id,b,a,s,r]=process.argv;console.log(verdict(id,b,a,s,r))' "$id" "$before" "$sha" "$(git log -1 --format=%s "${sha:-master}")" "${reason:-lane.sh merge exit $rc}")
echo "$line"; rm -f "$log"; [[ $line == MERGED* ]]
