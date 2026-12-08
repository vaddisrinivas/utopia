#!/bin/sh
# A store-ready iOS build, made on this machine (never EAS, never uploaded) → dist-native/ios/Utopia.xcarchive, and Utopia.ipa when signed
# Signed when this is set (empty by default; see README "Store-ready builds"):
#   APPLE_TEAM_ID   your 10-character team id (a paid Apple Developer Program team; Xcode must be signed in to it)
#   IOS_EXPORT      the export method: app-store-connect (default), release-testing (ad hoc) or debugging
# Without a team it makes an unsigned archive only, to check that the release build compiles.
# Bump ios.buildNumber in app.json before each upload: App Store Connect refuses a number it has seen.
set -eu
cd "$(dirname "$0")/.."
OUT=dist-native/ios
[ -d ios ] || npx expo prebuild -p ios --no-install
[ -d ios/Pods ] || (cd ios && pod install)
WS=$(ls -d ios/*.xcworkspace | head -1)
SCHEME=${IOS_SCHEME:-$(basename "$WS" .xcworkspace)}
rm -rf "$OUT" && mkdir -p "$OUT"

if [ -z "${APPLE_TEAM_ID:-}" ]; then
  xcodebuild -workspace "$WS" -scheme "$SCHEME" -configuration Release -destination generic/platform=iOS -archivePath "$OUT/Utopia.xcarchive" archive CODE_SIGNING_ALLOWED=NO
  echo "$OUT/Utopia.xcarchive (unsigned: set APPLE_TEAM_ID for an .ipa)"
  exit 0
fi

xcodebuild -workspace "$WS" -scheme "$SCHEME" -configuration Release -destination generic/platform=iOS -archivePath "$OUT/Utopia.xcarchive" \
  -allowProvisioningUpdates archive DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Automatic
# destination export: write the .ipa here; uploading stays a separate, manual step (Transporter or Xcode's Organizer)
cat > "$OUT/ExportOptions.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>${IOS_EXPORT:-app-store-connect}</string>
  <key>destination</key><string>export</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>signingStyle</key><string>automatic</string>
  <key>uploadSymbols</key><true/>
</dict></plist>
EOF
xcodebuild -exportArchive -archivePath "$OUT/Utopia.xcarchive" -exportOptionsPlist "$OUT/ExportOptions.plist" -exportPath "$OUT" -allowProvisioningUpdates
mv "$OUT/$SCHEME.ipa" "$OUT/Utopia.ipa" 2>/dev/null || true
echo "$OUT/Utopia.ipa (team $APPLE_TEAM_ID, ${IOS_EXPORT:-app-store-connect})"
