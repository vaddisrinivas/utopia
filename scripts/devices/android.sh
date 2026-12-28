#!/usr/bin/env bash
# Utopia on an Android emulator (E12; docs/design/parity.md): scripts/devices/android.sh [--profile modern|lowmem] [--serial emulator-5580] [--apk file]
#   [--build] [--update] [--keep] [--force] [--skip parity,screens,hardware] [--only camera,location,battery,notification,fingerprint,motion,sms]
# Boots the profile's own AVD headless (or uses the emulator at --serial), installs a build with EXPO_PUBLIC_UTOPIA_DEBUG=1, then through Maestro
# (scripts/devices/flows) replays the parity recordings on /debug in each recorded zone (Hermes vs Node), shoots the shell screens dark and
# light, and tests Settings › Phone features with hardware faked through adb and the emulator console.
# --phone <serial>: scripts/devices/phone.sh. Never touches anything but the one serial it is given.
set -u; cd "$(dirname "$0")/../.."; . scripts/devices/common.sh "$@"
# modern stands in for a Galaxy S23 Ultra or M56 (Android 15/16, plenty of memory); lowmem for a Moto G60 on Android 11/12 (2 GB, a small heap)
case ${O_PROFILE:=modern} in
  modern) APIS="36 35" HW=pixel_7_pro RAM=4096 HEAP=512 PORT=5580 ;;
  lowmem) APIS=31 HW=medium_phone RAM=2048 HEAP=128 PORT=5582 ;;
  *) echo "--profile is modern or lowmem"; exit 2 ;;
esac
SDK=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}} ABI=$([ "$(uname -m)" = arm64 ] && echo arm64-v8a || echo x86_64) DEV=${O_PHONE:-${O_SERIAL:-emulator-$PORT}}
s() { adb -s "$DEV" shell "$@" 2> /dev/null | tr -d '\r'; }
emu() { [ -n "$O_PHONE" ] || adb -s "$DEV" emu "$@" > /dev/null; } # the emulator console: fake sensors, GPS, SMS; never on a phone
if [ -n "$O_PHONE" ]; then
  # a phone shows its owner's own apps and data: its shots are only saved for a look (review/devices/phone-<model>), never compared
  start "phone-$(s getprop ro.product.model | tr -c 'A-Za-z0-9\n' -)" 1; OS=-
  adb devices | grep -q "^$DEV	device" || die "$DEV is not a connected device"
  # every Maestro session first checks Utopia is the app in front of the phone, and the run stops if it isn't
  front() { s dumpsys activity activities | grep -Eo '(mResumedActivity|topResumedActivity).* [A-Za-z0-9_.]+/' | head -1 | grep -q " $APP/" || die "stopped: $APP is not the app in front of $DEV"; }
  eval "_$(declare -f m)"; m() { front; _m "$@"; }
  trap 'adb -s "$DEV" uninstall dev.mobile.maestro > /dev/null 2>&1; adb -s "$DEV" uninstall dev.mobile.maestro.test > /dev/null 2>&1' EXIT # Maestro's driver goes when the run ends
  front; log "phone $DEV: $(s getprop ro.product.model), Android $(s getprop ro.build.version.release); Utopia is in front"
