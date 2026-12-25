// Cars (ADR 0035; docs/guide/cars.md), at prebuild. Android: features a car lacks (a camera, portrait or landscape only) are marked not required, so a car
// may install Utopia. Everything that makes the whole app run on a car's screen is left out unless the build asks with UTOPIA_CARS=1 (the Automotive
// emulator's scripts): the game category, the car launcher, the Car App Library's activity (and its library, modules/utopia-voice/android/build.gradle),
// and the two car services switched on from the start (a phone build ships them off until Settings' "Use in cars").
// iOS: CarPlay (plugins/car/UtopiaCarPlay.swift): a scene for CarPlay's screen, beside the phone's. Its entitlement is Apple's to grant, per kind, so it is
// added only when UTOPIA_CARPLAY names the kind (audio, communication); the simulator runs with it without Apple's say-so, and a build without it still runs.
const { AndroidConfig, IOSConfig, withAndroidManifest, withEntitlementsPlist, withInfoPlist, withXcodeProject } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const SWIFT = "UtopiaCarPlay.swift", SRC = require.resolve(`./car/${SWIFT}`), KIND = process.env.UTOPIA_CARPLAY, CARS = process.env.UTOPIA_CARS === "1";

const FEATURES = { "android.hardware.type.automotive": false, "android.hardware.wifi": false, "android.hardware.camera": false, "android.hardware.screen.portrait": false, "android.hardware.screen.landscape": false, "android.hardware.gamepad": false };

/** The manifest for a car: edited in place (a test reads it too). */
const carManifest = (modResults, cars = CARS) => {
  const m = modResults.manifest, feats = (m["uses-feature"] ??= []);
  for (const [name, required] of Object.entries(FEATURES)) {
    const have = feats.find((f) => f.$["android:name"] === name);
    if (have) have.$["android:required"] = String(required);
    else feats.push({ $: { "android:name": name, "android:required": String(required) } });
  }
  if (!cars) return modResults;
  const app = m.application[0];
  app.$["android:appCategory"] = "game"; // Play's parked-app games (developer.android.com/training/cars/parked/games)
  const activity = "androidx.car.app.activity.CarAppActivity";
  if (!(app.activity ??= []).some((a) => a.$["android:name"] === activity))
    app.activity.push({ $: { "android:name": activity, "android:exported": "true", "android:launchMode": "singleTask", "android:theme": "@android:style/Theme.DeviceDefault.NoActionBar" }, "meta-data": [{ $: { "android:name": "distractionOptimized", "android:value": "true" } }] });
  const services = (app.service ??= []);
  for (const name of ["expo.modules.utopiavoice.UtopiaCar", "expo.modules.utopiavoice.UtopiaMedia"]) {
    if (services.some((x) => x.$["android:name"] === name)) continue;
    m.$ = { ...m.$, "xmlns:tools": "http://schemas.android.com/tools" };
    services.push({ $: { "android:name": name, "android:enabled": "true", "tools:replace": "android:enabled" } });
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
    c.modResults.UtopiaCarPlayEntitled = !!KIND; // the module offers "Use in cars" only then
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
