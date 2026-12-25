#!/usr/bin/env bash
# Merge-time integration (run by `lane.sh merge` in the squash worktree AFTER regeneration, BEFORE the commit): the checks that only
# failed in the final gate in 2.8 (stale generated files, size:code, goldens/skills/presets/lazy manifests, bundle size).
# Fails on the first error with the failing step and file. MERGE_BUNDLE=1 adds a web build + bundle:check (measured post-regeneration only).
set -uo pipefail
L=${TMPDIR:-/tmp}/merge-integrate.$$.log
step() { local n=$1; shift; "$@" >"$L" 2>&1 && { echo "integrate ok: $n"; return 0; }
  echo "integrate FAILED: $n  (\$ $*)"; grep -E "FAIL|Error|error|stale|differs|over" "$L" | head -8; tail -n 6 "$L"; rm -f "$L"; exit 1; }
[[ ! -f packages/tools/kit.ts ]] || step "typecheck with the tools" bash -c '. scripts/gate-steps.sh; gate_with_tools "${TOOLS_REF:-origin/tools}" npx tsgo --noEmit'
for c in "to-templates" "docs-ref" "features" "first-class" "spec-docs" "gen-words" "families"; do
  step "generated-current $c" npx tsx "scripts/$c.mts" --check; done
step "contracts:check" npm run -s contracts:check
if ! npm run -s size:code >"$L" 2>&1; then
  hint=$(npx tsx -e 'import{budgetHint}from"./scripts/plumb.mts";import{readFileSync}from"node:fs";console.log(budgetHint(readFileSync(process.argv[1],"utf8")))' "$L")
  echo "integrate FAILED: size:code"; grep -E "error" "$L" | head -5; [[ -z $hint ]] || echo "hint (never auto-raised, owner decides): $hint"; rm -f "$L"; exit 1; fi
echo "integrate ok: size:code"
# the focused tests that guard generated artifacts: skills heading, sys-lazy/apps.gen, presets, retired, features, levels, parity, discover/targets
if [[ -f "$HOME/.cache/utopia-owner/no-tests" ]]; then echo "integrate skipped: guard tests (owner switch no-tests)"; else
step "guard tests" npx vitest run --maxWorkers=4 --passWithNoTests test/skills.test.ts test/sys-lazy.test.ts test/presets.test.ts test/game-presets.test.ts \
  test/retired.test.ts test/features.test.ts test/familyFeatures.test.ts test/families.test.ts test/levels.test.ts test/parity.test.ts test/spec-coverage.test.ts \
  test/discover.test.ts test/targets.test.ts test/lazy-lib.test.ts
fi
if [[ -n ${MERGE_BUNDLE:-} ]]; then
  step "web build" npm run -s build:web
  step "bundle:check + startup" bash -c 'npm run -s bundle:check && npx vitest run test/startup-bundle.test.ts'
fi
rm -f "$L"; echo "integrate: all ok"
