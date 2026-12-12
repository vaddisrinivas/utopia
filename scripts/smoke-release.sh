#!/bin/bash
# A smoke test per release artifact, after it is built and before it is published:
#   scripts/smoke-release.sh apk <file> <version> <package id>   it parses, is the right app and version, and verifies under signature scheme v2 or v3
#   scripts/smoke-release.sh aab <file>                          it is an intact bundle with a manifest
#   scripts/smoke-release.sh dmg <file> <version>                it mounts; the app inside is the right version, a Mach-O binary, and its signature verifies
#   scripts/smoke-release.sh site <url>                          the live site answers, serves the service worker and a tool pack index
# Installing and launching on a device is the device matrix's job (devices.yml on every push to main): a release builds the same commit.
set -eu
fail() { echo "::error::smoke: $*"; exit 1; }
sdk() { ls "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/nonexistent}}"/build-tools/*/"$1" 2>/dev/null | sort -V | tail -1; }
case "${1:-}" in
  apk)
    f=$2; v=$3; id=$4
    A=$(sdk aapt2); [ -n "$A" ] || fail "aapt2 not found (ANDROID_HOME)"
    B=$("$A" dump badging "$f" | grep '^package:') || fail "$f does not parse"
    case "$B" in *"name='$id'"*) ;; *) fail "$f is not $id: $B" ;; esac
    case "$B" in *"versionName='$v'"*) ;; *) fail "$f is not version $v: $B" ;; esac
    S=$(sdk apksigner); [ -n "$S" ] || fail "apksigner not found"
    "$S" verify --verbose "$f" | grep -Eq 'Verified using v[23] scheme \(.*\): true' || fail "$f has no valid v2 or v3 signature"
    echo "smoke: $f is $id $v, signed" ;;
  aab)
    unzip -tq "$2" >/dev/null || fail "$2 is a damaged zip"
    unzip -l "$2" | grep -q 'base/manifest/AndroidManifest.xml' || fail "$2 has no base manifest"
    echo "smoke: $2 is an intact bundle" ;;
  dmg)
    f=$2; v=$3; m=$(mktemp -d)
    hdiutil attach -readonly -nobrowse -mountpoint "$m" "$f" >/dev/null || fail "$f does not mount"
    trap 'hdiutil detach -quiet "$m" || true' EXIT
    app=$(ls -d "$m"/*.app | head -1); [ -d "$app" ] || fail "no app in $f"
    got=$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist"); [ "$got" = "$v" ] || fail "the app says version $got, expected $v"
    exe=$app/Contents/MacOS/$(plutil -extract CFBundleExecutable raw "$app/Contents/Info.plist")
    file "$exe" | grep -q 'Mach-O' || fail "$exe is not a Mach-O binary"
    codesign --verify --deep --strict "$app" || fail "the app's signature does not verify"
    echo "smoke: $f is version $v, signature verifies" ;;
  site)
    u=${2%/}
    for i in 1 2 3 4 5 6; do curl -fsS --max-time 30 -o /dev/null "$u/" && break; [ "$i" = 6 ] && fail "$u/ does not answer"; sleep 20; done
    curl -fsS --max-time 30 -o /dev/null "$u/sw.js" || fail "$u/sw.js is missing"
    curl -fsS --max-time 30 "$u/toolpack/index.json" | grep -q '"families"' || fail "$u/toolpack/index.json is missing or not an index"
    echo "smoke: $u answers" ;;
  *) echo "usage: smoke-release.sh apk|aab|dmg|site ..." >&2; exit 2 ;;
esac
