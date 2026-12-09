# Shared by android.sh and ios.sh: options as O_<NAME> (--name value, or a bare --update/--keep/--force/--build), Maestro runs, checks, the report.
while [ $# -gt 0 ]; do
  k=O_$(printf %s "${1#--}" | tr a-z- A-Z_); shift
  case $k in O_UPDATE | O_KEEP | O_FORCE | O_BUILD) eval "$k=1" ;; *) eval "$k=\$1"; shift ;; esac
done
: "${O_SKIP:=}" "${O_ONLY:=}" "${O_UPDATE:=}" "${O_KEEP:=}" "${O_FORCE:=}" "${O_BUILD:=}" "${O_PHONE:=}" "${O_APK:=}" "${O_APP:=}" "${O_SERIAL:=}"
brand() { node -p "require('./brand.json').$1"; }
APP=$(brand id) SCHEME=$(brand scheme) NAME=$(brand name) ZONES=$(node -p 'require("./test/parity/recordings.json").zones.join(" ")')
MAESTRO=${MAESTRO:-$(command -v maestro || echo "$HOME/.maestro/bin/maestro")} T0=$(date +%s) STARTED=
run() { case ",$O_SKIP," in *",$1,"*) return 1 ;; esac; }
want() { [ -z "$O_ONLY" ] || case ",$O_ONLY," in *",$1,"*) ;; *) return 1 ;; esac; }
log() { echo "  [$(($(date +%s) - T0)) s] $*"; }
start() { OS=$1 OUT=review/devices/$1 SCALE=$2; rm -rf "$OUT"/run-* "$OUT/checks.txt"; mkdir -p "$OUT"; }
die() { echo "✗ $*" >> "$OUT/checks.txt"; report; exit 1; }
check() { if eval "$1"; then echo "✓ $2"; else echo "✗ $2"; fi >> "$OUT/checks.txt"; }
skip() { echo "– $1: $2" >> "$OUT/checks.txt"; }
# m <check> <flow> [-e K=V]...: one Maestro session on $DEV; run-<check>/ keeps its report.xml, maestro.log and shots for the report
m() {
  local n=$1 f=$PWD/scripts/devices/flows/$2; shift 2; mkdir -p "$OUT/run-$n"; log "$n"
  (cd "$OUT/run-$n" && MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true "$MAESTRO" test --device "$DEV" --format junit --output report.xml \
    --test-output-dir . -e APP="$APP" -e SCHEME="$SCHEME" -e PHONE="${O_PHONE:+true}" -e SEE= -e MS=30000 "$@" "$f" > maestro.log 2>&1)
}
# during <shell> <check> <flow> ...: the check, while the shell line repeats in the background (hardware the flow waits on)
during() { (while :; do eval "$1" > /dev/null 2>&1; sleep 1; done) & local p=$!; shift; m "$@"; local r=$?; kill $p; wait $p 2> /dev/null; return $r; }
# the summary of everything in $OUT (shots scaled down by $SCALE and checked against test/baselines/$OS, unless $OS is -) and its exit code
report() { npx tsx scripts/devices/lib.mts --report "$OS" "$OUT" "$SCALE" "$OS (${DEV:-no device})" ${O_UPDATE:+--update}; }
