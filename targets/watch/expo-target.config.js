// The Apple Watch companion (docs/decisions/0033-watch-companions.md), added to the Xcode project at prebuild by @bacons/apple-targets.
// Its bundle id is the phone app's plus .watchkitapp, so a fork's brand.json carries through.
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: "watch",
  name: "UtopiaWatch",
  displayName: "Utopia",
  bundleIdentifier: ".watchkitapp",
  deploymentTarget: "10.0",
  frameworks: ["SwiftUI", "WatchKit", "WatchConnectivity", "CoreMotion", "HealthKit", "WidgetKit", "UserNotifications", "CoreLocation", "MapKit", "Charts", "CryptoKit"],
  // the App Group is the complication's way to the glance this app keeps (targets/watch-widget)
  entitlements: { "com.apple.developer.healthkit": true, "com.apple.security.application-groups": [`group.${config.ios.bundleIdentifier}`] },
});
