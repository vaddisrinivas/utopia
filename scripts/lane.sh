#!/usr/bin/env bash
# Lanes for a release plan: one worktree per lane, cut from local master, merged back as one squashed commit.
#   scripts/lane.sh new <ID>      worktree .claude/worktrees/<ID> on branch lane/<ID>, node_modules cloned (APFS; LANE_SYMLINK=1 symlinks)
#   scripts/lane.sh check <ID>    run inside the lane before reporting done: forbidden files, words JSON, markers, tsc, related tests
#   scripts/lane.sh merge <ID> "<title>"   in the main checkout: checks, squash onto master, regenerate generated files, remove worktree
#   scripts/lane.sh port <ID>     the lane's own e2e port (E2E_URL=http://localhost:<port>)
set -euo pipefail
cmd=${1:?new|check|merge|port}; id=${2:?lane id}
root=$(git rev-parse --path-format=absolute --git-common-dir | sed 's#/.git$##')
wt="$root/.claude/worktrees/$id"; br="lane/$id"
# Generated files: lanes never commit them; the merge regenerates them once.
GEN='^(test/golden/catalog\.txt|packages/docs/content\.gen\.ts|packages/ai/skills\.gen\.ts|\.claude/skills/utopia-[a-z]+/SKILL\.md|docs/reference/.*|contracts/index\.json|packages/spec/v2/(capabilities|functions\.catalog)\.json|packages/spec/utopia-v1\.schema\.json|packages/spec/src/language\.gen\.ts|packages/capabilities/registry\.gen\.ts|src/renderer/capabilities\.gen\.ts|test/golden/catalog\.txt)$'
CORE='^(src/renderer/|src/a2ui/|src/app/|src/brand\.ts|src/brandErrors\.ts|src/profile\.ts|app\.config\.ts|packages/native/registry\.ts)'
CONTRACT='^(spec/v3/|contracts/schemas\.ts)'
port() { echo $((8100 + $(echo "$id" | tr -cd '0-9' | sed 's/^0*//;s/^$/0/') + $([[ $id == R* ]] && echo 80 || echo 0))); }
changed() { git -C "$1" diff --name-only master...HEAD; git -C "$1" diff --name-only HEAD; }

