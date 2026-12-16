#!/usr/bin/env bash
# Weekly fast-fix patch release: the checklist, and the existing gate (scripts/mirror.sh) run as a DRY RUN. It never pushes and never tags:
# the owner pushes the snapshot (scripts/mirror.sh --push) and tags vX.Y.Z by hand after reading the result. ADR 0059.
#   scripts/fast-fix.sh            checklist, then the gate (dry run)
#   FAST_FIX_LIST=1 scripts/fast-fix.sh    the checklist only
set -euo pipefail; cd "$(dirname "$0")/.."
for a in "$@"; do case $a in --push|push|--tag|tag) echo "fast-fix: refuses $a: it never pushes or tags (owner: scripts/mirror.sh --push, then git tag)" >&2; exit 2;; esac; done
cat <<'L'
Weekly fast-fix checklist
  [ ] 1. Pick the week's fixes: bugs and the top-voted small asks (node scripts/roadmap-page.mts shows the votes). Nothing that needs a spec or contract change.
  [ ] 2. One commit per fix on master, each with a test that failed before.
  [ ] 3. Bump the patch version (X.Y.Z+1) and add a line to the changelog.
  [ ] 4. The gate below passes (a dry run: scans, checks, the message the snapshot will carry).
  [ ] 5. OWNER: scripts/mirror.sh --push, then tag vX.Y.Z (a release builds only from a tag).
  [ ] 6. OWNER: regenerate and publish the roadmap page if wanted.
L
[ -z "${FAST_FIX_LIST:-}" ] || exit 0
echo "--- gate (dry run) ---"
exec scripts/mirror.sh master
