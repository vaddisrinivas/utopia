#!/bin/bash
# What a release must not carry: scripts/scan-release.sh <file-or-dir>...  Exits 1 on any finding, so a release job that runs it fails.
# Looks in: a directory (the web build), an .apk/.aab/.zip, a .tar.gz, a .dmg (macOS only: mounted read-only).
# Fails on: source maps (*.map, sourceMappingURL), signing keys and secrets files (*.jks *.keystore *.p12 .utopia-key .env*, PEM private keys),
# and an APK that says application-debuggable (read with aapt2 from the Android SDK, which every GitHub Linux runner has).
set -u
bad=0
fail() { echo "::error::$1"; bad=1; }
scan_tree() { # <dir> <label>
  local d=$1 l=$2
  while IFS= read -r f; do fail "$l: source map $f"; done < <(find "$d" -type f -name '*.map')
  while IFS= read -r f; do fail "$l: key or secrets file $f"; done < <(find "$d" -type f \( -name '*.jks' -o -name '*.keystore' -o -name '*.p12' -o -name '.utopia-key' -o -name '.env' -o -name '.env.*' -o -name 'agent.env' \))
  while IFS= read -r f; do tail -c 400 "$f" | grep -Eq '^//[#@] ?sourceMappingURL=' && fail "$l: sourceMappingURL at the end of $f"; done < <(find "$d" -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.css' \))
  while IFS= read -r f; do fail "$l: a private key in $f"; done < <(grep -rIl -E -e '^-----BEGIN ([A-Z]+ )?PRIVATE KEY-----$' "$d" 2>/dev/null)
}
aapt2() { local a; a=$(ls "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/nonexistent}}"/build-tools/*/aapt2 2>/dev/null | tail -1); [ -n "$a" ] && echo "$a"; }
for item in "$@"; do
  tmp=$(mktemp -d)
  if [ -d "$item" ]; then scan_tree "$item" "$item"; rm -rf "$tmp"; continue; fi
  case "$item" in
    *.apk|*.aab|*.zip) unzip -q "$item" -d "$tmp" || fail "$item: not a zip"; scan_tree "$tmp" "$item"
      if [[ "$item" == *.apk ]]; then
        A=$(aapt2) || { fail "$item: aapt2 not found (set ANDROID_HOME), cannot check debuggable"; rm -rf "$tmp"; continue; }
        "$A" dump badging "$item" | grep -q 'application-debuggable' && fail "$item: the APK is debuggable"
      fi ;;
    *.tar.gz|*.tgz) tar -xzf "$item" -C "$tmp" && scan_tree "$tmp" "$item" ;;
    *.dmg) if command -v hdiutil >/dev/null; then
        hdiutil attach -readonly -nobrowse -mountpoint "$tmp/m" "$item" >/dev/null && { scan_tree "$tmp/m" "$item"; hdiutil detach -quiet "$tmp/m"; }
      else echo "skip $item: a .dmg is scanned on macOS only"; fi ;;
    *) echo "skip $item" ;;
  esac
  rm -rf "$tmp"
done
[ "$bad" = 0 ] && echo "release scan: clean"
exit "$bad"
