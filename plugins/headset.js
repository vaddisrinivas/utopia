// Headsets (ADR 0056), at prebuild. The Android app runs as a window on Android XR (Galaxy XR), Meta Horizon OS (Quest) and other Android headsets: it needs no 6DoF headset hardware and
// no OpenXR, so those features are declared not required (Play and the Horizon Store keep it listed), Quest is told which models it is built for, and the main window opens landscape-sized
// instead of a phone's portrait strip. iOS needs nothing: Apple Vision Pro runs the iPad build ("Designed for iPad") because `ios.supportsTablet` is on; nothing here changes that.
const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

const FEATURES = { "android.software.xr.api.spatial": false, "android.hardware.vr.headtracking": false };
const QUEST = "quest2|questpro|quest3|quest3s"; // developers.meta.com/horizon/resources/publish-mobile-manifest
const PANEL = { "android:defaultWidth": "1024dp", "android:defaultHeight": "640dp" }; // Meta's own example for a panel app; freeform windows on tablets and desktops use it too

/** The manifest for a headset: edited in place (a test reads it too). */
const headsetManifest = (modResults) => {
  const m = modResults.manifest, app = m.application[0], feats = (m["uses-feature"] ??= []);
  for (const [name, required] of Object.entries(FEATURES)) {
    const have = feats.find((f) => f.$["android:name"] === name);
    if (have) have.$["android:required"] = String(required);
    else feats.push({ $: { "android:name": name, "android:required": String(required) } });
  }
  const meta = (app["meta-data"] ??= []).filter((d) => d.$["android:name"] !== "com.oculus.supportedDevices");
  meta.push({ $: { "android:name": "com.oculus.supportedDevices", "android:value": QUEST } });
  app["meta-data"] = meta;
  const main = AndroidConfig.Manifest.getMainActivityOrThrow(modResults);
  main.layout = [{ $: { ...PANEL } }];
  return modResults;
};

module.exports = (config) => withAndroidManifest(config, (c) => ((c.modResults = headsetManifest(c.modResults)), c));
module.exports.headsetManifest = headsetManifest;
