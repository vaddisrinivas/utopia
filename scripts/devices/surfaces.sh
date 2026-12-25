#!/usr/bin/env bash
# The Wear OS app, Android TV and the car screens on emulators (docs/guide/devices.md): scripts/devices/surfaces.sh [--only wear,tv,car] [--keep]
# Needs android/ built by scripts/devices/android.sh --build (the phone APK) and `./gradlew :wear:assembleDebug`. Boots each AVD headless
# (made once from the installed Wear OS / Android TV image), installs, and shoots into review/devices/surfaces; never touches a phone.
# Wear: a sample glance is put in the watch app's files (the phone can't be paired with an emulator), then the list, tile and complication.
# TV: the launcher, the app, and D-pad focus moving. Car: Android Auto's head unit needs a phone with the full Android Auto app (a Google
# sign-in on the emulator), so the same Car App Library screens are shot on the Android Automotive emulator instead. The car part needs the APK
# built with UTOPIA_CARS=1 (plugins/car.js): a phone build has no car activity.
set -u; cd "$(dirname "$0")/../.."; . scripts/devices/common.sh "$@"
start surfaces 1; OS=- # shots are saved for a look, not compared
SDK=${ANDROID_HOME:-$HOME/Library/Android/sdk} ABI=$([ "$(uname -m)" = arm64 ] && echo arm64-v8a || echo x86_64)
boot() { # boot <avd> <image> <device> <port>
  DEV=emulator-$4; s() { adb -s "$DEV" shell "$@" 2> /dev/null | tr -d '\r'; }
  [ -f "$HOME/.android/avd/$1.avd/config.ini" ] || echo no | "$SDK/cmdline-tools/latest/bin/avdmanager" create avd -n "$1" -k "system-images;$2;$ABI" -d "$3" > /dev/null || die "install system-images;$2;$ABI"
  nohup "$SDK/emulator/emulator" -avd "$1" -port "$4" -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader_indirect > "$OUT/$1.log" 2>&1 &
  for _ in $(seq 120); do [ "$(s getprop sys.boot_completed)" = 1 ] && break; sleep 2; done
  [ "$(s getprop sys.boot_completed)" = 1 ] || die "$1 didn't boot"; sleep 20 # the launcher settles
  for k in window_animation_scale transition_animation_scale animator_duration_scale; do s settings put global $k 0; done
  log "booted $1 as $DEV"
}
shot() { adb -s "$DEV" exec-out screencap ${SHOT_D:+-d $SHOT_D} -p > "$OUT/$1.png"; check "[ -s '$OUT/$1.png' ]" "$1"; }
bye() { [ -n "$O_KEEP" ] || adb -s "$DEV" emu kill > /dev/null; }

if want wear; then
  boot utopia-wear "android-34;android-wear" wearos_large_round 5590
  adb -s "$DEV" install -r android/wear/build/outputs/apk/debug/wear-debug.apk > /dev/null || die "install the watch app (./gradlew :wear:assembleDebug)"
  adb -s "$DEV" push test/fixtures/glance.json /data/local/tmp/glance.json > /dev/null
  s "run-as $APP sh -c 'mkdir -p files; cp /data/local/tmp/glance.json files/glance.json'"
  s am start -n "$APP/dev.utopia.wear.Today" > /dev/null; sleep 5; shot wear-list
  s am broadcast -a com.google.android.wearable.app.DEBUG_SURFACE --es operation add-tile --ecn component "$APP/dev.utopia.wear.TodayTile" > /dev/null
  s am broadcast -a com.google.android.wearable.app.DEBUG_SYSUI --es operation show-tile --ei index 0 > /dev/null; sleep 5; shot wear-tile
  WF=com.google.android.wearable.watchface.rwf/com.google.android.wearable.watchface.analogarc.AnalogArcWatchFaceService
  s am broadcast -a com.google.android.wearable.app.DEBUG_SURFACE --es operation set-watchface --ecn component $WF > /dev/null; sleep 4
  s am broadcast -a com.google.android.wearable.app.DEBUG_SURFACE --es operation set-complication --ecn component "$APP/dev.utopia.wear.TodayCount" --ecn watchface $WF --ei slot 0 --ei type 3 > /dev/null
  s input keyevent KEYCODE_HOME; sleep 5; shot wear-complication
  bye
fi
if want tv; then
  boot utopia-tv "android-34;android-tv" tv_1080p 5592
  adb -s "$DEV" install -r -g android/app/build/outputs/apk/release/app-release.apk > /dev/null || die "install the app (scripts/devices/android.sh --build)"
  check "s cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER | grep -q $APP" "tv: in the TV launcher"
  s monkey -p "$APP" -c android.intent.category.LEANBACK_LAUNCHER 1 > /dev/null; sleep 25; shot tv-home
  for k in DPAD_DOWN DPAD_DOWN DPAD_RIGHT; do s input keyevent KEYCODE_$k; sleep 1; done; shot tv-focus
  bye
fi
if want car; then
  boot utopia-car "android-34-ext9;android-automotive" automotive_1024p_landscape 5596
  adb -s "$DEV" install -r -g android/app/build/outputs/apk/release/app-release.apk > /dev/null || die "install the app (scripts/devices/android.sh --build)"
  U=$(s am get-current-user) SHOT_D=$(s dumpsys SurfaceFlinger --display-id | grep -Eo '^Display [0-9]+' | head -1 | cut -d' ' -f2) # the driver's screen
  s am start --user "$U" -n "$APP/.MainActivity" > /dev/null; sleep 40 # Utopia writes the glance the car draws
  s input keyevent KEYCODE_HOME; s am start --user "$U" -n "$APP/androidx.car.app.activity.CarAppActivity" > /dev/null; sleep 15; shot car-today
  check "! adb -s $DEV logcat -d | grep -q 'E AndroidRuntime'" "car: no crash"
  SHOT_D=; bye
fi
report
