# Sourced by scripts/mirror.sh: the opt-in flags (MIRROR_RESUME, --only, MIRROR_WAIVE). With none set, every function is a no-op.
# MIRROR_RESUME=<log dir>: a step that passed there is skipped only when its stored fingerprint (whole-tree hash of HEAD + the tools commit) equals now.
#   It helps re-running after a transient or environment failure, NOT after a code change: any change to the tree changes the hash, so a code fix re-runs everything.
#   Steps with side effects on the checkout (install, tools overlay, web build) are never reused; the push is not a step and never reused.
# MIRROR_WAIVE="<step substring>=<reason>" (newline or ; separated): the step still runs; if it fails it is recorded as waived (summary + `Waived:` trailer).
#   Never waivable: the scans, brand check, core guard, freeze check (WAIVE_PROTECTED).
#   One exception, the owner's decision for 2.8.8 and later 2.8 patches only: the freeze check, by its whole name, while it reports exactly the commits in FREEZE_288.
WAIVE_PROTECTED="gitleaks|email|brand|core guard|freeze"
FREEZE_STEP="freeze after v2.7.0 (ADR 0075)"
FREEZE_288="59ffe8f5b a36d1aec8 2c8a6041c c9f033d69 18af23ea8 c92597022 7aec0deb9 18439d752 87e61721d 1a50c2761 928c577a5 6ed515015 fb3d92b9d 3212cddb7 c56761bf8 32c578b44 35fabadce 1b865a230 0b8e03efb f69675d5d 2d3ef4099 875d07a06 388fbe5ec c7ab76ded a3c445895 524063792"
# freeze_288 <log>: this is 2.8.8 or a later 2.8 patch and the log names those commits, no other and none missing
freeze_288() { [[ "$(jq -r .version package.json 2>/dev/null)" =~ ^2\.8\.([89]|[1-9][0-9]+)$ ]] && [ "$(sed -nE 's/^  ([0-9a-f]{9}) .*/\1/p' "${1:-/dev/null}" | sort)" = "$(tr ' ' '\n' <<<"$FREEZE_288" | sort)" ]; }
WK=(); WR=(); WHIT=(); WAIVED=
waive_parse() { local l k r IFS=$'\n'; for l in $(printf '%s' "${MIRROR_WAIVE:-}" | tr ';' '\n'); do
    [ -n "${l//[[:space:]]/}" ] || continue
    [[ "$l" == *=* ]] || return 1
    k=${l%%=*}; r=${l#*=}; k=${k#"${k%%[![:space:]]*}"}; k=${k%"${k##*[![:space:]]}"}; r=${r#"${r%%[![:space:]]*}"}; r=${r%"${r##*[![:space:]]}"}
    [ -n "$k" ] || { echo "empty step name in waiver '$l'" >&2; return 1; }
    [ -n "$r" ] || { echo "waiver for '$k' has an empty reason" >&2; return 1; }
    local p; for p in ${WAIVE_PROTECTED//|/$'\n'}; do [[ "$p" == freeze && "$k" == "$FREEZE_STEP" ]] && continue
      [[ "$k" == *"$p"* || "$p" == *"$k"* ]] && { echo "'$k' is a protected check ($p) and cannot be waived" >&2; return 1; }; done
    WK+=("$k"); WR+=("$r"); WHIT+=(0); done; return 0; }
# waive_for <step name> <its log>: sets WAIVE_WHY to the reason (not W: mirror.sh keeps its temp dir there) (no subshell, the mark must survive) and marks the waiver used, status 1 if none matches
# A protected step is never waived, whatever word of its name the waiver uses; the freeze check only by its whole name.
waive_for() { if [ "$1" = "$FREEZE_STEP" ]; then freeze_288 "${2:-}" || return 1; elif [[ "$1" =~ $WAIVE_PROTECTED ]]; then return 1; fi
  local i; for i in "${!WK[@]}"; do [ "$1" != "$FREEZE_STEP" ] || [ "${WK[$i]}" = "$FREEZE_STEP" ] || continue; [[ "$1" == *"${WK[$i]}"* ]] && { WHIT[$i]=1; WAIVE_WHY=${WR[$i]}; return 0; }; done; return 1; }
waive_unused() { local i; for i in "${!WK[@]}"; do [ "${WHIT[$i]}" = 1 ] || { echo "waiver names no step: '${WK[$i]}'" >&2; return 1; }; done; return 0; }
# fingerprint of everything a step could read: whole tree of HEAD + the tools commit
fp() { echo "$(git rev-parse 'HEAD^{tree}') tools=${TOOLS:-}"; }
no_reuse() { [[ "$1" == install* || "$1" == tools* || "$1" == "web build" ]]; }
reused() { [ -n "${MIRROR_RESUME:-}" ] && ! no_reuse "$1" && [ -f "$MIRROR_RESUME/$2.ok" ] && [ "$(cat "$MIRROR_RESUME/$2.ok")" = "$(fp)" ]; }

# RELEASE_OWNER_SKIP="<reason>": the owner's choice for one run. Only the steps named here (whole name) are left out; a left-out step writes no .ok, so no later run reuses it.
SKIPPED=
# MIRROR_FAST=1 (scripts/release.sh --fast, which typechecks itself; CI runs everything after the push): the install, typecheck, lint, knip and the web build are left out too.
[ -z "${MIRROR_FAST:-}" ] || : "${RELEASE_OWNER_SKIP:=fast release, full CI runs after}"
owner_skip() { [ -n "${RELEASE_OWNER_SKIP:-}" ] || return 1
  case "$1" in "every test"|"browser checks"|"browser checks: more suites"|"browser: every app") return 0 ;;
    "install from the lock file"|typecheck|lint|knip|"web build") [ -n "${MIRROR_FAST:-}" ]; return ;; esac; return 1; }

# MIRROR_PLAIN_SUBJECTS="<sha> <sha>": the snapshot message is public; these commits are listed as "fix: a stricter check". A sha it would not list is an error, so a typo can't publish a subject.
PLAIN=
plain_check() { local c f in; [ -n "${MIRROR_PLAIN_SUBJECTS:-}" ] || return 0; in=$(git rev-list --no-merges "$1") || return 1
  for c in $MIRROR_PLAIN_SUBJECTS; do f=$(git rev-parse -q --verify "$c^{commit}") && grep -qxF "$f" <<<"$in" || { echo "MIRROR_PLAIN_SUBJECTS: '$c' is not a commit this snapshot lists" >&2; return 1; }; PLAIN+=" $f"; done; }
subjects() { git log --no-merges -n 200 --format='%H - %s' "$1" | awk -v p="$PLAIN " '{ h = $1; sub(/^[^ ]+ /, ""); print index(p, " " h " ") ? "- fix: a stricter check" : $0 }'; }

# push_snapshot <commit>: to origin's main. HTTP/1.1 and a large post buffer, for this one command only (the snapshot push once hung without them).
# git can report an error after the remote took the push, so the remote is asked before it is called failed.
push_snapshot() {
  git -c http.version=HTTP/1.1 -c http.postBuffer=524288000 push origin "$1:refs/heads/main" && return 0
  [ "$(git ls-remote origin refs/heads/main | cut -f1)" = "$1" ] || return 1
  echo "mirror: git push reported an error, but origin's main is $1: pushed" >&2
}
