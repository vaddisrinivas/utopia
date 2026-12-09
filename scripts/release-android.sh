#!/bin/sh
# A store-ready Android build, made on this machine (never EAS, never uploaded) → dist-native/android/<name>.aab and <name>.apk (brand.json's name)
# Signed with your upload keystore when these are set (empty by default; see README "Store-ready builds"):
#   ANDROID_KEYSTORE           path to the .jks/.keystore file (kept outside the repo)
#   ANDROID_KEYSTORE_PASSWORD  its password
#   ANDROID_KEY_ALIAS          the key's alias
#   ANDROID_KEY_PASSWORD       the key's password (defaults to the keystore's)
# Without them it builds with the debug key: fine to sideload and test, refused by Play.
# Bump android.versionCode in app.json before each upload: Play refuses a number it has seen.
set -eu
cd "$(dirname "$0")/.."
OUT=dist-native/android
[ -d android ] || npx expo prebuild -p android --no-install
mkdir -p "$OUT"

if [ -n "${ANDROID_KEYSTORE:-}" ]; then
  [ -f "$ANDROID_KEYSTORE" ] || { echo "ANDROID_KEYSTORE: no file at that path" >&2; exit 1; }
  : "${ANDROID_KEYSTORE_PASSWORD:?set ANDROID_KEYSTORE_PASSWORD}" "${ANDROID_KEY_ALIAS:?set ANDROID_KEY_ALIAS}"
  # Gradle reads ORG_GRADLE_PROJECT_* from the environment, so the passwords stay off the command line (and out of ps).
  set -- env \
    "ORG_GRADLE_PROJECT_android.injected.signing.store.file=$(cd "$(dirname "$ANDROID_KEYSTORE")" && pwd)/$(basename "$ANDROID_KEYSTORE")" \
    "ORG_GRADLE_PROJECT_android.injected.signing.store.password=$ANDROID_KEYSTORE_PASSWORD" \
    "ORG_GRADLE_PROJECT_android.injected.signing.key.alias=$ANDROID_KEY_ALIAS" \
    "ORG_GRADLE_PROJECT_android.injected.signing.key.password=${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
  SIGNED="your upload key"
else
  set --
  SIGNED="the debug key (not for Play: set ANDROID_KEYSTORE)"
fi

(cd android && "$@" ./gradlew --no-daemon bundleRelease assembleRelease)
NAME=$(node -p "require('./brand.json').name") # who this build is (brand.json)
cp android/app/build/outputs/bundle/release/app-release.aab "$OUT/$NAME.aab"
cp android/app/build/outputs/apk/release/app-release.apk "$OUT/$NAME.apk"
echo "$OUT/$NAME.aab and $NAME.apk, signed with $SIGNED"
