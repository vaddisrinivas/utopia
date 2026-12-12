#!/usr/bin/env bash
# Utopia on an iOS simulator (E12; docs/design/parity.md): scripts/devices/ios.sh [--device "iPhone 17 Pro Max"] [--app Utopia.app] [--build]
#   [--update] [--keep] [--skip parity,screens,hardware] [--force: boot even with another simulator up]
# Runs on its own simulator, "utopia-<device>" (made once from that device type, so nobody's simulator data is touched), installs a Release
# build with EXPO_PUBLIC_UTOPIA_DEBUG=1, then through Maestro (scripts/devices/flows) replays the parity recordings on /debug in each recorded
# zone (Hermes vs Node), shoots the shell screens dark and light, and tests Settings › Phone features with what simctl fakes: location,
# notifications (local and a simctl push) and Face ID.
set -u; cd "$(dirname "$0")/../.."; . scripts/devices/common.sh "$@"
TYPE=${O_DEVICE:-iPhone 17 Pro Max}; SLUG=$(echo "$TYPE" | tr A-Z a-z | sed -E 's/[^a-z0-9]+/-/g; s/-$//'); start "ios-$SLUG" "$([[ $TYPE == *iPad* ]] && echo 2 || echo 3)"
sim() { xcrun simctl "$@"; }
trap '[ -n "$STARTED" ] && [ -z "$O_KEEP" ] && sim shutdown "$DEV" && log "shut down utopia-$SLUG"' EXIT

# a Release build for the simulator with the parity screen; never built in an ios/ folder this script didn't make
FILE=${O_APP:-ios/build/Build/Products/Release-iphonesimulator/$NAME.app}
if [ -z "$O_APP" ] && { [ -n "$O_BUILD" ] || [ ! -d "$FILE" ] || [ ! -f ios/.utopia-parity ]; }; then
  [ -d ios ] && [ ! -f ios/.utopia-parity ] && die "ios/ exists and wasn't made by this script: pass --app, or run in a fresh checkout or worktree"
  export EXPO_PUBLIC_UTOPIA_DEBUG=1 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 CI=1
  [ -d ios ] || { npx expo prebuild -p ios && echo "made by scripts/devices/ios.sh" > ios/.utopia-parity; } || die "prebuild failed"
  xcodebuild -workspace ios/Utopia.xcworkspace -scheme Utopia -configuration Release -sdk iphonesimulator -destination "generic/platform=iOS Simulator" \
    -derivedDataPath ios/build CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO DEVELOPMENT_TEAM= ARCHS="$(uname -m)" ONLY_ACTIVE_ARCH=YES -quiet || die "xcodebuild failed"
  log "built $FILE"
fi

# our own simulator of that device type, made once from the newest runtime that supports it; one at a time unless --force
DEV=$(sim list devices available | grep -F "utopia-$SLUG (" | grep -Eo '[0-9A-F-]{36}' | head -1)
if [ -z "$DEV" ]; then
  RT=$(sim list runtimes available | grep -Eo 'com\.apple\.CoreSimulator\.SimRuntime\.iOS[-0-9]+' | tail -1)
  DEV=$(sim create "utopia-$SLUG" "$TYPE" "$RT") || die "no simulator type \"$TYPE\" with an installed iOS runtime (xcrun simctl list devicetypes)"
  log "made simulator utopia-$SLUG ($TYPE, $RT)"
fi
if ! sim list devices | grep -F "$DEV" | grep -q Booted; then
  OTHERS=$(sim list devices | grep Booted | sed -E 's/ \(.*//; s/^ +//' | paste -sd, -)
  [ -n "$OTHERS" ] && [ -z "$O_FORCE" ] && die "another simulator is booted ($OTHERS): shut it down first, or pass --force"
  sim boot "$DEV" && STARTED=1 && sim bootstatus "$DEV" -b > /dev/null && log "booted utopia-$SLUG"
fi
sim status_bar "$DEV" override --time 12:30 --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100
sim ui "$DEV" appearance dark
sim uninstall "$DEV" "$APP" 2> /dev/null; sim install "$DEV" "$FILE" || die "couldn't install $FILE"; log "installed $FILE on utopia-$SLUG"

if run parity; then
  # Hermes warms up once (the first cold replay takes minutes), then each zone: the app's zone is TZ, which simctl passes on as SIMCTL_CHILD_TZ
  for z in warmup $ZONES; do
    sim terminate "$DEV" "$APP" 2> /dev/null; [ $z = warmup ] || export SIMCTL_CHILD_TZ=$z; sim launch "$DEV" "$APP" > /dev/null; sleep 3
    m "parity-${z//\//-}" parity.yaml
  done
  unset SIMCTL_CHILD_TZ; rm -rf "$OUT/run-parity-warmup"
fi
if run screens; then
  for mode in dark light; do sim ui "$DEV" appearance $mode; m screens-$mode screens.yaml -e MODE=$mode; done
  sim ui "$DEV" appearance dark
fi
if run hardware; then
  # location granted up front (the system prompt would cover the list), and Seattle; Face ID enrolled, then a matching face kept coming
  sim privacy "$DEV" grant location-always "$APP"; sim location "$DEV" set 47.6062,-122.3321
  sim spawn "$DEV" notifyutil -s com.apple.BiometricKit.enrollmentChanged 1; sim spawn "$DEV" notifyutil -p com.apple.BiometricKit.enrollmentChanged
  m location feature.yaml -e ROW="GPS location" -e WANT='✓ \{"lat":47\.606\d*,"lng":-122\.332\d*\}'
  # the local notification fires at 5 s: its banner's title ("Utopia", which no app screen shows) appears; the body isn't in the simulator's hierarchy
  m notification feature.yaml -e ROW="Reminder in 5 s, then daily" -e WANT="✓ .*" -e SEE=Utopia
  during "xcrun simctl spawn $DEV notifyutil -p com.apple.BiometricKit_Sim.pearl.match" faceid feature.yaml -e ROW="Face ID / fingerprint" -e WANT="✓ true"
  # a push, as APNs would deliver it, sent on a timer so one lands while the flow waits
  echo '{"aps":{"alert":{"title":"Utopia","body":"Pushed by simctl"}}}' > "$OUT/push.json"
  during "xcrun simctl push $DEV $APP $OUT/push.json" push banner.yaml
  skip camera "the iOS simulator has no camera"; skip motion "the iOS simulator has no accelerometer"; skip SMS "iOS apps can't read SMS (P13 autofill only)"
fi
report