forbidden() { # $1 = tree
  local bad=""; [[ $id == CA* ]] || bad=$(changed "$1" | sort -u | grep -E "$CONTRACT" || true)  # CA is the train's one contract-amendment lane (owner-approved plan); core stays R-only
  [[ $id == R* || $id == S1 || $id == N2 || $id == P1 || $id == A1 ]] || bad+=$(changed "$1" | sort -u | grep -E "$CORE" || true)  # S1 moves shell UI into the renderer (ADR 0076, owner); N2 makes Notes a Notion page in the renderer (ADR 0073, owner 2026-12-15); P1 lazy-loads the editor, A1 core accessibility fixes (owner 2026-12-15)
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
    if [[ -n ${LANE_SYMLINK:-} ]]; then ln -s "$root/node_modules" "$wt/node_modules"; else cp -c -R "$root/node_modules" "$wt/node_modules"; fi  # real tree by default (APFS clone, near-free: native builds and Metro need it); LANE_SYMLINK=1 shares one
    echo "lane $id at $wt (port $(port))" ;;
  port) port ;;
  check)
    cd "$wt"; forbidden "$wt"; words_ok "$wt"
    gen=$(changed "$wt" | sort -u | grep -E "$GEN" || true)
    [[ -z $gen ]] || echo "note: generated/dependency files changed (dropped at merge, regenerated): $gen"
    L="$root/scripts/lane-lock.sh"  # one of 3 machine-wide slots
    export LANE_CHECK=1  # tests that only assert a generated file is current (capabilities.json, language.gen, golden catalog) skip: the merge regenerates them
    $L npx tsgo --noEmit  # TypeScript native preview: ~4s vs tsc ~53s; same result on this repo
    npm run -s brand:check  # the release gate's brand check, ~1s: app identity only from brand.json (every showcase generator once hard-coded the schema URL)
    # Tests: the lane's own test files + tests that import a changed module directly (not transitive: that pulled ~2,800 tests per lane and 30-min lock queues). The merge's pregate runs the wider set.
    src=$(changed "$wt" | sort -u | grep -E '\.(ts|tsx|mts|js|mjs)$' | grep -vE "$GEN|^test/" || true)
    tests=$(changed "$wt" | sort -u | grep -E '^test/.*\.test\.(ts|tsx|mts|js)$' || true)
    for f in $src; do b=$(basename "${f%.*}"); [[ $b == index ]] && b=$(basename "$(dirname "$f")"); tests+=$'\n'$(cd "$wt" && grep -rlE "[\"'/]$b(\.[a-z]+)?[\"']" test --include='*.test.*' 2>/dev/null | head -40 || true); done
    tests=$(echo "$tests" | grep -v '^$' | sort -u | while read -r t; do [[ -f "$wt/$t" ]] && echo "$t"; done || true)
    # Exact goldens and the app smoke only when apps or what renders them changed.
    changed "$wt" | grep -qE '^(apps/|packages/forge/|src/renderer/|src/a2ui/)' && tests+=$'\n'test/golden.test.ts$'\n'test/apps.test.tsx
    [[ -L "$wt/node_modules" ]] && tests=$(echo "$tests" | grep -vE "custom-build" || true)  # Metro does not resolve through a symlinked node_modules; the merge runs it
    tests=$(echo "$tests" | grep -vE "test/docs\.test\.ts" || true)  # the merge regenerates docs (docs-ref) and the batch verify runs this test
    [[ -z $tests ]] || $L npx vitest run --maxWorkers=4 --passWithNoTests $tests
    mkdir -p "$HOME/.cache/utopia-lane-pass"; git -C "$wt" rev-parse HEAD > "$HOME/.cache/utopia-lane-pass/$id"  # merge skips a re-check of the same commit
    echo "check $id: ok" ;;
  verify)  # after a batch of merges (every 10): the release gate's steps, with the tools overlay and the FULL test suite, not only tests touched since <rev> (3.7k vs the gate's 16.6k: no overlay, no test/tools-*)
    cd "$root"; L="$root/scripts/lane-lock.sh"; . scripts/gate-steps.sh
    # `verify <rev> --list` prints the steps and runs nothing. VERIFY_E2E=1 forces the web build + browser checks (they fail if the ports are busy), =0 skips them.
    BUSY=; for p in 8094 8095 8787; do ! lsof -ti tcp:$p -sTCP:LISTEN >/dev/null || BUSY+=" $p"; done
    e2e=run; [[ -n $BUSY && ${VERIFY_E2E:-} != 1 ]] && e2e="skipped (ports$BUSY busy)"; [[ ${VERIFY_E2E:-} == 0 ]] && e2e="skipped (VERIFY_E2E=0)"
    [[ ${3:-} == --list ]] && { printf 'verify: %s\n' typecheck knip size:code contracts:check lint "workflow lint" "brand check" "tools overlay (origin/tools tip)" "every test (full vitest)" "web build + browser checks: $e2e"; exit 0; }
    # every step runs, one summary (a failure no longer hides the next); a step whose prerequisite failed counts as failed, skipped
    fails=(); bad() { [[ " ${fails[*]:-} " == *" $1 "* ]]; }
    step() { local n=$1; shift; echo "verify: $n" >&2; $L "$@" || fails+=("${n// /_}"); }
    for c in "typecheck|npx tsgo --noEmit" "knip|npm run -s knip" "size:code|npm run -s size:code" "contracts:check|npm run -s contracts:check" "lint|npm run -s lint" "workflow lint|actionlint" "brand check|npm run -s brand:check"; do
      step "${c%%|*}" bash -c "${c#*|}"; done
    # the tools branch at its fetched tip laid over this checkout, as mirror.sh does: without it test/tools-*.test.ts and packages/tools do not run
    git fetch -q origin tools; TOOLS=$(git rev-parse FETCH_HEAD)
    step "tools overlay" bash -c ". scripts/gate-steps.sh; gate_tools_overlay $TOOLS"
    if bad tools_overlay; then echo "verify: every test skipped (needs tools overlay)" >&2; fails+=("every_test(skipped)"); else step "every test" npx vitest run --maxWorkers=4; fi
    if [[ $e2e == run ]]; then
      if bad tools_overlay; then fails+=("web_build(skipped)"); else step "web build" bash -c ". scripts/gate-steps.sh; gate_web_build"; fi
      if bad web_build || bad "web_build(skipped)"; then fails+=("browser_checks(skipped)"); else step "browser checks" npm run -s e2e; step "browser: every app" npx playwright test --project=apps; fi
    else echo "verify: web build + browser checks $e2e" >&2; fi
    [[ ${#fails[@]} -eq 0 ]] || { echo "verify: ${#fails[@]} failed: ${fails[*]}"; exit 1; }
    echo "verify since ${2:-}: ok" ;;
  merge)
    title=${3:?title}
    # One merge at a time on this machine (several sessions merge), and never without a passing check.
    [[ -n ${LANE_MERGE_LOCKED:-} ]] || LANE_MERGE_LOCKED=1 exec lockf -k "$HOME/.cache/utopia-merge.lock" "$0" "$@"
    # Owner rule (Dec 15): merges skip the per-lane check; `verify` runs once every 10 merges and stops the train on a failure.
    B="$HOME/.cache/utopia-batch"; mkdir -p "$B"; [[ -f $B/base ]] || git -C "$root" rev-parse master > "$B/base"
    [[ ! -f $B/failed ]] || { echo "merge $id refused: last batch verify failed (see $B/failed); fix master first"; exit 1; }
    # Risk-based (owner, Dec 15): a lane touching shared ground is checked before it merges; an isolated one waits for the batch verify.
    RISKY='^(src/(renderer|a2ui|app|shell)/|packages/(runtime|sync|spec|device|native)/|spec/|contracts/|app\.config\.ts|vitest|package\.json)'
    if [[ -n ${LANE_PER_MERGE_CHECK:-} ]] || git -C "$root" diff --name-only "master...$br" | grep -qE "$RISKY"; then
      [[ "$(cat "$HOME/.cache/utopia-lane-pass/$id" 2>/dev/null)" == "$(git -C "$root" rev-parse "$br")" ]] || "$0" check "$id" || { echo "merge $id refused: check failed (risky paths)"; exit 1; }
    fi
    cd "$root"
    [[ -z $(git status --porcelain --untracked-files=no) ]] || { echo "main checkout not clean"; exit 1; }
    git merge-base --is-ancestor "$(git merge-base master "$br")" master
    forbidden "$wt"; words_ok "$wt"
    # Work the lane never committed would be lost when its worktree goes: uncommitted or untracked files, or new files a .gitignore rule hides (L23 lost packages/tools/uses.ts that way).
    left=$(git -C "$wt" status --porcelain --untracked-files=all | grep -v ' node_modules' || true)
    hidden=$(git -C "$wt" status --porcelain --ignored=matching --untracked-files=all | grep '^!! ' | grep -E '^!! (packages|src|apps|test|scripts|spec|docs|modules)/' | grep -vE 'docs/roadmap/|node_modules|\.cache|/build/|tsbuildinfo' || true)
    [[ -z $left$hidden || -n ${ALLOW_LEFT:-} ]] || { echo "lane $id has work outside its commits (commit it, or ALLOW_LEFT=1):"; echo "$left"; echo "$hidden"; exit 1; }
    git diff --stat master..."$br" | tail -1
    adr=$(git log --format=%B master.."$br" | grep -oE 'ADRs? [0-9]{4}' | sort -u | tr '\n' ' ' || true)
    git merge --squash "$br"
    { git diff --cached --name-only | grep -E "$GEN" || true; } | xargs -r git restore --staged --worktree --source=HEAD --
    npx tsx scripts/levels.mts >/dev/null || true  # docs/reference/levels.md (ADR 0078), before docs-ref bundles docs
    npx tsx scripts/docs-ref.mts >/dev/null && npx tsx scripts/skills.mts >/dev/null && npm run -s contracts:update >/dev/null || true
    for g in first-class features; do [[ -f scripts/$g.mts ]] && { npx tsx scripts/$g.mts >/dev/null || true; }; done  # docs/reference/{first-class,features}.*
    npx tsx scripts/language.mts >/dev/null || true  # language.gen, registry/renderers gen, schema, spec v2 files
    UPDATE_CAPABILITIES=1 "$root/scripts/lane-lock.sh" npx vitest run test/capabilities.test.ts >/dev/null 2>&1 || true
    git diff --name-only HEAD | grep -qE '^(apps/|packages/(forge|runtime|spec)/|src/renderer/|src/a2ui/)' && { "$root/scripts/lane-lock.sh" npx vitest run test/golden.test.ts -t catalog -u >/dev/null 2>&1 || true; }
    git add -A src/shell/docs packages/docs packages/ai/skills.gen.ts .claude/skills docs/reference contracts/index.json packages/spec packages/capabilities/registry.gen.ts src/renderer/capabilities.gen.ts test/golden/catalog.txt 2>/dev/null || true
    git commit -q -m "$id: $title${adr:+ ($adr)}" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
    git worktree remove --force "$wt"; git branch -D "$br" >/dev/null  # safe: checked above that nothing uncommitted is left
    echo "merged $id → $(git rev-parse --short HEAD)"
    c=$(( $(cat "$B/count" 2>/dev/null || echo 0) + 1 )); echo $c > "$B/count"
    if (( c >= 10 )); then
      if "$0" verify "$(cat "$B/base")" > "$B/verify.log" 2>&1; then git rev-parse HEAD > "$B/base"; echo 0 > "$B/count"; echo "batch verify ok"
      else tail -20 "$B/verify.log" > "$B/failed"; echo "batch verify FAILED: train stopped (see $B/verify.log)"; fi
    fi ;;
  *) echo "unknown: $cmd"; exit 2 ;;
esac
