#!/usr/bin/env bash
# Publishes the local code branch to the public `main` as ONE snapshot commit (docs/maintainer/release.md "Publishing a snapshot"):
# its tree is the branch's tree, its parent is origin/main, its message lists the local commits since the last snapshot. Private history stays local.
#   scripts/mirror.sh [branch]          dry run: scans and prints the message
#   scripts/mirror.sh [branch] --push   checks, makes the commit, pushes it to main
# It is the only gate: the checks CI used to run (static, every test, the web build, the browser checks in Chromium) run here, and release.yml accepts
# only a snapshot this pushed. The tools commit the tests ran against goes in the message (Tools-Of), and a release builds with it.
# main must hold only our snapshots: a commit made directly on main since the last snapshot (a release bump, say) would be wiped by the next one,
# so this refuses (bring the commit into the branch, or MIRROR_ALLOW_FOREIGN=1 to overwrite it on purpose).
# Nothing is released: the web app, APK and DMG change only through a vX.Y.Z tag (release.yml). Refuses a dirty tree, a scan hit, or nothing new.
set -euo pipefail; cd "$(dirname "$0")/.."
BR=${1:-master}; [ "$BR" = --push ] && BR=master; PUSH=; [[ " $* " == *" --push "* ]] && PUSH=1
die() { echo "mirror: $*" >&2; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "uncommitted changes: commit them first"
git rev-parse -q --verify "$BR^{commit}" >/dev/null || die "no branch named $BR"
git fetch -q origin main
# the latest SNAPSHOT on main (a commit with a Mirror-Of trailer), wherever it sits: not only main's tip
SNAP=$(git log -1 -E --grep='^Mirror-Of: [0-9a-f]{40}$' --format=%H origin/main)
if [ -n "$SNAP" ]; then FOREIGN=$(git log --format='%h %s' "$SNAP..origin/main"); else FOREIGN=$(git log --format='%h %s' origin/main); fi
[ -z "$FOREIGN" ] || [ -n "${MIRROR_ALLOW_FOREIGN:-}" ] || { echo "$FOREIGN" >&2; die "main has the commits above that are not snapshots of ours (made on main directly): the next snapshot would erase them. Bring them into $BR first, or run with MIRROR_ALLOW_FOREIGN=1 to overwrite them"; }
[ "$(git rev-parse "$BR^{tree}")" != "$(git rev-parse "origin/main^{tree}")" ] || { echo "mirror: main already has $BR's tree"; exit 0; }

# the scans, on exactly what would be published
W=$(mktemp -d); trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$W"' EXIT; T=$W/tree; mkdir "$T"
git archive "$BR" | tar -x -C "$T"
gitleaks dir "$T" --no-banner --redact -c .gitleaks.toml >/dev/null 2>&1 || die "gitleaks found something: run gitleaks dir on the tree to see it"
EMAILS=$(grep -rIEoh --exclude-dir=node_modules '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$T" | grep -viE '@(example\.(com|org|net)|anthropic\.com|users\.noreply\.github\.com|[a-z0-9.-]*\.(test|invalid|local|example|ics))$' | grep -vE '^(noreply|no-reply|git|security)@' | grep -vixF -f <(grep -v '^#' .mirror-allow) | sort -u || true)
[ -z "$EMAILS" ] || { echo "$EMAILS" >&2; die "email addresses above would be published: remove them or add a fake domain"; }
npm run -s games >/dev/null || die "games build failed (npm run games)" # the engines' pages are build output; the e2e checks below load them
npx -s tsx scripts/brand-check.mts >/dev/null || die "brand check failed (npm run brand:check)"
# CI's static job, before the push rather than ~10 minutes after it. It runs on the working tree, so the branch must be the checked-out one: never skipped.
[ "$(git rev-parse HEAD)" = "$(git rev-parse "$BR")" ] || die "check out $BR first: the static checks run on the working tree and must test what is published"
run() { local n=$1; shift; echo "mirror: $n" >&2; "$@" >"$W/log" 2>&1 || { tail -25 "$W/log" >&2; die "$n failed"; }; }
run "install from the lock file" npm ci --no-audit --no-fund # tests what is locked, not what this machine drifted to
for c in typecheck size:code contracts:check lint knip; do run "$c" npm run -s $c; done
run "workflow lint" actionlint
run "dependency audit" sh -c 'npm audit --audit-level=high && npm audit signatures'
# the tools (their own branch), laid over this checkout at one commit: the tests run against it, and the snapshot names it for the release
git fetch -q origin tools; TOOLS=$(git rev-parse FETCH_HEAD)
run "tools $TOOLS" sh -c "TOOLS_REF=$TOOLS npm run -s tools:dev && rm -rf public/toolpack && mkdir -p public/toolpack && git archive $TOOLS dist | tar -x -C public/toolpack --strip-components=1"
run "every test" npx vitest run
run "web build" sh -c 'npm run -s build:web && cp dist/index.html dist/404.html && scripts/scan-release.sh dist && node scripts/budget.mjs dist public/toolpack && npm run -s bundle:check && rm -rf review/web-debug && EXPO_PUBLIC_UTOPIA_DEBUG=1 npx expo export -p web --output-dir review/web-debug >/dev/null && node scripts/pwa.mjs review/web-debug'
# the browser checks against that build (playwright.config.ts starts the web build, the debug build and a relay; WebKit is not run on macOS: a keychain prompt; CI runs it on Linux)
for p in 8094 8095 8787; do ! lsof -ti tcp:$p -sTCP:LISTEN >/dev/null || die "port $p is in use: the browser checks need it"; done
run "browser checks" npm run -s e2e
run "browser: every app" npx playwright test --project=apps

# the message: every local commit since the one the last snapshot was made from (its Mirror-Of trailer)
LAST=; [ -z "$SNAP" ] || LAST=$(git log -1 --format=%B "$SNAP" | sed -n 's/^Mirror-Of: //p')
RANGE=$BR; [ -n "$LAST" ] && git cat-file -e "$LAST" 2>/dev/null && RANGE="$LAST..$BR"
# the PR rule (ci.yml "pr"), for commits that skip a PR: a commit whose subject starts with "fix" changes a test, or says no-test-needed and why
for c in $(git log --no-merges --format=%H "$RANGE"); do
  case "$(git log -1 --format=%s "$c")" in [Ff]ix*) ;; *) continue ;; esac
  git log -1 --format=%B "$c" | grep -q "no-test-needed" && continue
  git diff-tree --no-commit-id --name-only -r "$c" | grep -qE '^test/|\.test\.' || die "$(git log -1 --format='%h %s' "$c"): a fix comes with a test that failed before it (or say no-test-needed and why in its message)"
done
[[ "$RANGE" == *..* ]] && { run "core guard (ADR 0059)" node scripts/core-guard.mts "$RANGE"; } # core is frozen: a commit that changes it links an Accepted ADR
MSG=$W/msg; { echo "Snapshot $(git rev-parse --short "$BR"): $(git log --no-merges --format=%s "$RANGE" | wc -l | tr -d ' ') changes"; echo
  git log --no-merges -n 200 --format='- %s' "$RANGE"; echo; echo "Mirror-Of: $(git rev-parse "$BR")"; echo "Tools-Of: $TOOLS"; } > "$MSG"
cat "$MSG"
[ -n "$PUSH" ] || { echo; echo "mirror: dry run, nothing pushed (add --push)"; exit 0; }
C=$(git commit-tree "$BR^{tree}" -p origin/main -F "$MSG")
git push origin "${C}:refs/heads/main"
echo "mirror: pushed $C to main"
