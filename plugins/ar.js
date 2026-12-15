// Augmented reality (modules/utopia-ar), at prebuild: Android keeps ARCore "optional" so the app installs on phones without it (the AR button hides there), and declares the AR camera feature as not required.
// iOS needs nothing extra: ARKit is in the system, and the camera words come from expo-image-picker's cameraPermission.
const { withAndroidManifest } = require("expo/config-plugins");

module.exports = (config) => withAndroidManifest(config, (c) => {
  const m = c.modResults.manifest, app = m.application[0];
  const features = (m["uses-feature"] ??= []);
  if (!features.some((f) => f.$["android:name"] === "android.hardware.camera.ar")) features.push({ $: { "android:name": "android.hardware.camera.ar", "android:required": "false" } });
  const meta = (app["meta-data"] ??= []).filter((d) => d.$["android:name"] !== "com.google.ar.core");
  meta.push({ $: { "android:name": "com.google.ar.core", "android:value": "optional", "tools:replace": "android:value" } });
  app["meta-data"] = meta;
  m.$["xmlns:tools"] ??= "http://schemas.android.com/tools";
  return c;
});
