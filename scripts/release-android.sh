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

if [ -z "${ANDROID_KEYSTORE:-}" ]; then
  echo "ANDROID_KEYSTORE is not set: a release is never signed with the debug key. Create an upload keystore (docs/maintainer/release.md) and set ANDROID_KEYSTORE, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD." >&2
  exit 1
fi
[ -f "$ANDROID_KEYSTORE" ] || { echo "ANDROID_KEYSTORE: no file at that path" >&2; exit 1; }
: "${ANDROID_KEYSTORE_PASSWORD:?set ANDROID_KEYSTORE_PASSWORD}" "${ANDROID_KEY_ALIAS:?set ANDROID_KEY_ALIAS}"
[ -d android ] || npx expo prebuild -p android --no-install
mkdir -p "$OUT"

# Gradle reads ORG_GRADLE_PROJECT_* from the environment, so the passwords stay off the command line (and out of ps).
(cd android && env \
  "ORG_GRADLE_PROJECT_android.injected.signing.store.file=$(cd "$(dirname "$ANDROID_KEYSTORE")" && pwd)/$(basename "$ANDROID_KEYSTORE")" \
  "ORG_GRADLE_PROJECT_android.injected.signing.store.password=$ANDROID_KEYSTORE_PASSWORD" \
  "ORG_GRADLE_PROJECT_android.injected.signing.key.alias=$ANDROID_KEY_ALIAS" \
  "ORG_GRADLE_PROJECT_android.injected.signing.key.password=${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}" \
  ./gradlew --no-daemon ${ANDROID_TASKS:-bundleRelease assembleRelease}) # ANDROID_TASKS=assembleRelease: the APK only (no Play bundle)
NAME=$(node -p "require('./brand.json').name") # who this build is (brand.json)
A=android/app/build/outputs/bundle/release/app-release.aab; [ ! -f "$A" ] || cp "$A" "$OUT/$NAME.aab"
# the signed APK: outputs/apk/release normally; with injected signing Gradle may write it elsewhere under app/build (its listing file says where)
APK=$(ls android/app/build/outputs/apk/release/*.apk 2>/dev/null | grep -v unsigned | head -1)
[ -n "$APK" ] || APK=$(find android/app/build android/app/release -name '*.apk' -path '*elease*' ! -name '*unsigned*' 2>/dev/null | head -1)
if [ -z "$APK" ]; then # Gradle ignored the injected signing (it does under AGP 9): sign the unsigned APK ourselves, as Play's own tools do
  U=$(find android/app/build -name '*-unsigned.apk' -path '*elease*' 2>/dev/null | head -1)
  BT=$(ls -d "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"/build-tools/* 2>/dev/null | sort -V | tail -1)
  [ -n "$U" ] && [ -n "$BT" ] || { find android/app -name '*.apk' >&2; echo "no signed release APK found, and no unsigned one or build-tools to sign it" >&2; exit 1; }
  APK=android/app/build/signed-release.apk
  "$BT/zipalign" -P 16 -f 4 "$U" "$APK.aligned" # 16 KB pages for native libraries (Android 15+)
  export UTOPIA_KS_PASS="$ANDROID_KEYSTORE_PASSWORD" UTOPIA_KEY_PASS="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}" # read by apksigner from the environment: never on the command line
  "$BT/apksigner" sign --ks "$ANDROID_KEYSTORE" --ks-key-alias "$ANDROID_KEY_ALIAS" --ks-pass env:UTOPIA_KS_PASS --key-pass env:UTOPIA_KEY_PASS --out "$APK" "$APK.aligned"
  rm -f "$APK.aligned"; "$BT/apksigner" verify "$APK" || { echo "the signed APK does not verify" >&2; exit 1; }
fi
echo "APK: $APK"; cp "$APK" "$OUT/$NAME.apk"
W=android/wear/build/outputs/apk/release/wear-release.apk; [ -f "$W" ] && cp "$W" "$OUT/$NAME-wear.apk" # the Wear OS app (plugins/wear), same key
echo "$OUT/$NAME.aab and $NAME.apk, signed with your upload key"
