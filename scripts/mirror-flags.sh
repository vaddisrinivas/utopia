# Sourced by scripts/mirror.sh: the opt-in flags (MIRROR_RESUME, --only, MIRROR_WAIVE). With none set, every function is a no-op.
# MIRROR_RESUME=<log dir>: a step that passed there is skipped only when its stored fingerprint (whole-tree hash of HEAD + the tools commit) equals now.
#   It helps re-running after a transient or environment failure, NOT after a code change: any change to the tree changes the hash, so a code fix re-runs everything.
#   Steps with side effects on the checkout (install, tools overlay, web build) are never reused; the push is not a step and never reused.
# MIRROR_WAIVE="<step substring>=<reason>" (newline or ; separated): the step still runs; if it fails it is recorded as waived (summary + `Waived:` trailer).
#   Never waivable: the scans, brand check, core guard, freeze check (WAIVE_PROTECTED).
WAIVE_PROTECTED="gitleaks|email|brand|core guard|freeze"
WK=(); WR=(); WHIT=(); WAIVED=
waive_parse() { local l k r IFS=$'\n'; for l in $(printf '%s' "${MIRROR_WAIVE:-}" | tr ';' '\n'); do
    [ -n "${l//[[:space:]]/}" ] || continue
    [[ "$l" == *=* ]] || return 1
    k=${l%%=*}; r=${l#*=}; k=${k#"${k%%[![:space:]]*}"}; k=${k%"${k##*[![:space:]]}"}; r=${r#"${r%%[![:space:]]*}"}; r=${r%"${r##*[![:space:]]}"}
    [ -n "$k" ] || { echo "empty step name in waiver '$l'" >&2; return 1; }
    [ -n "$r" ] || { echo "waiver for '$k' has an empty reason" >&2; return 1; }
    local p; for p in ${WAIVE_PROTECTED//|/$'\n'}; do
      [[ "$k" == *"$p"* || "$p" == *"$k"* ]] && { echo "'$k' is a protected check ($p) and cannot be waived" >&2; return 1; }; done
    WK+=("$k"); WR+=("$r"); WHIT+=(0); done; return 0; }
# waive_for <step name>: sets WAIVE_WHY to the reason (not W: mirror.sh keeps its temp dir there) (no subshell, the mark must survive) and marks the waiver used, status 1 if none matches
waive_for() { local i; for i in "${!WK[@]}"; do [[ "$1" == *"${WK[$i]}"* ]] && { WHIT[$i]=1; WAIVE_WHY=${WR[$i]}; return 0; }; done; return 1; }
waive_unused() { local i; for i in "${!WK[@]}"; do [ "${WHIT[$i]}" = 1 ] || { echo "waiver names no step: '${WK[$i]}'" >&2; return 1; }; done; return 0; }
# fingerprint of everything a step could read: whole tree of HEAD + the tools commit
fp() { echo "$(git rev-parse 'HEAD^{tree}') tools=${TOOLS:-}"; }
no_reuse() { [[ "$1" == install* || "$1" == tools* || "$1" == "web build" ]]; }
reused() { [ -n "${MIRROR_RESUME:-}" ] && ! no_reuse "$1" && [ -f "$MIRROR_RESUME/$2.ok" ] && [ "$(cat "$MIRROR_RESUME/$2.ok")" = "$(fp)" ]; }
