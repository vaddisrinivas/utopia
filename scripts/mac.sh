#!/bin/sh
# Builds Utopia for Mac (desktop/mac/main.swift around the web build) → dist-mac/Utopia.dmg
# Needs Xcode command line tools. Ad-hoc signed: first open with right-click → Open.
set -eu
cd "$(dirname "$0")/.."
OUT=dist-mac
APP="$OUT/Utopia.app"
VERSION=$(node -p "require('./app.json').expo.version")

[ "${SKIP_WEB:-}" = 1 ] || npx expo export -p web
rm -rf "$OUT" && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp -R dist "$APP/Contents/Resources/web"

swiftc -O desktop/mac/main.swift -o "$APP/Contents/MacOS/Utopia" -framework Cocoa -framework WebKit -target "$(uname -m)-apple-macos12"

ICONSET="$OUT/Utopia.iconset" && mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s assets/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) assets/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/Utopia.icns" && rm -rf "$ICONSET"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Utopia</string>
  <key>CFBundleDisplayName</key><string>Utopia</string>
  <key>CFBundleIdentifier</key><string>dev.utopia.mac</string>
  <key>CFBundleExecutable</key><string>Utopia</string>
  <key>CFBundleIconFile</key><string>Utopia</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
</dict></plist>
EOF

codesign --force --deep -s - "$APP"
STAGE="$OUT/stage" && mkdir -p "$STAGE" && cp -R "$APP" "$STAGE/" && ln -s /Applications "$STAGE/Applications"
hdiutil create -volname Utopia -srcfolder "$STAGE" -ov -format UDZO "$OUT/Utopia.dmg" >/dev/null && rm -rf "$STAGE"
echo "$OUT/Utopia.dmg ($(du -h "$OUT/Utopia.dmg" | cut -f1))"
