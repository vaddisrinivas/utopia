// The Apple Watch app makes its runtime bundle and its apps again on every build (targets/watch/expo-target.config.js makes them at prebuild only, and a build on an
// ios/ folder that is already there would ship the old ones). Last of all at prebuild: @bacons/apple-targets has written the watch target by then.
const fs = require("node:fs");
const { IOSConfig, withFinalizedMod } = require("expo/config-plugins");

const NAME = "Utopia: the watch's runtime and apps";
// .xcode.env names the node to use, as for the phone's own bundle: Xcode's PATH can find an old one
const SCRIPT = `set -e
cd "$PROJECT_DIR"
[ -f .xcode.env ] && . ./.xcode.env
[ -f .xcode.env.local ] && . ./.xcode.env.local
cd ..
"\${NODE_BINARY:-node}" scripts/watch-bundle.mjs
"\${NODE_BINARY:-node}" node_modules/tsx/dist/cli.mjs scripts/watch-apps.ts habits todo-daily-focus
`;

module.exports = (config) => withFinalizedMod(config, ["ios", (c) => {
  const project = IOSConfig.XcodeUtils.getPbxproj(c.modRequest.projectRoot), targets = project.pbxNativeTargetSection();
  const id = Object.keys(targets).find((k) => targets[k].name === "UtopiaWatch");
  if (!id || targets[id].buildPhases.some((p) => p.comment === NAME)) return c;
  const { buildPhase } = project.addBuildPhase([], "PBXShellScriptBuildPhase", NAME, id, { shellPath: "/bin/sh", shellScript: SCRIPT });
  buildPhase.alwaysOutOfDate = 1;
  targets[id].buildPhases.unshift(targets[id].buildPhases.pop()); // before the resources are copied
  fs.writeFileSync(project.filepath, project.writeSync());
  return c;
}]);