else
  [[ $DEV =~ ^emulator-[0-9]+$ ]] || { echo "$DEV is not an emulator; for a phone use scripts/devices/phone.sh"; exit 2; }
  start "android-$O_PROFILE-$([ "$(uname)" = Darwin ] && echo mac || uname | tr A-Z a-z)" 1
  trap '[ -n "$STARTED" ] && [ -z "$O_KEEP" ] && emu kill && log "shut down $DEV"' EXIT
  # a Release build of this checkout with the parity screen; never built in an android/ folder this script didn't make (the owner's release build lives there)
  FILE=${O_APK:-android/app/build/outputs/apk/release/app-release.apk}
  if [ -z "$O_APK" ] && { [ -n "$O_BUILD" ] || [ ! -f "$FILE" ] || [ ! -f android/.utopia-parity ]; }; then
    [ -d android ] && [ ! -f android/.utopia-parity ] && die "android/ exists and wasn't made by this script: pass --apk, or run in a fresh checkout or worktree"
    export EXPO_PUBLIC_UTOPIA_DEBUG=1 NODE_ENV=production ANDROID_HOME=$SDK CI=1
    [ -d android ] || { npx expo prebuild -p android --no-install && echo "made by scripts/devices/android.sh" > android/.utopia-parity; } || die "prebuild failed"
    (cd android && ./gradlew assembleRelease -PreactNativeArchitectures=$ABI) || die "gradle failed"
  fi
  if [ "$(s getprop sys.boot_completed)" != 1 ]; then
    # one emulator at a time (each takes gigabytes), unless --force; the AVD made once, Google Play services first (expo-location asks them for a fix)
    OTHERS=$(adb devices | grep -Eo '^emulator-[0-9]+' | grep -vx "$DEV" | paste -sd, -)
    [ -n "$OTHERS" ] && [ -z "$O_FORCE" ] && die "another emulator is running ($OTHERS): stop it first, or pass --force"
    INI=$HOME/.android/avd/utopia-$O_PROFILE.avd/config.ini
    if [ ! -f "$INI" ]; then
      for n in $APIS; do for t in google_apis_playstore google_apis default; do IMG="system-images;android-$n;$t;$ABI"; [ -d "$SDK/${IMG//;//}" ] && break 2; IMG=; done; done
      [ -n "$IMG" ] || die "no installed system image for API $APIS ($ABI); install one with sdkmanager"
      echo no | "$SDK/cmdline-tools/latest/bin/avdmanager" create avd -n "utopia-$O_PROFILE" -k "$IMG" -d $HW > /dev/null
      grep -vE '^(hw\.ramSize|vm\.heapSize|hw\.camera\.back|hw\.keyboard)=' "$INI" > "$INI.new"; mv "$INI.new" "$INI"
      printf 'hw.ramSize=%s\nvm.heapSize=%s\nhw.camera.back=virtualscene\nhw.keyboard=yes\n' $RAM $HEAP >> "$INI"; log "made AVD utopia-$O_PROFILE from $IMG"
    fi
    nohup "$SDK/emulator/emulator" -avd "utopia-$O_PROFILE" -port "${DEV#emulator-}" -no-window -no-snapshot -wipe-data -no-audio -no-boot-anim -camera-back virtualscene \
      -gpu swiftshader_indirect -memory $RAM -timezone "${ZONES%% *}" > "review/devices/$DEV.log" 2>&1 &
    STARTED=1; for _ in $(seq 120); do [ "$(s getprop sys.boot_completed)" = 1 ] && break; sleep 2; done
    [ "$(s getprop sys.boot_completed)" = 1 ] || die "$DEV didn't boot in 4 minutes (review/devices/$DEV.log)"; log "booted utopia-$O_PROFILE as $DEV"
  fi
  # quiet, repeatable screens: no animations, the screen on and unlocked; then a fresh install with every permission it asks for
  for k in window_animation_scale transition_animation_scale animator_duration_scale; do s settings put global $k 0; done
  s "settings put global sysui_demo_allowed 1; svc power stayon true; wm dismiss-keyguard; input keyevent 82"
  s pm uninstall "$APP" > /dev/null; adb -s "$DEV" install -g "$FILE" > /dev/null || die "couldn't install $FILE"
  log "installed $FILE on $DEV ($(s getprop ro.product.model), API $(s getprop ro.build.version.sdk))"
fi
# the zone the way Settings sets it (the app must restart to see it); the clock at the parity recordings' instant (as scripts/screens.mts does), or the host's
zone() { s settings put global auto_time_zone 0; s cmd alarm set-timezone "$1"; [ "$(s getprop persist.sys.timezone)" = "$1" ] || s service call alarm 3 s16 "$1" > /dev/null; [ "$(s getprop persist.sys.timezone)" = "$1" ]; }
clock() { s settings put global auto_time "$([ "$1" = fixed ] && echo 0 || echo 1)"; s cmd alarm set-time "$([ "$1" = fixed ] && echo 1772973000000 || echo $(($(date +%s) * 1000)))"; }

if run parity; then
  zs=$ZONES; [ -z "$O_PHONE" ] || zs=here # a real phone keeps its own time zone
  for z in $zs; do
    [ $z = here ] || zone "$z" || { check false "$z: set the emulator's time zone"; continue; }
    [ -n "$O_PHONE" ] || s am force-stop "$APP"; m "parity-${z//\//-}" parity.yaml
  done
fi
if run screens; then
  if [ -n "$O_PHONE" ]; then m screens-as-is screens.yaml -e MODE=as-is; else
    # a fixed status bar (System UI's demo mode) and clock, in the first recorded zone (parity left the last)
    for c in enter "clock -e hhmm 1230" "battery -e level 100 -e plugged false" "network -e wifi show -e level 4" "network -e mobile show -e datatype none -e level 4" "notifications -e visible false"; do
      s am broadcast -a com.android.systemui.demo -e command $c > /dev/null; done
    zone "${ZONES%% *}"
    for mode in dark light; do s cmd uimode night $([ $mode = dark ] && echo yes || echo no) > /dev/null; clock fixed; m screens-$mode screens.yaml -e MODE=$mode; done
    s cmd uimode night no > /dev/null; clock host
  fi
  SCALE=$((($(s wm density | grep -Eo '[0-9]+$') + 80) / 160))
