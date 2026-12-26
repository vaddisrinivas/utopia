#!/usr/bin/env bash
# One-command release. scripts/release.sh vX.Y.Z --dry | --go | --web   (docs/maintainer/release.md "One command")
#   --dry: gate stages in parallel (build:web, vitest, bundle:check, pregate) then the mirror dry run; records the HEAD sha it passed on.
#   --go : only if --dry passed on this same HEAD and the tree is clean: mirror --push, wait for CI, annotated tag, push tag, dispatch release.yml, watch, ipa, live check.
#   --web: web app and phone updates only (no tag, no installers), only if --dry passed on this same HEAD: mirror --push, wait for CI, export and sign the phone
#          updates from this commit, commit and push the `updates` branch, dispatch pages.yml, then compare the live site with what was signed.
# State: ~/.cache/release/<tag>.json; a re-run skips steps already done on the same HEAD (a new commit starts them over). Never force-pushes; gh uses its own auth; nothing secret in argv.
# Opt-in for one run, never a default. RELEASE_OWNER_SKIP="<reason>" (the owner's choice): --go does not need a passing --dry (and records none); mirror.sh leaves out the tests.
# RELEASE_STOP_BEFORE=tag: --go stops after CI has passed; a re-run without it resumes.
# Stage commands are overridable (REL_CMD_<NAME>) so tests can stub them.
set -o pipefail; cd "$(dirname "$0")/.."
TAG=${1:-}; MODE=${2:-}
[[ $TAG =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] && [[ $MODE == --dry || $MODE == --go || $MODE == --web ]] || { echo "usage: scripts/release.sh vX.Y.Z --dry|--go|--web" >&2; exit 2; }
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

# --go, --web
DRY=$(get dry_sha)
if [ "$DRY" != "$HEAD_SHA" ]; then
  [ "$MODE" = --go ] && [ -n "${RELEASE_OWNER_SKIP:-}" ] || die "no passing --dry on this HEAD (${HEAD_SHA:0:9}); run --dry first"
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
if [ "$MODE" = --web ]; then
  GH=${REL_CMD_gh:-gh}; CURL=${REL_CMD_curl:-curl}; U=${RELEASE_UPDATES_DIR:-$HOME/Projects/utopia-updates}; export EXPORT=$S/export-$TAG
  [ "$(git rev-parse "$SNAP^{tree}")" = "$(git rev-parse 'HEAD^{tree}')" ] || { stage FAIL "snapshot" "${SNAP:0:9} is not this HEAD's tree"; fin "stopped at snapshot"; }
  # the updates branch in a folder of its own; only ever fast-forwarded and pushed without force
  url=$(git remote get-url origin) # named each time: the folder need not have a remote of its own
  [ -e "$U" ] || git clone -q --branch updates --single-branch "$url" "$U" || { stage FAIL "updates folder" "clone failed"; fin "stopped at updates folder"; }
  [ "$(git -C "$U" branch --show-current)" = updates ] && git -C "$U" pull -q --ff-only "$url" updates || { stage FAIL "updates folder" "$U is not on an up-to-date updates branch"; fin "stopped at updates folder"; }
  # built from what was published, without the keys, and without the tools a gate run left here
  export_() { . scripts/gate-steps.sh; ! git fetch -q origin tools 2>/dev/null || gate_tools_clean FETCH_HEAD; rm -rf "$EXPORT"
    bash -c "${REL_CMD_export:-EXPO_OFFLINE=1 CI=1 npx --no-install expo export --platform ios --platform android --no-bytecode --output-dir \"\$EXPORT\"}"; }
  step web_export "export the phone updates from ${HEAD_SHA:0:9}" export_ || fin "stopped at export"
  sign_() { local at; at=$(if [ -n "${REL_CMD_installer_date:-}" ]; then bash -c "$REL_CMD_installer_date"; else
      # the newest installer there is: a release's publishing, or an installer attached to one (a draft has no publishing date)
      $GH api 'repos/{owner}/{repo}/releases?per_page=10' --jq '[.[] | .published_at, .assets[].created_at] | map(select(.)) | max'; fi) || return 1
    [[ $at =~ ^20[0-9]{2}-[0-9]{2}-[0-9]{2}T ]] || { echo "no installer date read from the releases"; return 1; }
    echo "newest installer: $at"
    # the key stays where agent-env puts it: nothing here reads, copies or prints it, and the build above never sees it
    "${REL_CMD_wrapper:-$HOME/.codex/skills/agent-env/scripts/run-with-agent-env.sh}" bash -c 'd="$UTOPIA_UPDATE_KEYS_DIR"; env -i HOME="$HOME" PATH="$PATH" EXPO_OFFLINE=1 CI=1 "$1" scripts/update.mts --key "$d/work/year.key" --out "$2" --from "$3" --installer-date "$4" 2>&1 | sed "s|$d|<keys>|g"; exit ${PIPESTATUS[0]}' _ "${REL_CMD_tsx:-node_modules/.bin/tsx}" "$U" "$EXPORT" "$at" 2>/dev/null; }
  step web_sign "sign the phone updates" sign_ || fin "stopped at signing"
  commit_() { git -C "$U" add -A -- ios-1 android-1 files kept.json && { git -C "$U" diff --cached --quiet || git -C "$U" commit -q -m "Signed updates $VER"; } && git -C "$U" push -q "$url" updates; }
  step web_updates "commit and push the updates branch ($U)" commit_ || fin "stopped at updates push"
  # pages.yml builds main's head with the tools branch as it is now: both must still be what was tested
  lastrun() { $GH run list --workflow pages.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId'; }
  pages_() { local want have; want=$(git log -1 --format=%B "$SNAP" | sed -n 's/^Tools-Of: //p'); have=$(git ls-remote origin refs/heads/tools | cut -f1)
    git fetch -q origin main && [ "$(git rev-parse origin/main)" = "$SNAP" ] || { echo "main moved past the snapshot"; return 1; }
    [ -z "$want" ] || [ "$want" = "$have" ] || { echo "the tools branch moved since it was tested"; return 1; }
    set_ pages_prev "$(lastrun)"; $GH workflow run pages.yml --ref main; }
  step web_pages "gh workflow run pages.yml" pages_ || fin "stopped at dispatch"
  watch_() { local id=; for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do id=$(lastrun); [ -n "$id" ] && [ "$id" != "$(get pages_prev)" ] && break; id=; sleep "${REL_CI_WAIT:-5}"; done; [ -n "$id" ] && $GH run watch "$id" --exit-status; }
  step web_watch "wait for the Pages deploy" watch_ || { set_ web_pages ""; fin "Pages did not deploy; re-run --web dispatches it again"; }
  # what a phone gets, byte for byte: both manifests and every file they name, and the web app's version
  same() { $CURL -fsS --compressed --max-time 60 "$LIVE/updates/$1" >"$S/live.tmp" && cmp -s "$S/live.tmp" "$U/$1" || { echo "live $LIVE/updates/$1 differs from what was signed"; return 1; }; }
  seen_() { local r f names
    [ "$($CURL -fsS --max-time 30 "$LIVE/version.json?$(date +%s)" | jq -r .version)" = "$VER" ] || { echo "$LIVE/version.json does not show $VER"; return 1; }
    for r in ios-1 android-1; do same "$r" || return 1
      names=$(grep -ao '/files/[A-Za-z0-9_-]*\.[a-z0-9]*' "$U/$r" | sort -u); [ -n "$names" ] || { echo "$r names no file"; return 1; }
      for f in $names; do same "${f#/}" || return 1; done; done; }
  live_() { for _ in 1 2 3 4 5 6; do seen_ && return 0; sleep "${REL_LIVE_WAIT:-20}"; done; return 1; }
  step web_live "live check: $LIVE serves $VER and the signed updates" live_ || fin "deployed, but the live check failed (if a manifest is old: purge it at the CDN); re-run --web checks again"
  rm -f "$S/live.tmp"; stage SKIP "tag and installers" "web and phone updates only"
  fin "released $TAG"
fi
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
