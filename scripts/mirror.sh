#!/usr/bin/env bash
# Publishes the local code branch to the public `main` as ONE snapshot commit (docs/maintainer/release.md "Publishing a snapshot"):
# its tree is the branch's tree, its parent is origin/main, its message lists the local commits since the last snapshot. Private history stays local.
#   scripts/mirror.sh [branch]          dry run: scans and prints the message
#   scripts/mirror.sh [branch] --push   scans, makes the commit, pushes it to main (CI, CodeQL and the security scan run there)
# Nothing is released: the web app, APK and DMG change only through a vX.Y.Z tag (release.yml). Refuses a dirty tree, a scan hit, or nothing new.
set -euo pipefail; cd "$(dirname "$0")/.."
BR=${1:-master}; [ "$BR" = --push ] && BR=master; PUSH=; [[ " $* " == *" --push "* ]] && PUSH=1
die() { echo "mirror: $*" >&2; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "uncommitted changes: commit them first"
git fetch -q origin main
[ "$(git rev-parse "$BR^{tree}")" != "$(git rev-parse "origin/main^{tree}")" ] || { echo "mirror: main already has $BR's tree"; exit 0; }

# the scans, on exactly what would be published
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
git archive "$BR" | tar -x -C "$T"
gitleaks dir "$T" --no-banner --redact -c .gitleaks.toml >/dev/null 2>&1 || die "gitleaks found something: run gitleaks dir on the tree to see it"
EMAILS=$(grep -rIEoh --exclude-dir=node_modules '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "$T" | grep -viE '@(example\.(com|org|net)|anthropic\.com|users\.noreply\.github\.com|[a-z0-9.-]*\.(test|invalid|local|example|ics))$' | grep -vE '^(noreply|no-reply|git|security)@' | grep -vixF -f <(grep -v '^#' .mirror-allow) | sort -u || true)
[ -z "$EMAILS" ] || { echo "$EMAILS" >&2; die "email addresses above would be published: remove them or add a fake domain"; }
npx -s tsx scripts/brand-check.mts >/dev/null || die "brand check failed (npm run brand:check)"
# CI's static job, before the push rather than ~10 minutes after it (run on the working tree: snapshot the branch you have checked out)
if [ "$(git rev-parse HEAD)" = "$(git rev-parse "$BR")" ]; then
  for c in typecheck size:code contracts:check lint knip; do npm run -s $c >"$T.$c.log" 2>&1 || { tail -5 "$T.$c.log" >&2; die "npm run $c failed: CI's static job would fail too"; }; done
fi

# the message: every local commit since the one the last snapshot was made from (its Mirror-Of trailer)
LAST=$(git log -1 --format=%B origin/main | sed -n 's/^Mirror-Of: //p')
RANGE=$BR; [ -n "$LAST" ] && git cat-file -e "$LAST" 2>/dev/null && RANGE="$LAST..$BR"
# the PR rule (ci.yml "pr"), for commits that skip a PR: a commit whose subject starts with "fix" changes a test, or says no-test-needed and why
for c in $(git log --no-merges --format=%H "$RANGE"); do
  case "$(git log -1 --format=%s "$c")" in [Ff]ix*) ;; *) continue ;; esac
  git log -1 --format=%B "$c" | grep -q "no-test-needed" && continue
  git diff-tree --no-commit-id --name-only -r "$c" | grep -qE '^test/|\.test\.' || die "$(git log -1 --format='%h %s' "$c"): a fix comes with a test that failed before it (or say no-test-needed and why in its message)"
done
MSG=$(mktemp); { echo "Snapshot $(git rev-parse --short "$BR"): $(git log --no-merges --format=%s "$RANGE" | wc -l | tr -d ' ') changes"; echo
  git log --no-merges -n 200 --format='- %s' "$RANGE"; echo; echo "Mirror-Of: $(git rev-parse "$BR")"; } > "$MSG"
cat "$MSG"
[ -n "$PUSH" ] || { echo; echo "mirror: dry run, nothing pushed (add --push)"; exit 0; }
C=$(git commit-tree "$BR^{tree}" -p origin/main -F "$MSG")
git push origin "${C}:refs/heads/main"
echo "mirror: pushed $C to main"
