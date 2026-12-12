// ViroReact declares the camera as a required feature; AR is one optional block, so a TV or a tablet with no camera must still install Utopia.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = (config) => withAndroidManifest(config, (c) => {
  for (const f of c.modResults.manifest["uses-feature"] ?? []) if (f.$["android:name"] === "android.hardware.camera") f.$["android:required"] = "false";
  return c;
});
