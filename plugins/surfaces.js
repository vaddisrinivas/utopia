// Android TV and Wear OS (docs/guide/devices.md), at prebuild. Cars are plugins/car.js and modules/utopia-voice.
// TV: the same app in the TV launcher (a banner from the app icon) and on devices with no touch screen, camera, GPS or NFC: features
// its permissions imply are marked not required, so a TV may install it. Wear: plugins/wear becomes android/wear, a watch app with the
// phone app's id and signing key, so the two talk over the Wear Data Layer (modules/utopia-voice Glance.kt).
const { AndroidConfig, withAndroidManifest, withDangerousMod, withSettingsGradle } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const OPTIONAL = ["android.software.leanback", "android.hardware.touchscreen", "android.hardware.faketouch", "android.hardware.camera", "android.hardware.camera.autofocus",
  "android.hardware.location.gps", "android.hardware.nfc", "android.hardware.microphone", "android.hardware.sensor.stepcounter", "android.hardware.bluetooth",
  "android.hardware.bluetooth_le", "android.hardware.screen.portrait", "android.hardware.telephony"];

const tv = (config) => withAndroidManifest(config, (c) => {
  const m = c.modResults.manifest, feats = (m["uses-feature"] ??= []);
  for (const name of OPTIONAL) if (!feats.some((f) => f.$["android:name"] === name)) feats.push({ $: { "android:name": name, "android:required": "false" } });
  m.application[0].$["android:banner"] = "@drawable/tv_banner";
  const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults), launcher = main["intent-filter"].find((f) => f.action?.some((a) => a.$["android:name"] === "android.intent.action.MAIN"));
  if (!launcher.category.some((x) => x.$["android:name"] === "android.intent.category.LEANBACK_LAUNCHER")) launcher.category.push({ $: { "android:name": "android.intent.category.LEANBACK_LAUNCHER" } });
  return c;
});

// The TV launcher's 16:9 banner: the app icon's foreground on its background colour, so a fork's icon is its banner too
const banner = (bg) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by plugins/surfaces.js: the Android TV launcher banner -->
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item><shape><solid android:color="${bg}" /><size android:width="320dp" android:height="180dp" /></shape></item>
  <item android:gravity="center" android:width="180dp" android:height="180dp" android:drawable="@mipmap/ic_launcher_foreground" />
</layer-list>
`;

// A phone restored from a backup, or set up from another phone, must not show a workplace entry before Utopia has asked whether that was
// erased, and the car, the launcher and the widgets read these without JS. Only copies Utopia writes again at its next start: the
// person's data stays in the backup. Kept in it although copies: alarms (sharedpref utopia-alarms, the only record of them).
const COPIES = [["file", "voice.json"], ["file", "glance.json"], ["file", "glance.json.tmp"], ["file", "ExpoWidgets/"], ["sharedpref", "utopia-voice.xml"], ["sharedpref", "expo.modules.widgets.xml"],
  ["sharedpref", "expo.modules.notifications.SharedPreferencesNotificationsStore.xml"]];
const excluded = COPIES.map(([domain, at]) => `<exclude domain="${domain}" path="${at}" />`).join("");
const xml = (body) => `<?xml version="1.0" encoding="utf-8"?>\n<!-- Made by plugins/surfaces.js -->\n${body}\n`;
const BACKUP = {
  utopia_data_extraction: xml(`<data-extraction-rules><cloud-backup>${excluded}</cloud-backup><device-transfer>${excluded}</device-transfer></data-extraction-rules>`), // Android 12+
  utopia_full_backup: xml(`<full-backup-content>${excluded}</full-backup-content>`), // Android 11 and older
};
const backup = (config) => withAndroidManifest(config, (c) => {
  Object.assign(c.modResults.manifest.application[0].$, { "android:dataExtractionRules": "@xml/utopia_data_extraction", "android:fullBackupContent": "@xml/utopia_full_backup" });
  return c;
});

const files = (config) => withDangerousMod(config, ["android", (c) => {
  const root = c.modRequest.platformProjectRoot, res = path.join(root, "app/src/main/res/drawable");
  fs.mkdirSync(res, { recursive: true });
  fs.writeFileSync(path.join(res, "tv_banner.xml"), banner(c.android?.adaptiveIcon?.backgroundColor ?? "#FFFFFF"));
  const rules = path.join(root, "app/src/main/res/xml");
  fs.mkdirSync(rules, { recursive: true });
  for (const [name, body] of Object.entries(BACKUP)) fs.writeFileSync(path.join(rules, `${name}.xml`), body);
  fs.cpSync(path.dirname(require.resolve("./wear/build.gradle")), path.join(root, "wear"), { recursive: true });
  fs.writeFileSync(path.join(root, "wear/app.properties"), `applicationId=${c.android.package}\nversionCode=${c.android.versionCode ?? 1}\nversionName=${c.version}\nlabel=${c.name}\n`);
  return c;
}]);

const wear = (config) => withSettingsGradle(config, (c) => {
  if (!c.modResults.contents.includes("include ':wear'")) c.modResults.contents += "\ninclude ':wear' // plugins/surfaces.js: the Wear OS app\n";
  return c;
});

module.exports = (config) => wear(files(backup(tv(config))));
