#!/usr/bin/env bash
# Native smoke: Home as launched, then every Home app by deep link on a simulator/emulator, screenshot, fail on the error screen or an empty app body.
#   scripts/native-smoke.sh ios <Utopia.app>      booted iOS simulator (or SIM=<udid>)
#   scripts/native-smoke.sh android <app.apk>     running emulator (or SERIAL=emulator-5554); apk must be signed
# Screens: ~/.cache/utopia-shots/native-smoke/<platform>-<app>.png. Error text is read with idb (iOS, if installed) or tesseract OCR.
# Never point this at a physical phone: Android serial must start with "emulator-".
set -euo pipefail
plat=${1:?ios|android}; art=${2:?built app (.app dir or .apk)}
APPS=(my-day food habits business-card money notes showcase workspace)
SCHEME=$(jq -r .scheme "$(dirname "$0")/../brand.json")
BAD="This app couldn't open|No script URL|Try again|Extra Info|Open in .*Utopia" # error screens: app error, missing JS bundle, retry overlay, the system's question about the link
out=$HOME/.cache/utopia-shots/native-smoke; mkdir -p "$out"
fail=0
bad_text() { # $1 png -> 0 when the error screen is showing
  if [[ $plat == ios ]] && command -v idb >/dev/null && idb ui describe-all --udid "$SIM" 2>/dev/null | grep -qE "$BAD"; then return 0; fi
  tesseract "$1" - 2>/dev/null | tr "’" "'" | grep -qE "$BAD"
}
empty_body() { # $1 png -> 0 when no word is drawn between the header and the tab bar (the middle 68% of the screen)
  tesseract "$1" - tsv 2>/dev/null | awk -F'\t' '$1==1{h=$10} $1==5 && length($12)>1 && $8>h*0.16 && $8<h*0.84{n++} END{exit n>0}'
}
if [[ $plat == ios ]]; then
  SIM=${SIM:-$(xcrun simctl list devices booted | grep -Eo '[0-9A-F-]{36}' | head -1)}; [[ -n $SIM ]] || { echo "no booted simulator"; exit 1; }
  xcrun simctl install "$SIM" "$art"
  bid=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$art/Info.plist")
  # A simulator asks "Open in ...?" for a new link scheme and, untapped, that covers every app: approve it here, where Open would record it.
  xcrun simctl spawn "$SIM" defaults write com.apple.launchservices.schemeapproval "com.apple.CoreSimulator.CoreSimulatorBridge-->$SCHEME" -string "$bid"
  # iOS has no tap without idb: consent is granted by writing the same key Allow writes (utopia:grant:<id> in expo-sqlite storage), after one launch has created the store.
  xcrun simctl launch "$SIM" "$bid" >/dev/null; sleep 8; xcrun simctl openurl "$SIM" "$SCHEME://app/${APPS[0]}"; sleep 6; xcrun simctl terminate "$SIM" "$bid"
  db=$(xcrun simctl get_app_container "$SIM" "$bid" data)/Documents/SQLite/ExpoSQLiteStorage
  [[ -f $db ]] || { echo "no app storage to seed consent in"; exit 1; }
  sqlite3 "$db" "insert or replace into storage values('utopia:intro','1')" # the first-run welcome would cover Home
  for a in "${APPS[@]}"; do sqlite3 "$db" "insert or replace into storage values('utopia:grant:$a','true'); delete from storage where key='utopia:had:$a'"; done
  xcrun simctl launch "$SIM" "$bid" >/dev/null; sleep 6
  shot() { xcrun simctl io "$SIM" screenshot "$1" 2>/dev/null; }
  open_app() { xcrun simctl openurl "$SIM" "$SCHEME://app/$1"; }
else
  SERIAL=${SERIAL:-$(adb devices | awk '/^emulator-/{print $1; exit}')}; [[ $SERIAL == emulator-* ]] || { echo "no emulator (refusing physical devices)"; exit 1; }
  A="adb -s $SERIAL"; $A install -r "$art" >/dev/null
  BT=$(ls -d "${ANDROID_HOME:-$HOME/Library/Android/sdk}"/build-tools/* | tail -1); pkg=$("$BT/aapt2" dump packagename "$art" 2>/dev/null || "$BT/aapt" dump badging "$art" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
  $A shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 8
  shot() { $A exec-out screencap -p >"$1"; }
  tap_text() { # tap the first visible node whose text is $1 (first-run dialogs cover every app otherwise)
    $A shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; local b; b=$($A shell cat /sdcard/ui.xml | grep -o "text=\"$1\"[^>]*bounds=\"\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]" | head -1 | grep -o '[0-9]\+' | tr '\n' ' ') || true
    [[ -n $b ]] && set -- $b && $A shell input tap $(( ($1+$3)/2 )) $(( ($2+$4)/2 )) || true; }
  settle() { tap_text "Start fresh"; sleep 3; tap_text "Allow &amp; open"; }
  open_app() { $A shell am start -a android.intent.action.VIEW -d "$SCHEME://app/$1" "$pkg" >/dev/null; }
fi
check() { # $1 name: fail on the error screen or an empty body
  png=$out/$plat-$1.png; shot "$png"
  if [[ $plat == android ]] && ! $A shell dumpsys activity activities | grep -m1 ResumedActivity | grep -q "$pkg/"; then echo "FAIL $plat $1: the app is not in front"; fail=1 # a crash leaves the launcher, which has words too
  elif bad_text "$png"; then echo "FAIL $plat $1: \"$BAD\""; fail=1
  elif empty_body "$png"; then echo "FAIL $plat $1: the app body is empty"; fail=1
  else echo "ok   $plat $1"; fi
}
! declare -F settle >/dev/null || { settle; sleep 5; }
check home # as launched: no link to an app opens Home
for a in "${APPS[@]}"; do
  open_app "$a"; sleep 10; ! declare -F settle >/dev/null || { settle; sleep 5; }
  check "$a"
done
exit $fail
