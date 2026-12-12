// Gradle's heap and Metaspace: Skia, Rive and Reanimated (drawing as data) outgrew the template's 2 GB / 512 MB, and the daemon died thrashing.
// And the template's release build type, which signs with the public debug key: left unsigned instead, so only scripts/release-android.sh's
// injected upload key can sign a release (debug builds keep the debug key).
const { withAppBuildGradle, withGradleProperties } = require("expo/config-plugins");

const unsignRelease = (s) => s.replace(/(buildTypes\s*\{[\s\S]*?\brelease\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/, "$1signingConfig null");

module.exports = (config) => withAppBuildGradle(withGradleProperties(config, (c) => {
  c.modResults = c.modResults.filter((p) => !(p.type === "property" && p.key === "org.gradle.jvmargs"));
  c.modResults.push({ type: "property", key: "org.gradle.jvmargs", value: "-Xmx6g -XX:MaxMetaspaceSize=2g -XX:+HeapDumpOnOutOfMemoryError" });
  return c;
}), (c) => {
  c.modResults.contents = unsignRelease(c.modResults.contents);
  return c;
});
module.exports.unsignRelease = unsignRelease;
