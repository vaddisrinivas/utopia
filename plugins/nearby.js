// Your devices nearby (packages/sync/nearbyHere.ts, modules/utopia-nearby), at prebuild: iOS asks for the local network and
// Bluetooth with these words and may browse only _utopia._tcp; Android gets the Bluetooth LE permissions (asked at first use).
const { withInfoPlist, withAndroidManifest } = require("expo/config-plugins");

module.exports = (config) => {
  config = withInfoPlist(config, (c) => {
    Object.assign(c.modResults, {
      NSLocalNetworkUsageDescription: "Finds your other devices on this network so they sync with each other directly.",
      NSBluetoothAlwaysUsageDescription: "Finds your other devices nearby by Bluetooth so they sync without the internet.",
      NSBonjourServices: [...new Set([...(c.modResults.NSBonjourServices ?? []), "_utopia._tcp"])],
    });
    return c;
  });
  return withAndroidManifest(config, (c) => {
    const m = c.modResults.manifest, perms = (m["uses-permission"] ??= []);
    const add = (name, extra = {}) => perms.some((p) => p.$["android:name"] === name) || perms.push({ $: { "android:name": name, ...extra } });
    ["ACCESS_WIFI_STATE", "CHANGE_WIFI_MULTICAST_STATE", "BLUETOOTH_ADVERTISE", "BLUETOOTH_CONNECT"].forEach((p) => add(`android.permission.${p}`));
    add("android.permission.BLUETOOTH_SCAN", { "android:usesPermissionFlags": "neverForLocation" });
    ["BLUETOOTH", "BLUETOOTH_ADMIN"].forEach((p) => add(`android.permission.${p}`, { "android:maxSdkVersion": "30" }));
    return c;
  });
};
