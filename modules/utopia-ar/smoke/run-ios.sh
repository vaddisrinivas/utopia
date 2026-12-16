#!/usr/bin/env bash
# Builds modules/utopia-ar/ios's own Swift (no Expo) plus smoke/ios-smoke.swift for the iOS Simulator SDK and runs it on a simulator (its own, headless: simctl spawn, no window).
#   modules/utopia-ar/smoke/run-ios.sh [log file]      Uses/creates the simulator "utopia-na-smoke"; shuts down only what it booted.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=${1:-$HOME/.cache/utopia-dd/NA/ios-smoke.log}; dd=$HOME/.cache/utopia-dd/NA/ios-smoke; mkdir -p "$dd"
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path); arch=$(uname -m)
ios=$here/../ios
xcrun --sdk iphonesimulator swiftc -target "$arch-apple-ios16.4-simulator" -sdk "$sdk" -o "$dd/ios-smoke" "$here/ios/main.swift" "$ios/ArScene.swift" "$ios/ArSpatialAudio.swift" "$ios/ArWorldStore.swift" "$ios/ArPhysics.swift" 2>&1 | tail -30
dev=$(xcrun simctl list devices available | grep -F "utopia-na-smoke (" | grep -Eo '[0-9A-F-]{36}' | head -1 || true)
if [ -z "$dev" ]; then
  rt=$(xcrun simctl list runtimes available | grep -Eo 'com\.apple\.CoreSimulator\.SimRuntime\.iOS[-0-9]+' | tail -1)
  dev=$(xcrun simctl create utopia-na-smoke "iPhone 17 Pro" "$rt")
fi
booted=""; xcrun simctl list devices | grep -F "$dev" | grep -q Booted || { xcrun simctl boot "$dev"; booted=1; xcrun simctl bootstatus "$dev" -b > /dev/null; }
trap '[ -n "$booted" ] && xcrun simctl shutdown "$dev"' EXIT
set +e; xcrun simctl spawn "$dev" "$dd/ios-smoke" "$here/scene.fixture.json" 2>&1 | tee "$out"; code=${PIPESTATUS[0]}
exit "$code"
