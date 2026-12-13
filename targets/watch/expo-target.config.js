// The Apple Watch companion (docs/decisions/0033-watch-companions.md), added to the Xcode project at prebuild by @bacons/apple-targets.
// Its bundle id is the phone app's plus .watchkitapp, so a fork's brand.json carries through.
/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: "watch",
  name: "UtopiaWatch",
  displayName: "Utopia",
  bundleIdentifier: ".watchkitapp",
  deploymentTarget: "10.0",
  frameworks: ["SwiftUI", "WatchKit", "WatchConnectivity", "CoreMotion", "HealthKit"],
  entitlements: { "com.apple.developer.healthkit": true },
};
