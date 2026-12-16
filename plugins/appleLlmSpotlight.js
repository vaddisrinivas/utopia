// TEMPORARY (ADR 0072 note): a patch for @react-native-ai/apple 0.13.0 vs the Xcode 27.2 SDK; remove when upstream fixes it.
// @react-native-ai/apple 0.13 compiles SpotlightSearchTool when the SDK ships the _CoreSpotlight_FoundationModels overlay, but Xcode 27.2's overlay only extends the type (it is not defined anywhere), so the full iOS build fails.
// Until the package follows the SDK, prebuild switches that one branch off (the spotlight tool reports unsupported). Idempotent; remove when a newer @react-native-ai/apple builds on the current SDK.
const { withDangerousMod } = require("expo/config-plugins");
const path = require("path");
const fs = require("fs");

module.exports = (config) =>
  withDangerousMod(config, ["ios", (c) => {
    const file = path.join(c.modRequest.projectRoot, "node_modules", "@react-native-ai", "apple", "ios", "AppleLLMImpl.swift");
    if (!fs.existsSync(file)) return c;
    const src = fs.readFileSync(file, "utf8"), out = src.replace(/#if compiler\(>=6\.4\) && canImport\(_CoreSpotlight_FoundationModels\)/g, "#if false && canImport(_CoreSpotlight_FoundationModels)");
    if (out !== src) fs.writeFileSync(file, out);
    return c;
  }]);
