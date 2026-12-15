#!/usr/bin/env bash
# Lanes for a release plan: one worktree per lane, cut from local master, merged back as one squashed commit.
#   scripts/lane.sh new <ID>      worktree .claude/worktrees/<ID> on branch lane/<ID>, node_modules cloned (APFS)
#   scripts/lane.sh check <ID>    run inside the lane before reporting done: forbidden files, words JSON, markers, tsc, related tests
#   scripts/lane.sh merge <ID> "<title>"   in the main checkout: checks, squash onto master, regenerate generated files, remove worktree
#   scripts/lane.sh port <ID>     the lane's own e2e port (E2E_URL=http://localhost:<port>)
set -euo pipefail
cmd=${1:?new|check|merge|port}; id=${2:?lane id}
root=$(git rev-parse --path-format=absolute --git-common-dir | sed 's#/.git$##')
wt="$root/.claude/worktrees/$id"; br="lane/$id"
# Generated files: lanes never commit them; the merge regenerates them once.
GEN='^(src/shell/docs/content\.gen\.ts|packages/ai/skills\.gen\.ts|\.claude/skills/utopia-[a-z]+/SKILL\.md|docs/reference/.*|contracts/index\.json|package\.json|package-lock\.json)$'
CORE='^(src/renderer/|src/a2ui/|src/app/|src/brand\.ts|src/brandErrors\.ts|src/profile\.ts|app\.config\.ts|packages/native/registry\.ts)'
CONTRACT='^(spec/v3/|contracts/schemas\.ts)'
port() { echo $((8100 + $(echo "$id" | tr -cd '0-9' | sed 's/^0*//;s/^$/0/') + $([[ $id == R* ]] && echo 80 || echo 0))); }
changed() { git -C "$1" diff --name-only master...HEAD; git -C "$1" diff --name-only HEAD; }

forbidden() { # $1 = tree
  local bad; bad=$(changed "$1" | sort -u | grep -E "$CONTRACT" || true)
  [[ $id == R* ]] || bad+=$(changed "$1" | sort -u | grep -E "$CORE" || true)
  [[ -z $bad ]] || { echo "lane $id may not change:"; echo "$bad"; return 1; }
}
words_ok() { # every words file parses, no conflict markers anywhere changed
  local f; for f in $(changed "$1" | sort -u); do
    [[ -f "$1/$f" ]] || continue
    grep -qE '^(<<<<<<<|>>>>>>>)' "$1/$f" && { echo "conflict markers: $f"; return 1; }
    [[ $f == *.json ]] && { node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$1/$f" || { echo "bad JSON: $f"; return 1; }; }
  done; return 0
}

case $cmd in
  new)
    git -C "$root" worktree add -b "$br" "$wt" master
    git -C "$wt" merge-base --is-ancestor "$(git -C "$root" rev-parse master)" HEAD
    cp -c -R "$root/node_modules" "$wt/node_modules" 2>/dev/null || ln -s "$root/node_modules" "$wt/node_modules"
    echo "lane $id at $wt (port $(port))" ;;
  port) port ;;
  check)
    cd "$wt"; forbidden "$wt"; words_ok "$wt"
    gen=$(changed "$wt" | sort -u | grep -E "$GEN" || true)
    [[ -z $gen ]] || echo "note: generated/dependency files changed (dropped at merge, regenerated): $gen"
    npx tsc --noEmit
    files=$(changed "$wt" | sort -u | grep -E '\.(ts|tsx|mts|js|mjs|json)$' | grep -vE "$GEN" || true)
    [[ -z $files ]] || npx vitest related --run --passWithNoTests $files
    echo "check $id: ok" ;;
  merge)
    title=${3:?title}; cd "$root"
    [[ -z $(git status --porcelain --untracked-files=no) ]] || { echo "main checkout not clean"; exit 1; }
    git merge-base --is-ancestor "$(git merge-base master "$br")" master
    forbidden "$wt"; words_ok "$wt"
    git diff --stat master..."$br" | tail -1
    adr=$(git log --format=%B master.."$br" | grep -oE 'ADRs? [0-9]{4}' | sort -u | tr '\n' ' ' || true)
    git merge --squash "$br"
    git diff --cached --name-only | grep -E "$GEN" | xargs -r git restore --staged --worktree --source=HEAD --
    npx tsx scripts/docs-ref.mts >/dev/null && npx tsx scripts/skills.mts >/dev/null && npm run -s contracts:update >/dev/null || true
    git add -A src/shell/docs packages/ai/skills.gen.ts .claude/skills docs/reference contracts/index.json 2>/dev/null || true
    git commit -q -m "$id: $title${adr:+ ($adr)}" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
    git worktree remove --force "$wt"; git branch -D "$br" >/dev/null
    echo "merged $id → $(git rev-parse --short HEAD)" ;;
  *) echo "unknown: $cmd"; exit 2 ;;
esac
