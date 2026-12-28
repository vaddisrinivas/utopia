#!/bin/sh
# T12 · A tiny Mac app per child app: opens the installed Utopia straight into one app, in solo mode, sharing Utopia's data.
#   scripts/mac-child.sh "<App name>" <app-id> [icon.png] [out-dir]
# Writes "<out-dir>/<App name>.app" (default ~/Applications). Double-clicking it runs `open "utopia://app/<id>?solo=1"`,
# which the installed Utopia Mac app (scripts/mac.sh) handles and routes to /app/<id>. Needs Utopia.app installed.
# Icon: a .png (1024px square is ideal) becomes the Dock icon; without one it uses Utopia's own icon (assets/icon.png).
# This makes a launcher only; it installs nothing and holds no data. Remove it by dragging the .app to the Trash.
set -eu
NAME=${1:?App name}
ID=${2:?app id (utopia package id)}
cd "$(dirname "$0")/.."
ICON=${3:-assets/icon.png}
OUTDIR=${4:-"$HOME/Applications"}
BUNDLE="$(node -p "require('./brand.json').macId.replace(/\\.[^.]+$/, '')").child.$(printf '%s' "$ID" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]\{1,\}/-/g; s/^-//; s/-$//')"
URL="$(node -p "require('./brand.json').scheme")://app/$ID?solo=1"
APP="$OUTDIR/$NAME.app"

mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cat > "$APP/Contents/MacOS/run" <<EOF
#!/bin/sh
exec open "$URL"
EOF
chmod +x "$APP/Contents/MacOS/run"

if command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1 && [ -f "$ICON" ]; then
  SET=$(mktemp -d)/icon.iconset && mkdir -p "$SET"
  for z in 16 32 128 256 512; do
    sips -z $z $z "$ICON" --out "$SET/icon_${z}x${z}.png" >/dev/null
    sips -z $((z * 2)) $((z * 2)) "$ICON" --out "$SET/icon_${z}x${z}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$APP/Contents/Resources/icon.icns" && rm -rf "$(dirname "$SET")"
fi

XNAME=$(printf '%s' "$NAME" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')
cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$XNAME</string>
  <key>CFBundleDisplayName</key><string>$XNAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE</string>
  <key>CFBundleExecutable</key><string>run</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSUIElement</key><false/>
</dict></plist>
EOF

codesign --force --deep -s - "$APP" 2>/dev/null || true # ad-hoc; first open may need right-click → Open
touch "$APP" # nudge Launch Services to re-read the icon and name
echo "$APP  →  $URL"
