#!/bin/sh
# Builds Utopia for Mac (desktop/mac/main.swift around the web build) → dist-mac/Utopia.dmg
# Needs Xcode command line tools. Ad-hoc signed: first open with right-click → Open.
# Store-ready (README "Store-ready builds"), only when set, empty by default:
#   MAC_SIGN_IDENTITY   a "Developer ID Application: … (TEAMID)" identity in your keychain → signed with the hardened runtime
#   MAC_NOTARY_PROFILE  a notarytool keychain profile (xcrun notarytool store-credentials) → the DMG is notarised and stapled
# `scripts/mac.sh check` runs only the bridge check (desktop/mac/check.swift).
# WEB=<built web dir> OUT=<dir> ID=<bundle id> wrap another build (scripts/devices/mac.mts: the debug build, in review/, as its own app).
#
# Manual checks after a build (the copy in dist-mac, or the installed app):
# - Camera: an app with the camera (e.g. scan a code) → Utopia asks, then macOS asks once with the words below; microphone and speech the same.
# - Location: an app that asks for your location → macOS asks; may need a private WebKit hook (not done), so note what happens.
# - A link: `open "utopia://open#z…"` (a shared app's link with https://…/open swapped for utopia://open) → Utopia's open screen.
# - A file: an app's .utopia.json or .utopia.yaml via Open With → Utopia, or dropped on its Dock icon → the open screen; nothing installs until you say so.
#   macOS types files by the last extension only, so a double-click opens the default JSON app unless Utopia is picked for it.
# - A reminder after quitting: set one a minute ahead, allow notifications at the first one, quit Utopia (⌘Q) → it still comes; clicking it opens the inbox.
# - Print: an app's print action (or ⌘P where an app offers it) → the print panel, as a sheet on the window.
# - Microphone: an app that records a voice note → Utopia asks, then macOS asks once; deny it in System Settings → Privacy → the app says so instead of hanging.
# - Drive sign-in: connect Google Drive in Settings → the sign-in opens in the browser or a sheet and comes back signed in (the native signIn op isn't in the app yet: note what happens).
# - Folder: pick a folder for an app's files, quit and relaunch → it is still picked and still lists its files (pickFolder isn't in the app yet: note what happens).
# - Menus: View → Reload (⌘R), Actual Size (⌘0), Zoom In (⌘+ and ⌘=), Zoom Out (⌘-); Window → Minimize, Zoom, Bring All to Front; Help → the README opens in the browser;
#   ⌘, opens Settings, ⌘N opens Create (not while one-app mode is on); ⌘K and ⌘1-9 still work and ⌘, in a text field opens Settings once. The app menu's top line shows the version.
# - Hosted build (desktop/mac/site.swift): online, launch → within a minute `~/Library/Application Support/<bundle id>/web` holds the hosted build and the app menu says "hosted build … from <date>"
#   after ⌘R or a relaunch. Turn Wi-Fi off and open it fresh (first ever launch, no cache): it opens from the copy inside ("built in"). With a cache, offline: it opens from the cache.
#   Delete one file in the cache's _expo folder, go offline, launch: it opens from the copy inside, not a broken page. Nothing outside the two folders runs; native ops (reminders) work either way.
# - Offline launch (the installed app): quit, Wi-Fi off, open → the app opens and apps work.
# - Child app (T12): with Utopia installed, run  scripts/mac-child.sh "Habits" habits  → ~/Applications/Habits.app opens (right-click → Open first time),
#   launches Utopia straight into Habits (solo), its own Dock icon/name while open; `open "utopia://app/habits?solo=1"` does the same.
# scripts/vmac.sh runs a check copy on a virtual display for the parts cua-driver can drive; HOSTED=http://127.0.0.1:<port>/ (a served web build) or a dead port tries the hosted build and offline.
set -eu
cd "$(dirname "$0")/.."
OUT=${OUT:-dist-mac}
# who this build is: brand.json (docs/guide/fork.md). Swift reads it as Brand.swift, made here for each build.
brand() { node -p "const b=require('./brand.json'); $1"; }
NAME=$(brand "b.name") SCHEME=$(brand "b.scheme") MACID=$(brand "b.macId") APPID=$(brand "b.id")
HOSTED=$(brand "b.domain ? 'https://'+b.domain+'/' : 'https://'+b.repo.split('/')[0].toLowerCase()+'.github.io/'+b.repo.split('/')[1]+'/'")
REPO=$(brand "'https://github.com/'+b.repo")
APP="$OUT/$NAME.app"
VERSION=$(node -p "require('./app.json').expo.version")
BRAND_SWIFT=$(mktemp -d)/Brand.swift
swift_str() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
cat > "$BRAND_SWIFT" <<EOF
import Foundation
/// Made by scripts/mac.sh from brand.json.
enum Brand {
  static let name = "$(swift_str "$NAME")"
  static let scheme = "$(swift_str "$SCHEME")"
  static let hosted = URL(string: "$(swift_str "$HOSTED")")!
  static let repo = "$(swift_str "$REPO")"
}
EOF
TARGET="$(uname -m)-apple-macos12"
# Every `enum X: MacOp` in desktop/mac/ops is an op (desktop/mac/ops/Op.swift): listed here, so adding a feature never touches main.swift or bridge.swift.
REGISTRY=$(dirname "$BRAND_SWIFT")/Registry.swift
{ echo "let macOps: [MacOp.Type] = ["; sed -n 's/^enum \([A-Za-z]*\): MacOp.*/  \1.self,/p' desktop/mac/ops/*.swift; echo "]"; } > "$REGISTRY"
OPS="$REGISTRY desktop/mac/ops/*.swift"
FRAMEWORKS="-framework Cocoa -framework WebKit -framework Network -framework CoreBluetooth -framework CoreLocation -framework Contacts -framework ContactsUI -framework EventKit -framework CoreSpotlight -framework LocalAuthentication -framework ServiceManagement -framework AVFoundation -framework IOKit -framework Security -framework UserNotifications -framework Vision -framework Photos -framework Speech -framework MediaPlayer"

# First the page ↔ app bridge: the app's page gets answers; iframes and other origins get an error and run nothing.
CHECK=$(mktemp -d)
swiftc -parse-as-library "$BRAND_SWIFT" $OPS desktop/mac/bridge.swift desktop/mac/site.swift modules/utopia-nearby/ios/Nearby.swift desktop/mac/check.swift desktop/mac/checkFolder.swift -o "$CHECK/check" $FRAMEWORKS -target "$TARGET"
"$CHECK/check" desktop/mac/shim.js
rm -rf "$CHECK"
[ "${1:-}" = check ] && exit 0

[ "${SKIP_WEB:-}" = 1 ] || [ -n "${WEB:-}" ] || { npm run -s build:editor && npx expo export -p web -c; }
rm -rf "$APP" "$OUT/Utopia.iconset" "$OUT/stage" "$OUT/$NAME.dmg" && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp -R "${WEB:-dist}" "$APP/Contents/Resources/web"
cp desktop/mac/shim.js "$APP/Contents/Resources/"
# the web build's own id (pwa.mjs), shown in the app menu beside the version
BUILD=$(sed -n 's/.*name="utopia-build" content="\([^"]*\)".*/\1/p' "$APP/Contents/Resources/web/index.html" | head -1)

swiftc -O "$BRAND_SWIFT" $OPS desktop/mac/main.swift desktop/mac/bridge.swift desktop/mac/site.swift modules/utopia-nearby/ios/Nearby.swift -o "$APP/Contents/MacOS/Utopia" $FRAMEWORKS -target "$TARGET"

ICONSET="$OUT/Utopia.iconset" && mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s assets/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) assets/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/Utopia.icns" && rm -rf "$ICONSET"

