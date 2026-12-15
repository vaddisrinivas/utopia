#!/bin/bash
# What a release must not carry: scripts/scan-release.sh <file-or-dir>...  Exits 1 on any finding, so a release job that runs it fails.
# Looks in: a directory (the web build), an .apk/.aab/.ipa/.zip, a .tar.gz, a .dmg (macOS only: mounted read-only).
# Fails on: source maps (*.map, sourceMappingURL in JS or CSS), signing keys and secrets files (*.jks *.keystore *.p12 .utopia-key .env*, PEM private keys
# anywhere in a text file, JS strings included), and an APK that says application-debuggable (read with aapt2 from the Android SDK, which every GitHub Linux runner has).
# Fails closed: no arguments, a missing path, an archive that will not open, a kind it cannot scan, or a tool it needs that is absent is a failure, never "clean".
set -u
bad=0
fail() { echo "::error::$1"; bad=1; }
scan_tree() { # <dir> <label>
  local d=$1 l=$2 f
  [ -d "$d" ] || { fail "$l: nothing to scan at $d"; return; }
  while IFS= read -r f; do fail "$l: source map $f"; done < <(find "$d" -type f -name '*.map')
  while IFS= read -r f; do fail "$l: key or secrets file $f"; done < <(find "$d" -type f \( -name '*.jks' -o -name '*.keystore' -o -name '*.p12' -o -name '.utopia-key' -o -name '.env' -o -name '.env.*' -o -name 'agent.env' \))
  # a JS comment (//# or //@) or a CSS one (/*# */) at the end of the file
  while IFS= read -r f; do tail -c 400 "$f" | grep -Eq '(//|/\*)[#@] ?sourceMappingURL=' && fail "$l: sourceMappingURL at the end of $f"; done < <(find "$d" -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.css' \))
  # a PEM header anywhere in a text file: in a JS bundle it sits inside a string, mid-line, with \n escapes
  # a key listed in scripts/scan-allow.txt (a tool's published sample input, by the sha256 of its base64) is not a finding; any other is
  local keys; keys=$(grep -rIl -E -e '-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY-----' "$d" | tr '\n' '\0' | xargs -0 -r python3 -I "$(dirname "$0")/lib/pem-keys.py" "$(dirname "$0")/scan-allow.txt" 2>&1) || fail "$l: a private key in ${keys:-a file it could not read}"
}
aapt2() { local a; a=$(ls "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/nonexistent}}"/build-tools/*/aapt2 2>/dev/null | tail -1); [ -n "$a" ] && echo "$a"; }
[ "$#" -gt 0 ] || fail "no files given: nothing was scanned"
for item in "$@"; do
  [ -e "$item" ] || { fail "$item: does not exist"; continue; }
  tmp=$(mktemp -d)
  if [ -d "$item" ]; then scan_tree "$item" "$item"; rm -rf "$tmp"; continue; fi
  case "$item" in
    # unzip -B: names differing only in case (R8 resources) are kept apart on macOS, not asked about
    *.apk|*.aab|*.ipa|*.zip) if unzip -qB "$item" -d "$tmp"; then scan_tree "$tmp" "$item"; else fail "$item: not a readable zip"; fi
      if [[ "$item" == *.apk ]]; then
        if A=$(aapt2); then
          if out=$("$A" dump badging "$item"); then echo "$out" | grep -q 'application-debuggable' && fail "$item: the APK is debuggable"
          else fail "$item: aapt2 could not read it"; fi
        else fail "$item: aapt2 not found (set ANDROID_HOME), cannot check debuggable"; fi
      fi ;;
    *.tar.gz|*.tgz) if tar -xzf "$item" -C "$tmp"; then scan_tree "$tmp" "$item"; else fail "$item: not a readable tarball"; fi ;;
    *.dmg) if command -v hdiutil >/dev/null; then
        if hdiutil attach -readonly -nobrowse -mountpoint "$tmp/m" "$item" >/dev/null; then scan_tree "$tmp/m" "$item"; hdiutil detach -quiet "$tmp/m"; else fail "$item: could not mount"; fi
      else fail "$item: a .dmg is scanned on macOS only"; fi ;;
    *) fail "$item: a kind this scan cannot read" ;;
  esac
  rm -rf "$tmp"
done
[ "$bad" = 0 ] && echo "release scan: clean"
exit "$bad"
