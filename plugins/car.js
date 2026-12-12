// Cars (ADR 0035; docs/guide/cars.md), at prebuild. Android: Utopia as a parked app, which Android Auto (Android 15+) and Android Automotive run only while the
// car is still: the game category, the car launcher on the main screen, and the features a car lacks (a camera, portrait or landscape only) marked not
// required so a car may install it. The system's own driving block stays on: nothing here is marked distraction-optimized (the Car App screens aside, which
// modules/utopia-voice declares). Media, messaging and places need nothing here: that service and its notification are in the module.
// iOS: CarPlay (plugins/car/UtopiaCarPlay.swift): a scene for CarPlay's screen, beside the phone's. Its entitlement is Apple's to grant, per kind, so it is
// added only when UTOPIA_CARPLAY names the kind (audio, communication); the simulator runs with it without Apple's say-so, and a build without it still runs.
const { AndroidConfig, IOSConfig, withAndroidManifest, withEntitlementsPlist, withInfoPlist, withXcodeProject } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const SWIFT = "UtopiaCarPlay.swift", SRC = require.resolve(`./car/${SWIFT}`), KIND = process.env.UTOPIA_CARPLAY;

const FEATURES = { "android.hardware.type.automotive": false, "android.hardware.wifi": false, "android.hardware.camera": false, "android.hardware.screen.portrait": false, "android.hardware.screen.landscape": false, "android.hardware.gamepad": false };

/** The manifest for a car: edited in place (a test reads it too). */
const carManifest = (modResults) => {
  const m = modResults.manifest, feats = (m["uses-feature"] ??= []);
  m.application[0].$["android:appCategory"] = "game"; // Play's parked-app games (developer.android.com/training/cars/parked/games)
  for (const [name, required] of Object.entries(FEATURES)) {
    const have = feats.find((f) => f.$["android:name"] === name);
    if (have) have.$["android:required"] = String(required);
    else feats.push({ $: { "android:name": name, "android:required": String(required) } });
  }
  const main = AndroidConfig.Manifest.getMainActivityOrThrow(modResults), launcher = main["intent-filter"].find((f) => f.action?.some((a) => a.$["android:name"] === "android.intent.action.MAIN"));
  if (!launcher.category.some((x) => x.$["android:name"] === "android.intent.category.CAR_LAUNCHER")) launcher.category.push({ $: { "android:name": "android.intent.category.CAR_LAUNCHER" } });
  return modResults;
};
const android = (config) => withAndroidManifest(config, (c) => ((c.modResults = carManifest(c.modResults)), c));

const ios = (config) => {
  config = withInfoPlist(config, (c) => {
    const roles = (c.modResults.UIApplicationSceneManifest.UISceneConfigurations ??= {});
    roles.CPTemplateApplicationSceneSessionRoleApplication = [{ UISceneConfigurationName: "CarPlay", UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).CarSceneDelegate" }];
    c.modResults.UtopiaCarPlay = KIND || "audio";
    return c;
  });
  if (KIND) config = withEntitlementsPlist(config, (c) => ((c.modResults[`com.apple.developer.carplay-${KIND}`] = true), c));
  return withXcodeProject(config, (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    fs.copyFileSync(SRC, path.join(c.modRequest.platformProjectRoot, name, SWIFT));
    if (!c.modResults.hasFile(`${name}/${SWIFT}`)) IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${name}/${SWIFT}`, groupName: name, project: c.modResults });
    return c;
  });
};

module.exports = (config) => ios(android(config));
module.exports.carManifest = carManifest;
