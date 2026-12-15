// The watch face complication (docs/decisions/0033-watch-companions.md): WidgetKit accessory families that show the glance's one number. It reads the
// glance the watch app kept in the App Group the phone app's id names, the same as plugins/wear's complication reads its own copy.
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: "watch-widget",
  name: "UtopiaWatchGlance",
  bundleIdentifier: ".watchkitapp.glance", // inside the watch app's id, which the shared App Group name is read from
  displayName: "Utopia",
  deploymentTarget: "10.0",
  frameworks: ["SwiftUI", "WidgetKit", "AppIntents"],
  entitlements: { "com.apple.security.application-groups": [`group.${config.ios.bundleIdentifier}`] },
});
