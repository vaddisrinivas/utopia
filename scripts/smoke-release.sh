#!/bin/bash
# A smoke test per release artifact, after it is built and before it is published:
#   scripts/smoke-release.sh apk <file> <version> <package id>   it parses, is the right app and version, verifies under signature scheme v2 or v3, and has the signer ANDROID_CERT_SHA256 names, when set
#   scripts/smoke-release.sh aab <file>                          it is an intact bundle with a manifest
#   scripts/smoke-release.sh dmg <file> <version>                it mounts; the app inside is the right version, a Mach-O binary, and its signature verifies
#   scripts/smoke-release.sh site <url>                          the live site answers, serves the service worker and a tool pack index
#     env SMOKE_ORIGIN_HOST/SMOKE_ORIGIN_IP[S] (skip the Cloudflare edge), SMOKE_HEADER (optional skip-rule header), SMOKE_WAIT (retry seconds)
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
    if [ -n "${ANDROID_CERT_SHA256:-}" ]; then # installed phones update only from the same key; the value is app links' (keytool's AA:BB, a list)
      got=$("$S" verify --print-certs "$f" | sed -n 's/.*certificate SHA-256 digest: //p' | head -1)
      [ -n "$got" ] && printf '%s\n' "$ANDROID_CERT_SHA256" | tr -d : | tr 'A-F, ' 'a-f\n\n' | grep -qxF "$got" || fail "$f is signed with another key than ANDROID_CERT_SHA256 names: no installed phone could update to it"
    fi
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
    # SMOKE_ORIGIN_IP: connect to the host's own origin (GitHub Pages) instead of the Cloudflare edge, same Host and cert, so bot rules never see us.
    # SMOKE_HEADER: optional "Name: value" (the owner's Cloudflare skip-rule secret), used when no origin IP is set.
    u=${2%/}; h=${u#*://}; h=${h%%/*}; port=443; case "$u" in http://*) port=80 ;; esac
    case "$h" in *:*) port=${h##*:}; h=${h%%:*} ;; esac
    B=(--max-time 30 --connect-timeout "${SMOKE_CONNECT_TIMEOUT:-10}" -sS)
    # candidates: SMOKE_ORIGIN_IP (override), else SMOKE_ORIGIN_IPS, else the A records of SMOKE_ORIGIN_HOST (<owner>.github.io); the first that answers 200 wins
    IPS=${SMOKE_ORIGIN_IP:-${SMOKE_ORIGIN_IPS:-}}
    if [ -z "$IPS" ] && [ -n "${SMOKE_ORIGIN_HOST:-}" ]; then
      IPS=$( (getent ahostsv4 "$SMOKE_ORIGIN_HOST" 2>/dev/null | awk '{print $1}' || true; dig +short A "$SMOKE_ORIGIN_HOST" 2>/dev/null || true) | grep -E '^[0-9.]+$' | sort -u | tr '\n' ' ')
      [ -n "$IPS" ] || fail "cannot resolve $SMOKE_ORIGIN_HOST (a DNS problem, not bot protection)"
    fi
    if [ -n "$IPS" ]; then
      pick=""; for ip in $IPS; do
        [ "$(curl "${B[@]}" --resolve "$h:$port:$ip" -o /dev/null -w '%{http_code}' "$u/" 2>/dev/null)" = 200 ] && { pick=$ip; break; }
        echo "smoke: origin $ip did not answer 200, trying the next"
      done
      [ -n "$pick" ] || pick=${IPS%% *} # none answered: keep the first so the retry loop below reports the real status
      B+=(--resolve "$h:$port:$pick")
    fi
    [ -z "${SMOKE_HEADER:-}" ] || B+=(-H "$SMOKE_HEADER")
    get() { # sets $code; on 403 from Cloudflare says so, apart from a real outage
      code=$(curl "${B[@]}" -o /dev/null -w '%{http_code}' -D "${TMPDIR:-/tmp}/smoke-h.$$" "$1") || code=000
      if [ "$code" = 403 ] && grep -qi '^server: cloudflare' "${TMPDIR:-/tmp}/smoke-h.$$"; then
        rm -f "${TMPDIR:-/tmp}/smoke-h.$$"; fail "$1 answered 403 from Cloudflare: bot protection blocking the runner, NOT an outage. Set SMOKE_ORIGIN_IP or add a skip rule + SMOKE_HEADER (docs/maintainer/release.md 'Smoke and Cloudflare')"
      fi
      rm -f "${TMPDIR:-/tmp}/smoke-h.$$"; }
    for i in 1 2 3 4 5 6; do get "$u/"; c=$code; [ "$c" = 200 ] && break; [ "$i" = 6 ] && fail "$u/ does not answer (HTTP $c: a real failure)"; sleep "${SMOKE_WAIT:-20}"; done
    get "$u/sw.js"; c=$code; [ "$c" = 200 ] || fail "$u/sw.js is missing (HTTP $c)"
    idx=$(curl -f "${B[@]}" "$u/toolpack/index.json") || fail "$u/toolpack/index.json is missing"
    case "$idx" in *'"families"'*) ;; *) fail "$u/toolpack/index.json is not an index" ;; esac
    echo "smoke: $u answers" ;;
  *) echo "usage: smoke-release.sh apk|aab|dmg|site ..." >&2; exit 2 ;;
esac
