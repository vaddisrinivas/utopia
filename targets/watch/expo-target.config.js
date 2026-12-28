// The Apple Watch companion (docs/decisions/0033-watch-companions.md), added to the Xcode project at prebuild by @bacons/apple-targets.
// Its bundle id is the phone app's plus .watchkitapp, so a fork's brand.json carries through.
// The runtime bundle and the bundled apps are generated here, at prebuild, so plain xcodebuild and EAS find them (ADR 0074); they are not committed.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
// the node running this config, not whatever `node` is first on Xcode's PATH (the build phase can find an old one)
execFileSync(process.execPath, ["scripts/watch-bundle.mjs"], { cwd: root, stdio: "inherit" });
execFileSync(process.execPath, [require.resolve("tsx/cli"), "scripts/watch-apps.ts", "habits", "todo-daily-focus"], { cwd: root, stdio: "inherit" });

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: "watch",
  name: "UtopiaWatch",
  displayName: "Utopia",
  bundleIdentifier: ".watchkitapp",
  icon: path.relative(__dirname, path.resolve(root, config.icon)), // the phone app's own, so a fork's too; the plugin makes the AppIcon Xcode wants of it
  deploymentTarget: "10.0",
  frameworks: ["SwiftUI", "WatchKit", "WatchConnectivity", "CoreMotion", "HealthKit", "WidgetKit", "UserNotifications", "CoreLocation", "MapKit", "Charts", "CryptoKit"],
  // the App Group is the complication's way to the glance this app keeps (targets/watch-widget)
  entitlements: { "com.apple.developer.healthkit": true, "com.apple.security.application-groups": [`group.${config.ios.bundleIdentifier}`] },
});