fi
if run hardware; then
  GMS=${O_PHONE:+1}; GMS=${GMS:-$(s pm path com.google.android.gms)}
  if [ -z "$O_PHONE" ] && want camera; then # the system camera app, looking at the emulator's virtual scene
    m camera feature.yaml -e ROW="Camera & photos" -e WANT='✓ file:.*' -e MS=60000
  fi
  # location: Seattle, from test providers for gps, network and fused (the app asks Play services for a balanced fix, which a GPS-only `emu geo fix` never gives)
  FIX='for p in network gps fused; do adb -s '$DEV' shell cmd location providers set-test-provider-location $p --location 47.6062,-122.3321; done'
  if ! want location; then :; elif [ -z "$GMS" ]; then skip location "this image has no Google Play services, which expo-location needs for a fix (use a google_apis image)"
  elif [ -n "$O_PHONE" ]; then m location feature.yaml -e ROW="GPS location" -e WANT='✓ \{"lat".*'
  else
    s appops set com.android.shell android:mock_location allow
    for p in network gps fused; do s cmd location providers add-test-provider $p; s cmd location providers set-test-provider-enabled $p true; done
    during "$FIX" location feature.yaml -e ROW="GPS location" -e WANT='✓ \{"lat":47\.606\d*,"lng":-122\.332\d*\}' -e MS=45000
    for p in network gps fused; do s cmd location providers remove-test-provider $p; done
  fi
  if want battery; then emu power capacity 42; m battery feature.yaml -e ROW=Battery -e WANT="$([ -n "$O_PHONE" ] && echo '✓ \d+' || echo '✓ 42')"; fi
  if want notification; then
    # Android 14+ starts exact alarms off: granted as a user would on the emulator (a real phone is its owner's to set), so the 5 s reminder lands on time
    [ -n "$O_PHONE" ] || { s cmd appops set "$APP" SCHEDULE_EXACT_ALARM allow; s pm grant "$APP" android.permission.POST_NOTIFICATIONS; }
    m notification feature.yaml -e ROW="Reminder in 5 s, then daily" -e WANT='✓.*'
    for _ in $(seq 60); do s dumpsys notification --noredact | grep -q "Reminders work" && break; sleep 1; done # a CI emulator on a software GPU can post it late
    check 's dumpsys notification --noredact | grep -q "Reminders work"' "notification: in the shade"; sleep 6 # the banner goes, so it can't cover the next row
  fi
  if [ -z "$O_PHONE" ] && want fingerprint; then
    # enrolled through Settings' own screens with a PIN, touching the virtual sensor meanwhile; then matched when the system asks
    TOUCH="adb -s $DEV emu finger touch 1; sleep 0.5; adb -s $DEV emu finger remove 1"
    s locksettings set-pin 1111 > /dev/null; s am start -a android.settings.FINGERPRINT_ENROLL > /dev/null
    if during "$TOUCH" enrol enrol.yaml && rm -rf "$OUT/run-enrol"; then during "sleep 1; $TOUCH" fingerprint feature.yaml -e ROW="Face ID / fingerprint" -e WANT="✓ true"
    else rm -rf "$OUT/run-enrol"; skip fingerprint "couldn't enrol one through this image's Settings screens"; fi
  fi
  if [ -z "$O_PHONE" ] && want motion; then # the accelerometer shaken through the emulator console
    during "for a in 30:30:30 0:9.81:0 30:30:30 0:9.81:0; do adb -s $DEV emu sensor set acceleration \$a; sleep 0.12; done" motion feature.yaml -e ROW="Shake within 5 s" -e WANT="✓ true"
    emu sensor set acceleration 0:9.81:0
  fi
  if [ -z "$O_PHONE" ] && want sms; then # a one-time code arrives (the plumbing for P14's smsCode; no op reads it yet)
    emu sms send 5550100 Your Utopia code is 482916
    for _ in $(seq 20); do { s dumpsys notification --noredact; s content query --uri content://sms/inbox --projection body; } | grep -q 482916 && break; sleep 1.5; done
    check '{ s dumpsys notification --noredact; s content query --uri content://sms/inbox --projection body; } | grep -q 482916' "SMS: a one-time code reached the emulator"
    skip "SMS code in an app" "no op reads SMS yet (P14 adds smsCode); this check only proves delivery"
  fi
fi
report
