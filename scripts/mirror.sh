#!/usr/bin/env bash
# Publishes the local code branch to the public `main` as ONE snapshot commit (docs/maintainer/release.md "Publishing a snapshot"):
# its tree is the branch's tree, its parent is origin/main, its message lists the local commits since the last snapshot. Private history stays local.
#   scripts/mirror.sh [branch]          dry run: scans and prints the message
#   scripts/mirror.sh [branch] --push   checks, makes the commit, pushes it to main
# It is the only gate: the checks CI used to run (static, every test, the web build, the browser checks in Chromium) run here, and release.yml accepts
# only a snapshot this pushed. The tools commit the tests ran against goes in the message (Tools-Of), and a release builds with it.
# main must hold only our snapshots: a commit made directly on main since the last snapshot (a release bump, say) would be wiped by the next one,
# so this refuses (bring the commit into the branch, or MIRROR_ALLOW_FOREIGN=1 to overwrite it on purpose).
# RELEASE_OWNER_SKIP="<reason>" leaves out the unit tests and the browser checks, and says so in the output and in the snapshot message (scripts/mirror-flags.sh).
# Nothing is released: the web app, APK and DMG change only through a vX.Y.Z tag (release.yml). Refuses a dirty tree, a scan hit, or nothing new.
set -euo pipefail; cd "$(dirname "$0")/.."
die() { echo "mirror: $*" >&2; exit 1; }
BR=; PUSH=; ONLY=; while [ $# -gt 0 ]; do case "$1" in --push) PUSH=1;; --only) [ -n "${2:-}" ] || die "--only needs a step name substring"; ONLY=$2; shift;; *) [ -n "$BR" ] || BR=$1;; esac; shift; done; BR=${BR:-master}
[ -z "$ONLY" ] || [ -z "$PUSH" ] || die "--only never pushes: a partial run is not the gate"
. scripts/mirror-flags.sh; waive_parse || die "bad MIRROR_WAIVE (form: <step substring>=<reason>; ...)"
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "uncommitted changes: commit them first"
git rev-parse -q --verify "$BR^{commit}" >/dev/null || die "no branch named $BR"
git fetch -q origin main
# the latest SNAPSHOT on main (a commit with a Mirror-Of trailer), wherever it sits: not only main's tip
SNAP=$(git log -1 -E --grep='^Mirror-Of: [0-9a-f]{40}$' --format=%H origin/main)
if [ -n "$SNAP" ]; then FOREIGN=$(git log --format='%h %s' "$SNAP..origin/main"); else FOREIGN=$(git log --format='%h %s' origin/main); fi
[ -z "$FOREIGN" ] || [ -n "${MIRROR_ALLOW_FOREIGN:-}" ] || { echo "$FOREIGN" >&2; die "main has the commits above that are not snapshots of ours (made on main directly): the next snapshot would erase them. Bring them into $BR first, or run with MIRROR_ALLOW_FOREIGN=1 to overwrite them"; }
[ "$(git rev-parse "$BR^{tree}")" != "$(git rev-parse "origin/main^{tree}")" ] || { echo "mirror: main already has $BR's tree"; exit 0; }

# the scans, on exactly what would be published
W=$(mktemp -d); trap 'kill $(jobs -p) 2>/dev/null || true; rm -rf "$W"' EXIT; T=$W/tree; mkdir "$T"
git archive "$BR" | tar -x -C "$T"
gitleaks dir "$T" --no-banner --redact -c .gitleaks.toml >/dev/null 2>&1 || die "gitleaks found something: run gitleaks dir on the tree to see it"
EMAILS=$(grep -rIEoh --exclude-dir=node_modules '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$T" | grep -viE '@(example\.(com|org|net)|anthropic\.com|users\.noreply\.github\.com|[a-z0-9.-]*\.(test|invalid|local|example|ics))$' | grep -vE '^(noreply|no-reply|git|security)@' | grep -vixF -f <(grep -v '^#' .mirror-allow) | sort -u || true)
[ -z "$EMAILS" ] || { echo "$EMAILS" >&2; die "email addresses above would be published: remove them or add a fake domain"; }
npm run -s games >/dev/null || die "games build failed (npm run games)" # the engines' pages are build output; the e2e checks below load them
npx -s tsx scripts/brand-check.mts >/dev/null || die "brand check failed (npm run brand:check)"
# CI's static job, before the push rather than ~10 minutes after it. It runs on the working tree, so the branch must be the checked-out one: never skipped.
[ "$(git rev-parse HEAD)" = "$(git rev-parse "$BR")" ] || die "check out $BR first: the static checks run on the working tree and must test what is published"
# the tools an earlier run laid over this checkout are not part of what is published: lint would read them (no tools branch, nothing to remove)
. scripts/gate-steps.sh
! git fetch -q origin tools 2>/dev/null || gate_tools_clean FETCH_HEAD
# the message: every local commit since the one the last snapshot was made from (its Mirror-Of trailer)
LAST=; [ -z "$SNAP" ] || LAST=$(git log -1 --format=%B "$SNAP" | sed -n 's/^Mirror-Of: //p')
RANGE=$BR; [ -n "$LAST" ] && git cat-file -e "$LAST" 2>/dev/null && RANGE="$LAST..$BR"
plain_check "$RANGE" || die "fix MIRROR_PLAIN_SUBJECTS" # before the long steps
# Every step runs even if an earlier one failed; failures are collected and summarised at the end (exit 1), each step's full log is kept in $LOGD.
# A step that needs another (install -> everything npm; tools -> tests, web build; web build -> browser checks) is skipped, not run, when its prerequisite failed.
LOGD=$HOME/.cache/utopia-mirror/$(date +%Y%m%d-%H%M%S); mkdir -p "$LOGD"; echo "mirror: logs in $LOGD" >&2
FAILS=; NF=0; FL=$'\n'   # FAILS: "a, b" for the summary; FL: newline list of names, for the prerequisite test
fail() { NF=$((NF+1)); FAILS+="${FAILS:+, }$1"; FL+="$2"$'\n'; }
run() { local n=$1 k=${1//[^A-Za-z0-9._-]/_} w; shift
  [ -z "$ONLY" ] || [[ "$n" == *"$ONLY"* ]] || return 0
  if owner_skip "$n"; then SKIPPED+="$n"$'\n'; echo "SKIP: $n (owner's decision: $RELEASE_OWNER_SKIP)" >&2; return 0; fi
  if reused "$n" "$k"; then echo "mirror: $n reused (same tree, $MIRROR_RESUME)" >&2; cp "$MIRROR_RESUME/$k.ok" "$LOGD/$k.ok"; return 0; fi
  echo "mirror: $n" >&2
  if "$@" >"$LOGD/$k.log" 2>&1; then fp >"$LOGD/$k.ok"; return 0; fi
  tail -25 "$LOGD/$k.log" >&2
  if waive_for "$n" "$LOGD/$k.log"; then w=$WAIVE_WHY; WAIVED+="$n: $w"$'\n'; echo "mirror: $n FAILED but WAIVED: $w (log: $LOGD/$k.log)" >&2; return 0; fi
  fail "$n" "$n"; echo "mirror: $n FAILED (log: $LOGD/$k.log)" >&2; }
# needs <prerequisite step> <step> <command...>: skipped when the prerequisite failed or was skipped
needs() { local d=$1 n=$2; shift 2; if [[ "$FL" == *$'\n'"$d"$'\n'* ]]; then echo "mirror: $n skipped (needs $d)" >&2; fail "$n (skipped: needs $d)" "$n"; else run "$n" "$@"; fi; }
run "install from the lock file" npm ci --no-audit --no-fund # tests what is locked, not what this machine drifted to
for c in typecheck size:code contracts:check lint knip; do needs "install from the lock file" "$c" npm run -s $c; done
run "workflow lint" actionlint
run "dependency audit" sh -c 'npm audit --audit-level=high && npm audit signatures'
# the tools (their own branch), laid over this checkout at one commit: the tests run against it, and the snapshot names it for the release
git fetch -q origin tools; TOOLS=$(git rev-parse FETCH_HEAD)
. scripts/gate-steps.sh  # the steps `scripts/lane.sh verify` shares
needs "install from the lock file" "tools $TOOLS" gate_tools_overlay "$TOOLS"
needs "tools $TOOLS" "every test" npx vitest run
needs "tools $TOOLS" "web build" gate_web_build
# the browser checks against that build (playwright.config.ts starts the web build, the debug build and a relay; WebKit is not run on macOS: a keychain prompt; CI runs it on Linux)
BUSY=; for p in 8094 8095 8787; do ! lsof -ti tcp:$p -sTCP:LISTEN >/dev/null || BUSY+=" $p"; done
if [ -n "$BUSY" ] && [ -z "${RELEASE_OWNER_SKIP:-}" ]; then echo "mirror: port(s)$BUSY in use: the browser checks need them" >&2; fail "browser checks (ports$BUSY in use)" "browser checks"; fail "browser: every app (ports$BUSY in use)" "browser: every app"; fail "browser checks: more suites (ports$BUSY in use)" "browser checks: more suites"
else needs "web build" "browser checks" npm run -s e2e; needs "web build" "browser checks: more suites" npm run -s e2e:more; needs "web build" "browser: every app" npx playwright test --project=apps; fi

# the PR rule (ci.yml "pr"), for commits that skip a PR: a commit whose subject starts with "fix" changes a test, or says no-test-needed and why
fix_needs_test() { local c bad=; local n=0
  for c in $(git log --no-merges --format=%H "$RANGE"); do
    case "$(git log -1 --format=%s "$c")" in [Ff]ix*) ;; *) continue ;; esac
    git log -1 --format=%B "$c" | grep -q "no-test-needed" && continue
    git diff-tree --no-commit-id --name-only -r "$c" | grep -qE '^test/|\.test\.' || { echo "mirror: $(git log -1 --format='%h %s' "$c"): a fix comes with a test that failed before it (or say no-test-needed and why in its message)" >&2; n=$((n+1)); bad+=" $(git log -1 --format=%h "$c")"; }
  done
  [ "$n" -eq 0 ] || { echo "mirror: $n fix commit(s) without a test:$bad" >&2; return 1; }; }
MIRROR_RESUME= run "fix commits carry a test" fix_needs_test  # never reused: it reads commits, and the reuse fingerprint is the tree only
[[ "$RANGE" == *..* ]] && { needs "install from the lock file" "core guard (ADR 0059)" node scripts/core-guard.mts "$RANGE"; }
needs "install from the lock file" "freeze after v2.7.0 (ADR 0075)" node scripts/freeze.mts  # no-op until the tag exists # core is frozen: a commit that changes it links an Accepted ADR
[ -n "$ONLY" ] || waive_unused || die "fix MIRROR_WAIVE"
[ -z "$WAIVED" ] || { echo "mirror: WAIVED (failed, accepted on purpose):" >&2; printf "  %s" "$WAIVED" >&2; }
summary() { [ "$NF" -eq 0 ] && { echo "mirror: all steps ${SKIPPED:+that ran }passed${WAIVED:+ (with waivers)}${SKIPPED:+; the SKIP lines above were NOT run} (logs: $LOGD)" >&2; [ -z "$ONLY" ] || echo "mirror: dry run, partial (--only '$ONLY')" >&2; return 0; }
  echo "mirror: $NF failed: $FAILS" >&2; echo "mirror: full logs in $LOGD/<step>.log" >&2; return 1; }
summary || exit 1   # nothing below (the message, the commit, the push) runs unless every step passed
[ -z "$ONLY" ] || exit 0   # partial run: no message, no commit, no push
MSG=$W/msg; { echo "Snapshot $(git rev-parse --short "$BR"): $(git log --no-merges --format=%s "$RANGE" | wc -l | tr -d ' ') changes"; echo
  subjects "$RANGE"; echo; echo "Mirror-Of: $(git rev-parse "$BR")"; echo "Tools-Of: $TOOLS"; [ -z "$WAIVED" ] || printf "%s" "$WAIVED" | sed "s/^/Waived: /"; [ -z "$SKIPPED" ] || { printf "%s" "$SKIPPED" | sed "s/^/Not run: /"; echo "Owner-Skip: $RELEASE_OWNER_SKIP"; }; } > "$MSG"
cat "$MSG"
[ -n "$PUSH" ] || { echo; echo "mirror: dry run, nothing pushed (add --push)"; exit 0; }
[ "$NF" -eq 0 ] || die "refusing to push: $NF step(s) failed"
C=$(git commit-tree "$BR^{tree}" -p origin/main -F "$MSG")
push_snapshot "$C" || die "push failed and origin/main is not $C"
echo "mirror: pushed $C to main"
