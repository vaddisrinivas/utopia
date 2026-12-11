// Modes (docs/guide/modes.md), at prebuild. iOS: copies modes/UtopiaFocus.swift (the Focus filter) into the app target, as plugins/voice.js
// does, and adds the Wi-Fi Information entitlement so a rule can read the network's name. Android needs nothing here: modules/utopia-modes
// brings its Bluetooth permission.
const { IOSConfig, withEntitlementsPlist, withXcodeProject } = require("expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const SWIFT = "UtopiaFocus.swift", SRC = require.resolve(`./modes/${SWIFT}`);

module.exports = (config) => {
  config = withEntitlementsPlist(config, (c) => ((c.modResults["com.apple.developer.networking.wifi-info"] = true), c));
  return withXcodeProject(config, (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    fs.copyFileSync(SRC, path.join(c.modRequest.platformProjectRoot, name, SWIFT));
    if (!c.modResults.hasFile(`${name}/${SWIFT}`)) IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${name}/${SWIFT}`, groupName: name, project: c.modResults });
    return c;
  });
};
