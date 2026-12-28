#!/bin/sh
# A store-ready Android build, made on this machine (never EAS, never uploaded) → dist-native/android/<name>.aab and <name>.apk (brand.json's name)
# Signed with your upload keystore; these are required (empty by default; see README "Store-ready builds"):
#   ANDROID_KEYSTORE           path to the .jks/.keystore file (kept outside the repo)
#   ANDROID_KEYSTORE_PASSWORD  its password
#   ANDROID_KEY_ALIAS          the key's alias
#   ANDROID_KEY_PASSWORD       the key's password (defaults to the keystore's)
# Without them it stops: a release is never signed with the public debug key (debug builds, `expo run:android`, still are).
# Bump android.versionCode in app.json before each upload: Play refuses a number it has seen.
set -eu
cd "$(dirname "$0")/.."
OUT=dist-native/android

# --dry-run: print what a build would do (no passwords, no Gradle) and exit 0; used to check signing inputs before a long build.
if [ "${1:-}" = "--dry-run" ]; then
  N=$(node -p "require('./brand.json').name")
  echo "dry-run: keystore ${ANDROID_KEYSTORE:-unset}"
  echo "dry-run: alias ${ANDROID_KEY_ALIAS:-unset}"
  echo "dry-run: tasks ${ANDROID_TASKS:-bundleRelease assembleRelease}"
  echo "dry-run: out $OUT/$N.apk"
  if [ -n "${ANDROID_KEYSTORE:-}" ] && [ -f "$ANDROID_KEYSTORE" ] && [ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ] && [ -n "${ANDROID_KEY_ALIAS:-}" ]; then echo "dry-run: signed yes"; else echo "dry-run: signed no (set ANDROID_KEYSTORE; never the debug key)"; fi
  exit 0
fi

if [ -z "${ANDROID_KEYSTORE:-}" ]; then
  echo "ANDROID_KEYSTORE is not set: a release is never signed with the debug key. Create an upload keystore (docs/maintainer/release.md) and set ANDROID_KEYSTORE, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD." >&2
  exit 1
fi
[ -f "$ANDROID_KEYSTORE" ] || { echo "ANDROID_KEYSTORE: no file at that path" >&2; exit 1; }
: "${ANDROID_KEYSTORE_PASSWORD:?set ANDROID_KEYSTORE_PASSWORD}" "${ANDROID_KEY_ALIAS:?set ANDROID_KEY_ALIAS}"
# android/ is git-ignored and outlives version bumps: one of another version, or one the device check built with the developer screens (.utopia-parity), is moved aside (never deleted) and made again
want=$(node -p 'const e = require("./app.json").expo; `${e.version} (${e.android?.versionCode ?? 1})`')
stamp() { g=android/app/build.gradle; echo "$(sed -n 's/^ *versionName "\(.*\)".*/\1/p' $g 2>/dev/null | head -1) ($(sed -n 's/^ *versionCode \([0-9]*\).*/\1/p' $g 2>/dev/null | head -1))"; }
if [ -d android ] && { [ "$(stamp)" != "$want" ] || [ -f android/.utopia-parity ]; }; then
  old=$HOME/.Trash/utopia-android-stale-$(date +%Y%m%d-%H%M%S)-$$
  echo "android/ ($(stamp), app.json $want) is stale or a device-check build: moved to $old"
  mkdir -p "$HOME/.Trash" && mv android "$old"
fi
[ -d android ] || npx expo prebuild -p android --no-install
[ "$(stamp)" = "$want" ] || { echo "release-android: android/ is $(stamp), app.json is $want" >&2; exit 1; }
mkdir -p "$OUT"

# Gradle reads ORG_GRADLE_PROJECT_* from the environment, so the passwords stay off the command line (and out of ps).
(cd android && env \
  "ORG_GRADLE_PROJECT_android.injected.signing.store.file=$(cd "$(dirname "$ANDROID_KEYSTORE")" && pwd)/$(basename "$ANDROID_KEYSTORE")" \
  "ORG_GRADLE_PROJECT_android.injected.signing.store.password=$ANDROID_KEYSTORE_PASSWORD" \
  "ORG_GRADLE_PROJECT_android.injected.signing.key.alias=$ANDROID_KEY_ALIAS" \
  "ORG_GRADLE_PROJECT_android.injected.signing.key.password=${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}" \
  ./gradlew --no-daemon ${ANDROID_TASKS:-bundleRelease assembleRelease}) # ANDROID_TASKS=assembleRelease: the APK only (no Play bundle)
NAME=$(node -p "require('./brand.json').name") # who this build is (brand.json)
# the signed APK: outputs/apk/release normally; with injected signing Gradle may write it elsewhere under app/build (its listing file says where)
APK=$(ls android/app/build/outputs/apk/release/*.apk 2>/dev/null | grep -v unsigned | head -1)
[ -n "$APK" ] || APK=$(find android/app/build android/app/release -name '*.apk' -path '*elease*' ! -name '*unsigned*' 2>/dev/null | head -1)
[ -n "$APK" ] || { find android/app -name '*.apk' >&2; echo "no signed release APK found" >&2; exit 1; }
# only now, with a good build: this name's earlier files go to the Trash, so none passes for one this build didn't make
old=$HOME/.Trash/utopia-android-old-$(date +%Y%m%d-%H%M%S)-$$
for f in "$OUT/$NAME.aab" "$OUT/$NAME.apk" "$OUT/$NAME-wear.apk"; do [ ! -f "$f" ] || { mkdir -p "$old" && mv "$f" "$old/"; }; done
A=android/app/build/outputs/bundle/release/app-release.aab; [ ! -f "$A" ] || cp "$A" "$OUT/$NAME.aab"
echo "APK: $APK"; cp "$APK" "$OUT/$NAME.apk"
W=android/wear/build/outputs/apk/release/wear-release.apk; [ -f "$W" ] && cp "$W" "$OUT/$NAME-wear.apk" # the Wear OS app (plugins/wear), same key
(cd "$OUT" && shasum -a 256 "$NAME".apk > SHA256SUMS) # the hash Obtainium/F-Droid users compare
echo "$OUT/$NAME.aab and $NAME.apk, signed with your upload key"
