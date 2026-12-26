#!/usr/bin/env bash
# One-command release. scripts/release.sh vX.Y.Z --dry | --go | --web | --fast | --rollback   (docs/maintainer/release.md "One command")
#   --dry: gate stages in parallel (build:web, vitest, bundle:check, pregate) then the mirror dry run; records the HEAD sha it passed on.
#   --go : only if --dry passed on this same HEAD and the tree is clean: mirror --push, wait for CI, annotated tag, push tag, dispatch release.yml, watch, ipa, live check.
#   --web: web app and phone updates only (no tag, no installers), only if --dry passed on this same HEAD: mirror --push, wait for CI, export and sign the phone
#          updates from this commit, commit and push the `updates` branch, dispatch pages.yml, then compare the live site with what was signed.
#   --fast: patch releases (fixes only; x.y.0 is refused). --web without --dry and without waiting for CI (CI runs after; the owner accepted it). Refuses dependency and native changes (the "!" lines of scripts/release-fast-refuse.txt), warns of the rest.
#          Typecheck, the tests related to the changed files and the phone export run together; mirror.sh (MIRROR_FAST) still scans, core-guards and freeze-checks.
#   --rollback: publishes the source last deployed before this one (by gh's successful deploy runs, not what main holds) again as a new snapshot (no force-push), exports and signs it with today's date, deploys.
# State: ~/.cache/release/<tag>.json; a re-run skips steps already done on the same HEAD (a new commit starts them over). Never force-pushes; gh uses its own auth; nothing secret in argv.
# Opt-in for one run, never a default. RELEASE_OWNER_SKIP="<reason>" (the owner's choice): --go does not need a passing --dry (and records none); mirror.sh leaves out the tests.
# RELEASE_STOP_BEFORE=tag: --go stops after CI has passed; a re-run without it resumes.
# Stage commands are overridable (REL_CMD_<NAME>) so tests can stub them.
set -o pipefail; cd "$(dirname "$0")/.."
TAG=${1:-}; MODE=${2:-}
[[ $TAG =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] && [[ $MODE =~ ^--(dry|go|web|fast|rollback)$ ]] || { echo "usage: scripts/release.sh vX.Y.Z --dry|--go|--web|--fast|--rollback" >&2; exit 2; }
unset MIRROR_FAST # only --fast sets it: an inherited one must not thin another mode's gate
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
why() { rg -m1 -i 'error|fail' "$1" 2>/dev/null | cut -c1-120 || tail -1 "$1"; }

if [ "$MODE" = --dry ]; then
  c_build=${REL_CMD_build:-npm run -s build:web}; c_vitest=${REL_CMD_vitest:-npx vitest run}; c_bundle=${REL_CMD_bundle:-npm run -s bundle:check}; c_pregate=${REL_CMD_pregate:-node scripts/pregate.mjs --fast}
  PIDS=(); for n in build vitest bundle pregate; do bash -c "$(eval echo \"\$c_$n\")" >"$LOG/$n.log" 2>&1 & PIDS+=($!); done
  i=0; BAD=0; for n in build vitest bundle pregate; do
    if wait "${PIDS[$i]}"; then stage PASS "$n"; else BAD=1; stage FAIL "$n" "$(why "$LOG/$n.log")"; fi; i=$((i+1)); done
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

# --go, --web, --fast, --rollback
fin() { printf '%s\n' "${SUM[@]}"; echo "STATUS: $1"; [ "$1" = "released $TAG" ] || [ "$1" = "rolled back $TAG" ]; exit $?; }
step() { # step <key> <description> <cmd...>: skipped if done; the action is printed BEFORE it runs
  local k=$1 d=$2; shift 2
  if [ "$(get "$k")" = done ]; then stage SKIP "$d" "already done"; return 0; fi
  say "ABOUT TO: $d"; if "$@" >"$LOG/$k.log" 2>&1; then set_ "$k" done; stage PASS "$d"; else stage FAIL "$d" "$(tail -1 "$LOG/$k.log" | cut -c1-120)"; return 1; fi; }
# the source commit of the newest snapshot on origin/main
public_src() { git fetch -q origin main && git log -1 -E --grep='^Mirror-Of: [0-9a-f]{40}$' --format=%B origin/main | sed -n 's/^Mirror-Of: //p'; }
# what was really released, newest first: the source commits of the snapshots a deploy succeeded on (a snapshot can be on main and never have gone out)
deployed() {
  git fetch -q origin main || return 1
  { for w in pages.yml release.yml; do $GH run list --workflow $w --status success --limit 30 --json createdAt,headSha --jq '.[] | "\(.createdAt) \(.headSha)"' || exit 1; done; } | sort -r |
    while read -r _ w; do git log -1 --format=%B "$w" 2>/dev/null | sed -n 's/^Mirror-Of: //p'; done
}
# listed <from> <to>: of what scripts/release-fast-refuse.txt lists, dependencies and native config (version numbers aside), HIT is what differs and HARD the part no --fast takes
listed() {
  local l p f q spec=() hard=()
  git cat-file -e "$1^{commit}" 2>/dev/null || die "the released source ${1:0:9} is not in this clone; use --dry then --web"
  while IFS= read -r l; do case "$l" in ''|'#'*) continue ;; esac
    p=${l#!}; [[ $p != */ ]] || p+='**'; spec+=(":(top,glob)$p"); [[ $l != '!'* ]] || hard+=(":(top,glob)$p"); done <scripts/release-fast-refuse.txt
  [ ${#hard[@]} -gt 0 ] || die "scripts/release-fast-refuse.txt lists no native path"
  HIT=$(git diff --name-only --no-renames "$1" "$2" -- "${spec[@]}") && HARD=$(git diff --name-only --no-renames "$1" "$2" -- "${hard[@]}") || die "git diff failed"
  q='del(.version, .packages[""].version, .expo.version, .expo.ios.buildNumber, .expo.android.versionCode)'
  for f in package.json package-lock.json app.json; do
    [ "$(git show "$1:$f" 2>/dev/null | jq -S "$q" 2>/dev/null)" = "$(git show "$2:$f" 2>/dev/null | jq -S "$q" 2>/dev/null)" ] || { HIT+=$'\n'"$f"; HARD+=$'\n'"$f"; }; done
  HIT=$(sed '/^$/d' <<<"$HIT"); HARD=$(sed '/^$/d' <<<"$HARD")
}
# refuse <from> <to>: none of that differs (--rollback)
refuse() {
  listed "$1" "$2"
  [ -z "$HIT" ] || { echo "$HIT" >&2; die "the files above changed since ${1:0:9} (storage, sync, signing, native or release code): older code must not meet newer data; release a fix instead"; }
}
GH=${REL_CMD_gh:-gh}; CURL=${REL_CMD_curl:-curl}; U=${RELEASE_UPDATES_DIR:-$HOME/Projects/utopia-updates}; export EXPORT=$S/export-$TAG
SRC=$HEAD_SHA; SRCDIR=. # what is exported and signed; --rollback changes both
# built from what was published, without the keys, and without the tools a gate run left here
clean_() { . scripts/gate-steps.sh; ! git fetch -q origin tools 2>/dev/null || gate_tools_clean FETCH_HEAD; }
build_() { rm -rf "$EXPORT"; (cd "$SRCDIR" && bash -c "${REL_CMD_export:-EXPO_OFFLINE=1 CI=1 npx --no-install expo export --platform ios --platform android --no-bytecode --output-dir \"\$EXPORT\"}"); }
export_() { clean_; build_; }

if [ "$MODE" = --rollback ]; then
  F=$S/$TAG.rollback.json; [ -f "$F" ] || echo '{}' >"$F"
  PREV=${RELEASE_ROLLBACK_TO:-}; [ -n "$PREV" ] || [ "$(get push)" != done ] || PREV=$(get go_sha) # a re-run resumes
  if [ -z "$PREV" ] || [ "$(get go_sha)" != "$PREV" ] || [ "$(get push)" != done ]; then
    LIVE_SRC=$(deployed) || die "gh could not list the deploys"
    NEW=${LIVE_SRC%%$'\n'*}; B=$(jq -r '.go_sha // empty' "$S/$TAG.json"); B=${B:-$NEW} # what is being taken back
    if [ -z "$PREV" ]; then
      [ "$NEW" = "$B" ] || ! grep -qx "$B" <<<"$LIVE_SRC" || die "a later release was deployed after $TAG's; name the commit in RELEASE_ROLLBACK_TO"
      PREV=$(grep -vxm1 "$B" <<<"$LIVE_SRC"); [ -n "$PREV" ] || die "no earlier release was found among the deploys; name its source commit in RELEASE_ROLLBACK_TO"
    fi
  fi
  PREV=$(git rev-parse -q --verify "$PREV^{commit}") || die "that source commit is not in this clone"
  CUR=$(public_src); [ -n "$CUR" ] || die "no Mirror-Of commit on origin/main"
  if [ "$(get go_sha)" != "$PREV" ] || [ "$(get push)" != done ]; then
    [ "$CUR" != "$PREV" ] || die "origin/main already holds ${PREV:0:9}"
    refuse "$PREV" "$B" # phones and browsers keep the data the newer code wrote
    echo '{}' >"$F"; set_ go_sha "$PREV"
  fi
  SRC=$PREV; SRCDIR=$S/rollback-$TAG; VER=$(git show "$SRC:package.json" | jq -r .version)
  # the previous source in a folder of its own, with a copy (a clone on APFS) of the installed packages: the dependencies are the same (refuse)
  if [ "$(git -C "$SRCDIR" rev-parse HEAD 2>/dev/null)" != "$SRC" ] || [ ! -e "$SRCDIR/.git" ]; then
    [ ! -e "$SRCDIR" ] || git worktree remove --force "$SRCDIR" || die "remove $SRCDIR first"
    git worktree add -q --detach "$SRCDIR" "$SRC" || die "could not check out ${SRC:0:9}"
    [ ! -d node_modules ] || cp -cR node_modules "$SRCDIR/" 2>/dev/null || cp -R node_modules "$SRCDIR/" || die "could not copy node_modules"
  fi
  republish_() {
    . scripts/mirror-flags.sh; local old c
    old=$(git log -1 -E --grep="^Mirror-Of: $SRC\$" --format=%B origin/main | sed -n 's/^Tools-Of: //p')
    c=$(git commit-tree "$SRC^{tree}" -p origin/main -m "Rollback to ${SRC:0:9}" -m "Mirror-Of: $SRC${old:+
Tools-Of: $old}") && push_snapshot "$c"
  }
  step push "publish ${SRC:0:9} again as a new snapshot" republish_ || fin "stopped at push; re-run --rollback resumes"
else
  DRY=
  if [ "$MODE" = --fast ]; then
    [ $((10#${VER##*.})) -gt 0 ] || die "$TAG is not a patch release: x.y.0 takes the full gate, --dry then --go or --web"
    LIVE_SRC=$(deployed) || die "gh could not list the deploys"; FROM=${LIVE_SRC%%$'\n'*}
    [ -n "$FROM" ] || die "no deployed release found; use --dry then --web"
    listed "$FROM" HEAD
    [ -z "$HARD" ] || { echo "$HARD" >&2; die "dependency or native files changed since ${FROM:0:9}: phones could get JavaScript needing native code they lack; use --dry then --web"; }
    # the rest is a warning only: it goes out before CI has run; the tests related to it are among the changed files' below
    if [ -n "$HIT" ]; then say "WARNING: storage, sync, signing or release files changed since ${FROM:0:9}:"; echo "$HIT" >&2
      while IFS= read -r l; do SUM+=("WARN changed: $l"); done <<<"$HIT"; fi
  else
    DRY=$(get dry_sha)
    if [ "$DRY" != "$HEAD_SHA" ]; then
      [ "$MODE" = --go ] && [ -n "${RELEASE_OWNER_SKIP:-}" ] || die "no passing --dry on this HEAD (${HEAD_SHA:0:9}); run --dry first"
      l="SKIP dry run (owner's decision: $RELEASE_OWNER_SKIP)"; echo "$l" >&2; SUM+=("$l")
    fi
  fi
  [ "$(get go_sha)" = "$HEAD_SHA" ] || { echo '{}' >"$F"; [ "$DRY" != "$HEAD_SHA" ] || set_ dry_sha "$HEAD_SHA"; set_ go_sha "$HEAD_SHA"; } # what an older commit pushed, passed and dispatched says nothing about this one
  [ "$(get push)" = done ] || rm -f "$S/$TAG.rollback.json" # a new release can be rolled back afresh
  if [ "$MODE" = --fast ]; then
    export MIRROR_FAST=1
    CHANGED=(); while IFS= read -r l; do CHANGED+=("$l"); done < <(git diff --name-only --no-renames --diff-filter=d "$FROM" HEAD)
    clean_ # before the three below, which read the checkout
    PIDS=(); NAMES=(typecheck)
    bash -c "${REL_CMD_typecheck:-npm run -s typecheck}" >"$LOG/typecheck.log" 2>&1 & PIDS+=($!)
    if [ ${#CHANGED[@]} -gt 0 ]; then NAMES+=(related)
      bash -c "${REL_CMD_related:-npx vitest related --run --passWithNoTests} \"\$@\"" _ "${CHANGED[@]}" >"$LOG/related.log" 2>&1 & PIDS+=($!); fi
    if [ "$(get web_export)" != done ]; then NAMES+=(web_export); build_ >"$LOG/web_export.log" 2>&1 & PIDS+=($!); fi
    say "ABOUT TO: run ${NAMES[*]} together"
    i=0; BAD=0; for n in "${NAMES[@]}"; do
      if wait "${PIDS[$i]}"; then stage PASS "$n"; [ "$n" != web_export ] || set_ web_export done
      else BAD=1; stage FAIL "$n" "$(why "$LOG/$n.log")"; fi; i=$((i+1)); done
    [ $BAD = 0 ] || fin "stopped before push; logs $LOG"
  fi
  step push "mirror.sh $BR --push" bash -c "${REL_CMD_mirror:-scripts/mirror.sh $BR} --push" || fin "stopped at push; re-run $MODE resumes"
  while IFS= read -r l; do SUM+=("$l"); done < <(grep '^SKIP:' "$LOG/push.log" 2>/dev/null) # what mirror.sh says it did not run
fi
git fetch -q origin main 2>/dev/null; SNAP=$(git log -1 -E --grep='^Mirror-Of: [0-9a-f]{40}$' --format=%H origin/main)
[ -n "$SNAP" ] || { stage FAIL "snapshot lookup" "no Mirror-Of commit on origin/main"; fin "stopped at snapshot"; }
# release.yml builds only what CI passed (ADR 0152): wait for the run the push started (it can take a few seconds to be listed)
ciwait() { local id=; for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do id=$(gh run list --workflow ci.yml --commit "$SNAP" --event push --limit 1 --json databaseId --jq '.[0].databaseId'); [ -n "$id" ] && break; sleep "${REL_CI_WAIT:-5}"; done; [ -n "$id" ] && gh run watch "$id" --exit-status; }
if [ "$MODE" = --go ] || [ "$MODE" = --web ]; then
  step ci "CI passes on snapshot ${SNAP:0:9}" ciwait || fin "CI has not passed on the snapshot; fix or re-run it, then --go resumes"
fi
if [ "$MODE" != --go ]; then
  [ "$(git rev-parse "$SNAP^{tree}")" = "$(git rev-parse "$SRC^{tree}")" ] || { stage FAIL "snapshot" "${SNAP:0:9} is not the tree of ${SRC:0:9}"; fin "stopped at snapshot"; }
  # the updates branch in a folder of its own; only ever fast-forwarded and pushed without force
  url=$(git remote get-url origin) # named each time: the folder need not have a remote of its own
  [ -e "$U" ] || git clone -q --branch updates --single-branch "$url" "$U" || { stage FAIL "updates folder" "clone failed"; fin "stopped at updates folder"; }
  [ "$(git -C "$U" branch --show-current)" = updates ] && git -C "$U" pull -q --ff-only "$url" updates || { stage FAIL "updates folder" "$U is not on an up-to-date updates branch"; fin "stopped at updates folder"; }
  step web_export "export the phone updates from ${SRC:0:9}" export_ || fin "stopped at export"
  sign_() ( local at; at=$(if [ -n "${REL_CMD_installer_date:-}" ]; then bash -c "$REL_CMD_installer_date"; else
      # the newest installer there is: a release's publishing, or an installer attached to one (a draft has no publishing date)
      $GH api 'repos/{owner}/{repo}/releases?per_page=10' --jq '[.[] | .published_at, .assets[].created_at] | map(select(.)) | max'; fi) || return 1
    [[ $at =~ ^20[0-9]{2}-[0-9]{2}-[0-9]{2}T ]] || { echo "no installer date read from the releases"; return 1; }
    echo "newest installer: $at"
    # the key stays where agent-env puts it: nothing here reads, copies or prints it, and the build above never sees it
    cd "$SRCDIR" && "${REL_CMD_wrapper:-$HOME/.codex/skills/agent-env/scripts/run-with-agent-env.sh}" bash -c 'd="$UTOPIA_UPDATE_KEYS_DIR"; env -i HOME="$HOME" PATH="$PATH" EXPO_OFFLINE=1 CI=1 "$1" scripts/update.mts --key "$d/work/year.key" --out "$2" --from "$3" --installer-date "$4" 2>&1 | sed "s|$d|<keys>|g"; exit ${PIPESTATUS[0]}' _ "${REL_CMD_tsx:-node_modules/.bin/tsx}" "$U" "$EXPORT" "$at" 2>/dev/null )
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
  step web_watch "wait for the Pages deploy" watch_ || { set_ web_pages ""; fin "Pages did not deploy; re-run $MODE dispatches it again"; }
  # what a phone gets, byte for byte: both manifests and every file they name, and the web app's version
  same() { $CURL -fsS --compressed --max-time 60 "$LIVE/updates/$1" >"$S/live.tmp" && cmp -s "$S/live.tmp" "$U/$1" || { echo "live $LIVE/updates/$1 differs from what was signed"; return 1; }; }
  seen_() { local r f names
    [ "$($CURL -fsS --max-time 30 "$LIVE/version.json?$(date +%s)" | jq -r .version)" = "$VER" ] || { echo "$LIVE/version.json does not show $VER"; return 1; }
    for r in ios-1 android-1; do same "$r" || return 1
      names=$(grep -ao '/files/[A-Za-z0-9_-]*\.[a-z0-9]*' "$U/$r" | sort -u); [ -n "$names" ] || { echo "$r names no file"; return 1; }
      for f in $names; do same "${f#/}" || return 1; done; done; }
  live_() { for _ in 1 2 3 4 5 6; do seen_ && return 0; sleep "${REL_LIVE_WAIT:-20}"; done; return 1; }
  step web_live "live check: $LIVE serves $VER and the signed updates" live_ || fin "deployed, but the live check failed (if a manifest is old: purge it at the CDN); re-run $MODE checks again"
  rm -f "$S/live.tmp"; stage SKIP "tag and installers" "web and phone updates only"
  if [ "$MODE" = --rollback ]; then git worktree remove --force "$SRCDIR"; fin "rolled back $TAG"; fi
  if [ "$MODE" = --fast ]; then
    id=$($GH run list --workflow ci.yml --commit "$SNAP" --event push --limit 1 --json databaseId --jq '.[0].databaseId')
    SUM+=("CI runs after this release: gh run watch ${id:-<id from: gh run list --workflow ci.yml --commit $SNAP>} --exit-status" "roll back: scripts/release.sh $TAG --rollback")
  fi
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