# The hosted build is taken only with a list signed by one of these keys (desktop/mac/site.swift; public halves, brand.json
# siteKeys), and none signed before this build's commit. No keys: the app serves its built-in copy only.
SITE_KEYS=$(brand "(b.siteKeys||[]).map(k=>'<string>'+k+'</string>').join('')")
SITE_FLOOR=$(($(git log -1 --format=%ct) * 1000))
cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>${ID:-$MACID}</string>
  <key>CFBundleExecutable</key><string>Utopia</string>
  <key>CFBundleIconFile</key><string>Utopia</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>UtopiaWebBuild</key><string>${BUILD:-unknown}</string>
  <key>UtopiaSiteKeys</key><array>$SITE_KEYS</array>
  <key>UtopiaSiteFloor</key><integer>$SITE_FLOOR</integer>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSCameraUsageDescription</key><string>Apps you allow can take photos and scan codes with the camera.</string>
  <key>NSMicrophoneUsageDescription</key><string>Apps you allow can record voice notes and take dictation.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Apps you allow can turn what you say into text.</string>
  <key>NSLocationUsageDescription</key><string>Apps you allow can use your location, for example to tag a place or show the weather.</string>
  <key>NSLocationWhenInUseUsageDescription</key><string>Apps you allow can use your location, for example to tag a place or show the weather.</string>
  <key>NSCalendarsUsageDescription</key><string>Apps you allow can read your calendar and add events to it.</string>
  <key>NSCalendarsFullAccessUsageDescription</key><string>Apps you allow can read your calendar and add events to it.</string>
  <key>NSPhotoLibraryAddUsageDescription</key><string>Apps you allow can save a picture you choose to your Photos.</string>
  <key>NSContactsUsageDescription</key><string>Apps you allow can read the contact you pick.</string>
  <key>NSLocalNetworkUsageDescription</key><string>Finds your other devices on this network so they sync with each other directly.</string>
  <key>NSBonjourServices</key><array><string>_utopia._tcp</string></array>
  <key>NSBluetoothAlwaysUsageDescription</key><string>Finds your other devices nearby by Bluetooth so they sync without the internet.</string>
  <key>CFBundleURLTypes</key><array><dict>
    <key>CFBundleURLName</key><string>$NAME app link</string>
    <key>CFBundleURLSchemes</key><array><string>$SCHEME</string></array>
  </dict></array>
  <key>UTExportedTypeDeclarations</key><array><dict>
    <key>UTTypeIdentifier</key><string>$APPID-file</string>
    <key>UTTypeDescription</key><string>Utopia app</string>
    <key>UTTypeConformsTo</key><array><string>public.json</string></array>
    <key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>utopia.json</string></array></dict>
  </dict><dict>
    <key>UTTypeIdentifier</key><string>$APPID-yaml</string>
    <key>UTTypeDescription</key><string>Utopia app (YAML)</string>
    <key>UTTypeConformsTo</key><array><string>public.yaml</string></array>
    <key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>utopia.yaml</string><string>utopia.yml</string></array></dict>
  </dict></array>
  <key>CFBundleDocumentTypes</key><array>
    <dict>
      <key>CFBundleTypeName</key><string>Utopia app</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Owner</string>
      <key>LSItemContentTypes</key><array><string>$APPID-file</string><string>$APPID-yaml</string></array>
    </dict>
    <dict>
      <key>CFBundleTypeName</key><string>JSON</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSHandlerRank</key><string>Alternate</string>
      <key>LSItemContentTypes</key><array><string>public.json</string></array>
    </dict>
  </array>
