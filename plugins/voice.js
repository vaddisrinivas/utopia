// Voice for every app inside Utopia (docs/guide/voice.md), at prebuild. iOS: copies voice/UtopiaIntents.swift into the app target (App
// Intents are found only there) and names the link scheme in Info.plist; the App Group is expo-widgets'. Android: Assistant's
// capabilities (res/xml/shortcuts.xml) on the main activity. The index and the bridge to JS are modules/utopia-voice.
const { IOSConfig, AndroidConfig, withDangerousMod, withInfoPlist, withXcodeProject, withAndroidManifest } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const SWIFT = "UtopiaIntents.swift", SRC = require.resolve(`./voice/${SWIFT}`);

const ios = (config) => {
  config = withInfoPlist(config, (c) => ((c.modResults.UtopiaScheme = c.scheme), c));
  return withXcodeProject(config, (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    fs.copyFileSync(SRC, path.join(c.modRequest.platformProjectRoot, name, SWIFT));
    if (!c.modResults.hasFile(`${name}/${SWIFT}`)) IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${name}/${SWIFT}`, groupName: name, project: c.modResults });
    return c;
  });
};

// "Open Habits in Utopia" (also the per-app dynamic shortcuts' binding) and "Create milk in Utopia" land on src/app/voice/[do].tsx
const shortcutsXml = (scheme, pkg) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by plugins/voice.js: Google Assistant's capabilities for every app inside Utopia (docs/guide/voice.md). -->
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <capability android:name="actions.intent.OPEN_APP_FEATURE">
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity">
      <url-template android:value="${scheme}://voice/open{?app}" />
      <parameter android:name="feature.name" android:key="app" />
    </intent>
  </capability>
  <capability android:name="actions.intent.CREATE_THING">
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity">
      <url-template android:value="${scheme}://voice/add{?text,app}" />
      <parameter android:name="thing.name" android:key="text" />
      <parameter android:name="thing.description" android:key="app" />
    </intent>
  </capability>
</shortcuts>
`;

const android = (config) => {
  config = withAndroidManifest(config, (c) => {
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    main["meta-data"] = [...(main["meta-data"] ?? []).filter((m) => m.$["android:name"] !== "android.app.shortcuts"), { $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/shortcuts" } }];
    return c;
  });
  return withDangerousMod(config, ["android", (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, "app/src/main/res/xml");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "shortcuts.xml"), shortcutsXml(c.scheme, c.android.package));
    return c;
  }]);
};

module.exports = (config) => android(ios(config));
