#!/usr/bin/env bash
# Vendors quickjs-ng (MIT) at modules/utopia-sandbox/vendor/QUICKJS_NG_REF into vendor/quickjs-ng. Interpreter only; run by the native lane before a build.
set -euo pipefail
d="$(cd "$(dirname "$0")/../modules/utopia-sandbox/vendor" && pwd)"; ref="$(cat "$d/QUICKJS_NG_REF")"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
git clone --depth 1 --branch "$ref" https://github.com/quickjs-ng/quickjs "$tmp/q"
rm -rf "$d/quickjs-ng"; mkdir -p "$d/quickjs-ng"; cp "$tmp"/q/*.c "$tmp"/q/*.h "$tmp/q/LICENSE" "$d/quickjs-ng/"
echo "quickjs-ng $ref vendored"
