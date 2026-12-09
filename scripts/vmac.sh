#!/bin/sh
# The Mac app on a screen nobody looks at, for checks while someone uses this Mac: nothing opens on their display or takes focus.
#   scripts/vmac.sh start   virtual display (scripts/vdisplay.swift) + cua-driver daemon + a check copy of dist-mac/Utopia.app on it (HOSTED=<url> points its hosted-build address elsewhere; the log is $TMPDIR/utopia-vmac/app.log)
#   scripts/vmac.sh shot F  the copy's window → F (png)
#   scripts/vmac.sh stop    quit the copy, forget it (LaunchServices, its WebKit data), remove the display
# Drive it with cua-driver by pid, accessibility first: `cua-driver call get_window_state '{"pid":P,"window_id":W}'`, then
# `cua-driver call click '{"pid":P,"window_id":W,"element_token":"…"}'` (AXPress; posted mouse clicks don't reach a background web view).
# The copy is dev.utopia.mac.vcheck with no link or file types, so it never becomes the handler for utopia:// or .utopia.json,
# and keeps its own data apart from an installed Utopia. Build dist-mac first (SKIP_WEB=1 scripts/mac.sh reuses dist).
set -eu
cd "$(dirname "$0")/.."
DIR="$(cd "${TMPDIR:-/tmp}" && pwd -P)/utopia-vmac" ID="$(node -p "require('./brand.json').macId").vcheck"
APP="$DIR/UtopiaCheck.app"
mkdir -p "$DIR"
front() { lsappinfo info -only name "$(lsappinfo front)" | head -1; }

case "${1:-start}" in
start)
  [ -x "$DIR/vdisplay" ] || swiftc -O -import-objc-header scripts/vdisplay.h scripts/vdisplay.swift -o "$DIR/vdisplay"
  if ! pgrep -f "$DIR/vdisplay" >/dev/null; then
    rm -f "$DIR/display"; nohup "$DIR/vdisplay" 1440x900 "$DIR/display" >"$DIR/vdisplay.log" 2>&1 &
    i=0; until [ -s "$DIR/display" ] || [ $i -ge 10 ]; do sleep 1; i=$((i + 1)); done
  fi
  SCREEN=$(cat "$DIR/display")
  # Through LaunchServices with -g: started from a shell the daemon comes to the front once.
  cua-driver status >/dev/null 2>&1 || { open -g -a CuaDriver --args serve; sleep 2; }
  rm -rf "$APP" && cp -R "dist-mac/$(node -p "require('./brand.json').name").app" "$APP"
  for k in CFBundleURLTypes CFBundleDocumentTypes UTExportedTypeDeclarations; do /usr/libexec/PlistBuddy -c "Delete :$k" "$APP/Contents/Info.plist" 2>/dev/null || true; done
  /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $ID" "$APP/Contents/Info.plist"
  codesign -f -s - "$APP" 2>/dev/null
  pkill -f "$APP/Contents/MacOS/Utopia" 2>/dev/null || true
  # a rebuilt ad-hoc copy can't read the WebCrypto key an older one stored in the login keychain (a keychain prompt, maybe on your screen): drop it, the copy makes its own
  security delete-generic-password -a "com.apple.WebKit.WebCrypto.master+$ID" >/dev/null 2>&1 || true
  was=$(front); open -g -n --stdout "$DIR/app.log" --stderr "$DIR/app.log" "$APP" --args --screen "$SCREEN" ${HOSTED:+--hosted "$HOSTED"}; sleep 3
  PID=$(pgrep -f "$APP/Contents/MacOS/Utopia" | head -1)
  WIN=$(cua-driver call list_windows '{}' | python3 -c "import sys,json; d=json.load(sys.stdin); w=d.get('windows',d) if isinstance(d,dict) else d; print(next(x['window_id'] for x in w if x.get('pid')==$PID and x.get('is_on_screen')))")
  echo "$PID $WIN" >"$DIR/app"
  [ "$(front)" = "$was" ] || echo "warning: focus moved to $(front)" >&2
  echo "screen $SCREEN pid $PID window $WIN";;
shot) screencapture -x -o -l "$(cut -d' ' -f2 "$DIR/app")" "${2:?file}";;
stop)
  pkill -f "$APP/Contents/MacOS/Utopia" 2>/dev/null || true
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$APP" 2>/dev/null || true
  rm -rf "$APP" "$DIR/app" "$HOME/Library/WebKit/$ID" "$HOME/Library/Caches/$ID" "$HOME/Library/HTTPStorages/$ID" "$HOME/Library/Saved Application State/$ID.savedState"
  pkill -f "$DIR/vdisplay" 2>/dev/null || true
  echo stopped;;
esac
