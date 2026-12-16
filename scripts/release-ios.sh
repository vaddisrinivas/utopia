#!/bin/sh
# A store-ready iOS build, made on this machine (never EAS, never uploaded) → dist-native/ios/Utopia.xcarchive, and Utopia.ipa when signed
# Signed when this is set (empty by default; see README "Store-ready builds"):
#   APPLE_TEAM_ID   your 10-character team id (a paid Apple Developer Program team; Xcode must be signed in to it)
#   IOS_EXPORT      the export method: app-store-connect (default), release-testing (ad hoc) or debugging
# Without a team: an unsigned archive and Utopia-unsigned.ipa, which SideStore, AltStore or Sideloadly install with a free Apple ID.
# Bump ios.buildNumber in app.json before each upload: App Store Connect refuses a number it has seen.
set -eu
# CocoaPods and xcodebuild abort on "invalid byte sequence" / Unicode errors under a non-UTF-8 locale (cron, ssh, CI)
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
cd "$(dirname "$0")/.."
OUT=dist-native/ios
[ -d ios ] || npx expo prebuild -p ios --no-install
(cd ios && pod install)  # always: a new Swift file in a local module joins the Pods project only at install
WS=$(ls -d ios/*.xcworkspace | head -1)
SCHEME=${IOS_SCHEME:-$(basename "$WS" .xcworkspace)}
rm -rf "$OUT" && mkdir -p "$OUT"

if [ -z "${APPLE_TEAM_ID:-}" ]; then
  xcodebuild -workspace "$WS" -scheme "$SCHEME" -configuration Release -destination generic/platform=iOS -archivePath "$OUT/Utopia.xcarchive" archive CODE_SIGNING_ALLOWED=NO
  # An unsigned .ipa: SideStore, AltStore or Sideloadly sign it on install with a free Apple ID (no developer account; it lasts 7 days, they refresh it)
  rm -rf "$OUT/Payload" && mkdir "$OUT/Payload" && cp -R "$OUT"/Utopia.xcarchive/Products/Applications/*.app "$OUT/Payload/"
  (cd "$OUT" && zip -qry Utopia-unsigned.ipa Payload) && rm -rf "$OUT/Payload"
  echo "$OUT/Utopia-unsigned.ipa (unsigned: install with SideStore, AltStore or Sideloadly; set APPLE_TEAM_ID for a store build)"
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
