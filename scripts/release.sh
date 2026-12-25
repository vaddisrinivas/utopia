#!/usr/bin/env bash
# One-command release. scripts/release.sh vX.Y.Z --dry | --go   (docs/maintainer/release.md "One command")
#   --dry: gate stages in parallel (build:web, vitest, bundle:check, pregate) then the mirror dry run; records the HEAD sha it passed on.
#   --go : only if --dry passed on this same HEAD and the tree is clean: mirror --push, wait for CI, annotated tag, push tag, dispatch release.yml, watch, ipa, live check.
# State: ~/.cache/release/<tag>.json; a re-run skips steps already done on the same HEAD (a new commit starts them over). Never force-pushes; gh uses its own auth; nothing secret in argv.
# Opt-in for one run, never a default. RELEASE_OWNER_SKIP="<reason>" (the owner's choice): --go does not need a passing --dry (and records none); mirror.sh leaves out the tests.
# RELEASE_STOP_BEFORE=tag: --go stops after CI has passed; a re-run without it resumes.
# Stage commands are overridable (REL_CMD_<NAME>) so tests can stub them.
set -o pipefail; cd "$(dirname "$0")/.."
TAG=${1:-}; MODE=${2:-}
[[ $TAG =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] && [[ $MODE == --dry || $MODE == --go ]] || { echo "usage: scripts/release.sh vX.Y.Z --dry|--go" >&2; exit 2; }
S=${RELEASE_STATE_DIR:-$HOME/.cache/release}; mkdir -p "$S"; F=$S/$TAG.json; [ -f "$F" ] || echo '{}' >"$F"
BR=${RELEASE_BRANCH:-master}; LIVE=${RELEASE_LIVE_URL:-https://$(jq -r .domain brand.json)} # the live host is brand.json's domain, never written here
get() { jq -r --arg k "$1" '.[$k] // empty' "$F"; }
set_() { local t; t=$(mktemp "$S/.t.XXXX"); jq --arg k "$1" --arg v "$2" '.[$k]=$v' "$F" >"$t" && mv "$t" "$F"; }
say() { echo "release: $*" >&2; }
die() { say "REFUSED: $*"; exit 1; }
HEAD_SHA=$(git rev-parse HEAD); VER=${TAG#v}
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "dirty tree"
[ "$(git rev-parse "$BR")" = "$HEAD_SHA" ] || die "check out $BR first"
[ "$(jq -r .version package.json)" = "$VER" ] || die "package.json version is not $VER"
[ "$(jq -r .expo.version app.json)" = "$VER" ] || die "app.json version is not $VER"
LOG=$S/logs-$TAG; mkdir -p "$LOG"; SUM=()
stage() { SUM+=("$1 $2${3:+ ($3)}"); }

if [ "$MODE" = --dry ]; then
  c_build=${REL_CMD_build:-npm run -s build:web}; c_vitest=${REL_CMD_vitest:-npx vitest run}; c_bundle=${REL_CMD_bundle:-npm run -s bundle:check}; c_pregate=${REL_CMD_pregate:-node scripts/pregate.mjs --fast}
  PIDS=(); for n in build vitest bundle pregate; do bash -c "$(eval echo \"\$c_$n\")" >"$LOG/$n.log" 2>&1 & PIDS+=($!); done
  i=0; BAD=0; for n in build vitest bundle pregate; do
    if wait "${PIDS[$i]}"; then stage PASS "$n"; else BAD=1; stage FAIL "$n" "$(rg -m1 -i 'error|fail' "$LOG/$n.log" 2>/dev/null | cut -c1-120 || tail -1 "$LOG/$n.log")"; fi; i=$((i+1)); done
  if [ $BAD = 0 ]; then
    if bash -c "${REL_CMD_mirror:-scripts/mirror.sh $BR}" >"$LOG/mirror.log" 2>&1; then stage PASS mirror-dry; else BAD=1; stage FAIL mirror-dry "$(tail -1 "$LOG/mirror.log" | cut -c1-120)"; fi
  else stage SKIP mirror-dry "earlier stage failed"; fi
  # the publish job's site smoke, same script, against the built dist served locally (what a Cloudflare 403 can never hide)
  if [ $BAD = 0 ]; then
    if bash -c "${REL_CMD_smoke:-scripts/smoke-local.sh dist}" >"$LOG/smoke.log" 2>&1; then stage PASS smoke-site; else BAD=1; stage FAIL smoke-site "$(tail -1 "$LOG/smoke.log" | cut -c1-120)"; fi
  fi
  [ $BAD = 0 ] && set_ dry_sha "$HEAD_SHA"
  printf '%s\n' "${SUM[@]}"; echo "STATUS: $([ $BAD = 0 ] && echo "dry PASS on ${HEAD_SHA:0:9}; run --go" || echo "dry FAIL; logs $LOG")"
  exit $BAD
fi

# --go
DRY=$(get dry_sha)
if [ "$DRY" != "$HEAD_SHA" ]; then
  [ -n "${RELEASE_OWNER_SKIP:-}" ] || die "no passing --dry on this HEAD (${HEAD_SHA:0:9}); run --dry first"
  l="SKIP dry run (owner's decision: $RELEASE_OWNER_SKIP)"; echo "$l" >&2; SUM+=("$l")
fi
[ "$(get go_sha)" = "$HEAD_SHA" ] || { echo '{}' >"$F"; [ "$DRY" != "$HEAD_SHA" ] || set_ dry_sha "$HEAD_SHA"; set_ go_sha "$HEAD_SHA"; } # what an older commit pushed, passed and dispatched says nothing about this one
step() { # step <key> <description> <cmd...>: skipped if done; the action is printed BEFORE it runs
  local k=$1 d=$2; shift 2
  if [ "$(get "$k")" = done ]; then stage SKIP "$d" "already done"; return 0; fi
  say "ABOUT TO: $d"; if "$@" >"$LOG/$k.log" 2>&1; then set_ "$k" done; stage PASS "$d"; else stage FAIL "$d" "$(tail -1 "$LOG/$k.log" | cut -c1-120)"; return 1; fi; }
fin() { printf '%s\n' "${SUM[@]}"; echo "STATUS: $1"; [ "$1" = "released $TAG" ]; exit $?; }
step push "mirror.sh $BR --push" bash -c "${REL_CMD_mirror:-scripts/mirror.sh $BR} --push" || fin "stopped at push; re-run --go resumes"
while IFS= read -r l; do SUM+=("$l"); done < <(grep '^SKIP:' "$LOG/push.log" 2>/dev/null) # what mirror.sh says it did not run
git fetch -q origin main 2>/dev/null; SNAP=$(git log -1 -E --grep='^Mirror-Of: [0-9a-f]{40}$' --format=%H origin/main)
[ -n "$SNAP" ] || { stage FAIL "snapshot lookup" "no Mirror-Of commit on origin/main"; fin "stopped at snapshot"; }
# release.yml builds only what CI passed (ADR 0152): wait for the run the push started (it can take a few seconds to be listed)
ciwait() { local id=; for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do id=$(gh run list --workflow ci.yml --commit "$SNAP" --event push --limit 1 --json databaseId --jq '.[0].databaseId'); [ -n "$id" ] && break; sleep "${REL_CI_WAIT:-5}"; done; [ -n "$id" ] && gh run watch "$id" --exit-status; }
step ci "CI passes on snapshot ${SNAP:0:9}" ciwait || fin "CI has not passed on the snapshot; fix or re-run it, then --go resumes"
[ "${RELEASE_STOP_BEFORE:-}" != tag ] || fin "stopped before tag (asked); re-run --go resumes"
tagit() { git rev-parse -q --verify "refs/tags/$TAG" >/dev/null || git tag -a "$TAG" -m "$TAG" "$SNAP"; [ "$(git rev-parse "$TAG^{commit}")" = "$SNAP" ] || { echo "tag $TAG already names another commit: raise the version, or remove it yourself"; return 1; }; git push origin "refs/tags/$TAG"; }
step tag "annotated tag $TAG on snapshot ${SNAP:0:9} and push it" tagit || fin "stopped at tag"
disp() { gh workflow run release.yml --ref main -f "tag=$TAG"; }
step dispatch "gh workflow run release.yml tag=$TAG" disp || fin "stopped at dispatch"
if [ -z "$(get run_id)" ]; then
  RID=$(gh run list --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId' 2>/dev/null); [ -n "$RID" ] && set_ run_id "$RID"; fi
RID=$(get run_id); [ -n "$RID" ] || { stage FAIL "find run id"; fin "stopped at run id"; }
step watch "gh run watch $RID --exit-status" gh run watch "$RID" --exit-status || fin "workflow failed; re-run --go re-watches run $RID"
step ipa "scripts/release-ios.sh (local ipa)" bash -c "${REL_CMD_ipa:-scripts/release-ios.sh}" || stage WARN "ipa" "not blocking; run scripts/release-ios.sh by hand"
livecheck() { [ "$(curl -fsS --max-time 30 "$LIVE/version.json?$(date +%s)" 2>/dev/null | jq -r .version 2>/dev/null)" = "$VER" ]; } # written by scripts/pwa.mjs
step live "read-only: $LIVE shows $VER" livecheck || fin "released but live check did not see $VER"
fin "released $TAG"