</dict></plist>
EOF

if [ -n "${MAC_SIGN_IDENTITY:-}" ]; then # hardened runtime; the entitlements keep the camera, microphone and location prompts working under it
  strip -x "$APP/Contents/MacOS/Utopia" # no local symbols in the shipped binary
  codesign --force --options runtime --timestamp --entitlements desktop/mac/Utopia.entitlements -s "$MAC_SIGN_IDENTITY" "$APP"
else
  codesign --force --deep -s - "$APP"
fi
STAGE="$OUT/stage" && mkdir -p "$STAGE" && cp -R "$APP" "$STAGE/" && ln -s /Applications "$STAGE/Applications"
DMG="$OUT/$NAME.dmg"
hdiutil create -volname "$NAME" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null && rm -rf "$STAGE"
if [ -n "${MAC_SIGN_IDENTITY:-}" ]; then
  codesign --force --timestamp -s "$MAC_SIGN_IDENTITY" "$DMG"
  if [ -n "${MAC_NOTARY_PROFILE:-}" ]; then # sends the DMG to Apple's notary service (not a store upload) and staples the ticket
    xcrun notarytool submit "$DMG" --keychain-profile "$MAC_NOTARY_PROFILE" --wait
    xcrun stapler staple "$DMG"
  else
    echo "signed, not notarised: set MAC_NOTARY_PROFILE to notarise"
  fi
fi
echo "$DMG ($(du -h "$DMG" | cut -f1))"
