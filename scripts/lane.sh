#!/usr/bin/env bash
# Lanes for a release plan: one worktree per lane, cut from local master, merged back as one squashed commit.
#   scripts/lane.sh new <ID>      worktree .claude/worktrees/<ID> on branch lane/<ID>, node_modules cloned (APFS; LANE_SYMLINK=1 symlinks)
#   scripts/lane.sh check <ID>    run inside the lane before reporting done: first merges current master into the lane (conflict: merge aborted, exit 1, files listed),
#                                 then forbidden files, words JSON, markers, report sections + docs change, tsc, brand, related tests.
#                                 Quiet: each step prints one line (ok/FAIL <step>); failures add the log tail. Full output: ~/.cache/utopia-lane-logs/<ID>/<step>.log
#   scripts/lane.sh report <ID>   prefill docs/roadmap/reports/<ID>.md (main checkout): Files (diff --stat + commits) and Checks (last check result) are rewritten,
#                                 Contract, Tests, Extra, Docs, Not verified, Handoff are added only when missing; worker-written text is never overwritten
#   scripts/lane.sh merge <ID> "<title>"   in the main checkout: checks, squash onto master, regenerate generated files, remove worktree
#   scripts/lane.sh port <ID>     the lane's own e2e port (E2E_URL=http://localhost:<port>)
set -euo pipefail
cmd=${1:?new|check|merge|port}; id=${2:?lane id}
root=$(git rev-parse --path-format=absolute --git-common-dir | sed 's#/.git$##')
wt="$root/.claude/worktrees/$id"; br="lane/$id"
# Generated files: lanes never commit them; the merge regenerates them once.
GEN='^(test/golden/catalog\.txt|packages/docs/content\.gen\.ts|packages/ai/skills\.gen\.ts|\.claude/skills/utopia-[a-z]+/SKILL\.md|docs/reference/.*|contracts/index\.json|packages/spec/v2/(capabilities|functions\.catalog)\.json|packages/spec/utopia-v1\.schema\.json|packages/spec/src/language\.gen\.ts|packages/capabilities/registry\.gen\.ts|src/renderer/capabilities\.gen\.ts|test/golden/catalog\.txt)$'
CORE='^(packages/core/|packages/a2ui/|src/renderer/|src/a2ui/|src/app/|packages/util/brand\.ts|packages/util/brandErrors\.ts|app\.config\.ts|packages/native/registry\.ts)'
CONTRACT='^(spec/v3/|contracts/schemas\.ts)'
port() { echo $((8100 + $(echo "$id" | tr -cd '0-9' | sed 's/^0*//;s/^$/0/') + $([[ $id == R* ]] && echo 80 || echo 0))); }
changed() { git -C "$1" diff --name-only master...HEAD; git -C "$1" diff --name-only HEAD; }

