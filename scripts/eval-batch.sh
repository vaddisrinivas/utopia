#!/bin/bash
# EVAL5: first-pass eval through the Message Batches API. Usage: scripts/eval-batch.sh <out dir> [ids,comma] [modes: freehand,guided]
# Run it through `~/Projects/env/bin/pq run 'scripts/eval-batch.sh ...'`; writes ~/.cache/done/eval5 at the end (content: ok|fail). Keys only via agent-env.
set -u
OUT=$(cd "$(dirname "${1:?out dir}")" 2>/dev/null && pwd)/$(basename "$1"); IDS=${2:-}; MODES=${3:-freehand,guided}
MODEL=${EVAL_MODEL:-claude-sonnet-5-5}; JUDGE=${EVAL_JUDGE:-claude-haiku-5-5}
WRAP=/Users/srinivasvaddi/.codex/skills/agent-env/scripts/run-with-agent-env.sh
mkdir -p "$OUT" ~/.cache/done; rm -f ~/.cache/done/eval5; T0=$(date +%s)
cfg() { jq -nc --arg p "$1" --arg o "$OUT" --arg m "$MODEL" --arg j "$JUDGE" --arg ids "$IDS" --arg modes "$MODES" '{phase:$p,out:$o,model:$m,judge:$j,modes:($modes|split(",")),ids:(if $ids=="" then null else ($ids|split(",")) end)}'; }
fail() { echo "$*" >&2; echo fail > ~/.cache/done/eval5; exit 1; }
# the API call reads the key from env inside this shell; nothing is echoed
api() { "$WRAP" bash -c 'curl -sS -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01" -H "content-type: application/json" "$@"' _ "$@" 2>/dev/null; }
if [ ! -s "$OUT/batch.id" ]; then
  EVAL_BATCH=$(cfg build) npx vitest run test/eval-batch.test.tsx -t build --reporter=dot >"$OUT/build.log" 2>&1 || fail "build failed, see $OUT/build.log"
  jq -c '{requests: [.[] | {custom_id, params}]}' "$OUT/requests.json" >"$OUT/body.json"
  api -X POST https://api.anthropic.com/v1/messages/batches -d @"$OUT/body.json" >"$OUT/submit.json"
  jq -r '.id // empty' "$OUT/submit.json" >"$OUT/batch.id"; [ -s "$OUT/batch.id" ] || fail "submit failed: $(jq -c '.error' "$OUT/submit.json")"
  echo "$T0" >"$OUT/t0"
fi
ID=$(cat "$OUT/batch.id"); T0=$(cat "$OUT/t0" 2>/dev/null || echo "$T0")
while :; do
  api "https://api.anthropic.com/v1/messages/batches/$ID" >"$OUT/status.json"
  S=$(jq -r '.processing_status // "error"' "$OUT/status.json"); echo "$(date +%T) $S $(jq -c '.request_counts' "$OUT/status.json")"
  [ "$S" = ended ] && break; [ "$S" = error ] && fail "poll error: $(head -c 200 "$OUT/status.json")"; sleep 30
done
echo $(( $(date +%s) - T0 )) >"$OUT/wall_s"
api "https://api.anthropic.com/v1/messages/batches/$ID/results" >"$OUT/results.jsonl"
EVAL_BATCH=$(cfg score) "$WRAP" npx vitest run test/eval-batch.test.tsx -t score --reporter=dot >"$OUT/score.log" 2>&1 || fail "score failed, see $OUT/score.log"
echo ok > ~/.cache/done/eval5
