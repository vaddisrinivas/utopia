// A tag holding utopia://run/… opens Utopia on Android. Written here because Expo's `android.intentFilters` puts "android.intent.action." and
// "android.intent.category." in front of every name, and Android delivers a tag only to the exact android.nfc.action.NDEF_DISCOVERED.
const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

const NDEF = "android.nfc.action.NDEF_DISCOVERED";
const named = (name) => [{ $: { "android:name": name } }];
function nfcFilter(manifest, scheme) {
  const main = manifest.manifest.application[0].activity.find((a) => a.$["android:name"] === ".MainActivity");
  main["intent-filter"] = [
    ...(main["intent-filter"] ?? []).filter((f) => !f.action?.some((a) => a.$["android:name"] === NDEF)),
    { action: named(NDEF), category: named("android.intent.category.DEFAULT"), data: [{ $: { "android:scheme": scheme, "android:host": "run" } }] },
  ];
  return manifest;
}

module.exports = (config) => withAndroidManifest(config, (c) => {
  AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
  nfcFilter(c.modResults, [config.scheme].flat()[0]);
  return c;
});
module.exports.nfcFilter = nfcFilter;