forbidden() { # $1 = tree
  local bad=""; [[ $id == CA* ]] || bad=$(changed "$1" | sort -u | grep -E "$CONTRACT" || true)  # CA is the train's one contract-amendment lane (owner-approved plan); core stays R-only
  # core only through an open owner entry in docs/decisions/core-allow.yaml (ADR 0090), read from master; net lines vs the merge-base must stay within its maxNet
  if changed "$1" | grep -qE "$CORE|^bootstrap/"; then bad+=$(cd "$1" && npx tsx scripts/core-allow.mts lane "$id" "$1" 2>&1 || true); fi
  [[ -z $bad ]] || { echo "lane $id may not change:"; echo "$bad"; return 1; }
}
words_ok() { # every words file parses, no conflict markers anywhere changed
  local f; for f in $(changed "$1" | sort -u); do
    [[ -f "$1/$f" ]] || continue
    grep -qE '^(<<<<<<<|>>>>>>>)' "$1/$f" && { echo "conflict markers: $f"; return 1; }
    [[ $f == *.json ]] && { node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$1/$f" || { echo "bad JSON: $f"; return 1; }; }
  done; return 0
}

report_ok() { # the lane's report (read from the MAIN checkout) has every section, and code changes carry a docs change
  local rep="$root/docs/roadmap/reports/$id.md" s miss=""
  [[ -f $rep ]] || { echo "missing report $rep"; return 1; }
  for s in Contract Tests Extra Docs Checks; do grep -qiE "^#{1,6} *$s" "$rep" || miss+="$s "; done
  [[ -z $miss ]] || { echo "report $rep lacks sections: $miss"; return 1; }
  local ch; ch=$(changed "$1" | sort -u | grep -vE "$GEN" || true)  # a variable, not a pipe into grep -q: under pipefail the early exit SIGPIPEs git; generated files don't count as code
  if grep -qE '^(src|packages|scripts)/' <<<"$ch" && ! grep -qE '^(docs/.*\.md|README[^/]*|.*/README\.md)$' <<<"$ch"; then echo "lane $id changed src/packages/scripts but no docs/README .md"; return 1; fi
}

LOGS="$HOME/.cache/utopia-lane-logs/$id"
q() { # q <step> <cmd...>: quiet step, full output to $LOGS/<step>.log, one line on stdout
  local n=$1 log; shift; mkdir -p "$LOGS"; log="$LOGS/$n.log"
  if "$@" >"$log" 2>&1; then echo "ok $n"; else tail -n 15 "$log"; echo "FAIL $n (log $log)"; return 1; fi
}
merge_master() { # bring master into the lane so the lane needs no second round; abort on conflict
  git -C "$1" merge-base --is-ancestor master HEAD 2>/dev/null && return 0
  git -C "$1" merge -q --no-edit master >/dev/null 2>&1 && { echo "ok merged master"; return 0; }
  local files; files=$(git -C "$1" diff --name-only --diff-filter=U)
  git -C "$1" merge --abort 2>/dev/null || true
  echo "FAIL merge master: conflicts (merge aborted), resolve in the lane:"; echo "$files"; return 1
}
section() { # section <Name> <body>: ensure "## Name" exists in $rep; replace=1 rewrites its body
  local name=$1 body=$2
  if ! grep -qiE "^#{1,6} *$name" "$rep"; then printf '\n## %s\n%s\n' "$name" "$body" >> "$rep"
  elif [[ -n ${replace:-} ]]; then
    B="$body" awk -v n="$name" '/^#+ /{skip=0} tolower($0) ~ "^#+ *" tolower(n) {print "## " n; print ENVIRON["B"]; skip=1; next} !skip{print}' "$rep" > "$rep.tmp" && mv "$rep.tmp" "$rep"
  fi
}

case $cmd in
  report)
    rep="$root/docs/roadmap/reports/$id.md"; mkdir -p "$(dirname "$rep")"; [[ -f $rep ]] || echo "# $id report" > "$rep"
    base=$(git -C "$wt" merge-base master HEAD)
    last=$(cat "$LOGS/result" 2>/dev/null || echo "check not run")
    replace=1 section Files "$(git -C "$wt" diff --stat "$base"..HEAD | tail -n 40; git -C "$wt" log --format='- %h %s' "$base"..HEAD)"
    replace=1 section Checks "- $last"
    for s in Contract Tests Extra Docs "Not verified" Handoff; do section "$s" "- "; done
    echo "report $id: $rep" ;;
  new)
    git -C "$root" worktree add -b "$br" "$wt" master
    git -C "$wt" merge-base --is-ancestor "$(git -C "$root" rev-parse master)" HEAD
    if [[ -n ${LANE_SYMLINK:-} ]]; then ln -s "$root/node_modules" "$wt/node_modules"; else cp -c -R "$root/node_modules" "$wt/node_modules"; fi  # real tree by default (APFS clone, near-free: native builds and Metro need it); LANE_SYMLINK=1 shares one
    echo "lane $id at $wt (port $(port))" ;;
  port) port ;;
  check)
    [[ -n ${CHECK_SLOT:-} ]] || exec "$root/scripts/check-slot.sh" env CHECK_SLOT=1 "$root/scripts/lane.sh" check "$id"  # queue in the pueue group `checks` (scripts/check-slot.sh)
    cd "$wt"; mkdir -p "$LOGS"; echo "FAIL $(git rev-parse --short HEAD) $(date +%H:%M)" > "$LOGS/result"
    merge_master "$wt"; forbidden "$wt"; words_ok "$wt"; report_ok "$wt"
    gen=$(changed "$wt" | sort -u | grep -E "$GEN" || true)
    [[ -z $gen ]] || echo "note: generated/dependency files changed (dropped at merge, regenerated): $gen"
    L="$root/scripts/lane-lock.sh"  # one of 3 machine-wide slots
    export LANE_CHECK=1  # tests that only assert a generated file is current (capabilities.json, language.gen, golden catalog) skip: the merge regenerates them
    # TypeScript native preview: ~4s vs tsc ~53s; same result on this repo. With the tools laid over, so an export they need cannot vanish unseen until the gate.
    if [[ -f packages/tools/kit.ts ]]; then q typecheck $L bash -c '. "$1/scripts/gate-steps.sh"; gate_with_tools "${TOOLS_REF:-origin/tools}" npx tsgo --noEmit' _ "$root"
    else q typecheck $L npx tsgo --noEmit; fi
    q size-code npm run -s size:code  # early: a failing test below must not hide it until the gate
    q brand npm run -s brand:check  # the release gate's brand check, ~1s: app identity only from brand.json (every showcase generator once hard-coded the schema URL)
    # Tests: the lane's own test files + tests that import a changed module directly (not transitive: that pulled ~2,800 tests per lane and 30-min lock queues). The merge's pregate runs the wider set.
    src=$(changed "$wt" | sort -u | grep -E '\.(ts|tsx|mts|js|mjs)$' | grep -vE "$GEN|^test/" || true)
    tests=$(changed "$wt" | sort -u | grep -E '^test/.*\.test\.(ts|tsx|mts|js)$' || true)
    for f in $src; do b=$(basename "${f%.*}"); [[ $b == index ]] && b=$(basename "$(dirname "$f")"); tests+=$'\n'$(cd "$wt" && grep -rlE "[\"'/]$b(\.[a-z]+)?[\"']" test --include='*.test.*' 2>/dev/null | head -40 || true); done
    tests=$(echo "$tests" | grep -v '^$' | sort -u | while read -r t; do [[ -f "$wt/$t" ]] && echo "$t"; done || true)
    # Exact goldens and the app smoke only when apps or what renders them changed.
    changed "$wt" | grep -qE '^(apps/|packages/forge/|packages/core/|packages/a2ui/|src/renderer/|src/a2ui/)' && tests+=$'\n'test/golden.$'\n'test/apps.
    [[ -L "$wt/node_modules" ]] && tests=$(echo "$tests" | grep -vE "custom-build" || true)  # Metro does not resolve through a symlinked node_modules; the merge runs it
    tests=$(echo "$tests" | grep -vE "test/docs\.test\.ts" || true)  # the merge regenerates docs (docs-ref) and the batch verify runs this test
    tests+=$'\n'$(grep -vE '^(#|$)' "$wt/scripts/always-tests.txt")  # fixed whole-repo invariants (strings, platform, budgets), whatever changed
    tests=$(echo "$tests" | grep -v '^$' | sort -u)
    [[ -z $tests ]] || q tests $L npx vitest run --maxWorkers=4 --passWithNoTests $tests
    # Generators in --check mode (what the gate's vitest asserts); all run, failures list the command to fix. Read-only except docs-ref/features/first-class, whose outputs are generated files dropped at merge.
    gf=()
    for c in "npx tsx scripts/to-templates.mts --check" "npx tsx scripts/docs-ref.mts --check" "npx tsx scripts/features.mts --check" "npx tsx scripts/first-class.mts --check" "npx tsx scripts/spec-docs.mts --check" "npx tsx scripts/gen-words.mts --check" "npm run -s contracts:check" "npx tsx scripts/families.mts --check"; do
      q "gen-$(echo "${c#npx tsx scripts/}" | tr -c 'a-z0-9\n' '-')" bash -c "$c" || { echo "  fix: $c  (drop --check to regenerate)"; gf+=("$c"); }
    done
    [[ ${#gf[@]} -eq 0 ]] || { echo "check $id: ${#gf[@]} generator check(s) failed"; exit 1; }
    mkdir -p "$HOME/.cache/utopia-lane-pass"; git -C "$wt" rev-parse HEAD > "$HOME/.cache/utopia-lane-pass/$id"  # merge skips a re-check of the same commit
    echo "ok $(git rev-parse --short HEAD) $(date +%H:%M)" > "$LOGS/result"; echo "check $id: ok" ;;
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
      if bad web_build || bad "web_build(skipped)"; then fails+=("browser_checks(skipped)"); else step "browser checks" npm run -s e2e; step "browser checks: more suites" npm run -s e2e:more; step "browser: every app" npx playwright test --project=apps; fi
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
    if [[ ! -f "$HOME/.cache/utopia-owner/no-tests" ]] && { [[ -n ${LANE_PER_MERGE_CHECK:-} ]] || git -C "$root" diff --name-only "master...$br" | grep -qE "$RISKY"; }; then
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
    # Squash and regenerate in a temporary worktree cut from master: a conflict or a regen error never touches the main checkout.
    M="$root/.claude/worktrees/_merge-$id"; MB="merge/$id"; ML="$LOGS/merge-regen.log"; mkdir -p "$LOGS"; : > "$ML"
    drop() { git -C "$root" worktree remove --force "$M" >/dev/null 2>&1 || true; git -C "$root" branch -D "$MB" >/dev/null 2>&1 || true; }
    trap drop EXIT; drop; git worktree add -q -b "$MB" "$M" master; cp -c -R "$root/node_modules" "$M/node_modules"
    git -C "$M" merge --squash "$br" >"$ML" 2>&1 || { echo "merge $id: squash conflicts (main checkout untouched):"; git -C "$M" diff --name-only --diff-filter=U; drop; exit 1; }
    regen() { (cd "$M" && "$@") >>"$ML" 2>&1 || { tail -n 20 "$ML"; echo "merge $id aborted: '$*' failed (log $ML); main checkout untouched"; drop; exit 1; }; }
    { git -C "$M" diff --cached --name-only | grep -E "$GEN" || true; } | xargs -r git -C "$M" restore --staged --worktree --source=HEAD --
    regen npx tsx scripts/language.mts  # first: a lane cannot commit language.gen, and docs-ref reads its component lists
    regen npx tsx scripts/levels.mts  # docs/reference/levels.md (ADR 0078), before docs-ref bundles docs
    regen npx tsx scripts/docs-ref.mts; regen npx tsx scripts/skills.mts; regen npm run -s contracts:update
    regen npx tsx scripts/custom.mts --write-schema
    (cd "$M" && npx vitest run test/golden. -u) >>"$ML" 2>&1 || true  # first pass fails by design when goldens change: the "via spec 2" tests read the old file mid-run
    (cd "$M" && npx vitest run test/golden. -u) >>"$ML" 2>&1 || true  # first pass fails by design when goldens change: the "via spec 2" tests read the old file mid-run
    regen npx vitest run test/golden. -u  # per-app goldens (test/golden/apps) too: lanes can't commit them
    for g in first-class features; do [[ -f $M/scripts/$g.mts ]] && regen npx tsx scripts/$g.mts; done  # docs/reference/{first-class,features}.*
    regen npx tsx scripts/language.mts  # language.gen, registry/renderers gen, schema, spec v2 files
    UPDATE_CAPABILITIES=1 regen "$root/scripts/lane-lock.sh" npx vitest run test/capabilities.test.ts
    for g in first-class features; do [[ -f $M/scripts/$g.mts ]] && regen npx tsx scripts/$g.mts; done  # again: they read language.gen and the capabilities regenerated just above (order made the integrate check fail)
    git -C "$M" diff --name-only HEAD | grep -qE '^(apps/|packages/(forge|runtime|spec|core|a2ui)/|src/renderer/|src/a2ui/)' && regen "$root/scripts/lane-lock.sh" npx vitest run test/golden. -t catalog -u
    (cd "$M" && . "$root/scripts/gate-steps.sh" && git_add_present . src/shell/docs packages/docs packages/ai/skills.gen.ts .claude/skills docs/reference docs/contracts packages/runtime/contracts.gen.ts profiles/profile.schema.json test/golden contracts/index.json packages/spec packages/capabilities/registry.gen.ts src/renderer/capabilities.gen.ts test/golden/catalog.txt) >>"$ML" 2>&1 || { tail -n 5 "$ML"; echo "merge $id aborted: staging the generated files failed (log $ML); main checkout untouched"; drop; exit 1; }
    # integration BEFORE the commit, on the regenerated tree: stale generated files, size:code, guard tests (and MERGE_BUNDLE=1: bundle budget); first error aborts, main checkout untouched
    (cd "$M" && bash scripts/merge-integrate.sh) >>"$ML" 2>&1 || { grep -E "^integrate" "$ML" | tail -n 12; echo "merge $id aborted: integrate failed (log $ML); main checkout untouched"; drop; exit 1; }
    UTOPIA_LANE_MERGE=1 git -C "$M" commit -q -m "$id: $title${adr:+ ($adr)}" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
    git merge --ff-only -q "$MB" || { echo "merge $id: master moved, fast-forward refused; rerun"; drop; exit 1; }
    drop
    git worktree remove --force "$wt"; git branch -D "$br" >/dev/null  # safe: checked above that nothing uncommitted is left
    echo "merged $id → $(git rev-parse --short HEAD)"
    c=$(( $(cat "$B/count" 2>/dev/null || echo 0) + 1 )); echo $c > "$B/count"
    if [[ ! -f "$HOME/.cache/utopia-owner/no-tests" ]] && (( c >= 10 )); then
      if "$0" verify "$(cat "$B/base")" > "$B/verify.log" 2>&1; then git rev-parse HEAD > "$B/base"; echo 0 > "$B/count"; echo "batch verify ok"
      else tail -20 "$B/verify.log" > "$B/failed"; echo "batch verify FAILED: train stopped (see $B/verify.log)"; fi
    fi ;;
  *) echo "unknown: $cmd"; exit 2 ;;
esac
