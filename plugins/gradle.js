// Gradle's heap and Metaspace: Skia, Rive and Reanimated (drawing as data) outgrew the template's 2 GB / 512 MB, and the daemon died thrashing.
const { withGradleProperties } = require("expo/config-plugins");

module.exports = (config) => withGradleProperties(config, (c) => {
  c.modResults = c.modResults.filter((p) => !(p.type === "property" && p.key === "org.gradle.jvmargs"));
  c.modResults.push({ type: "property", key: "org.gradle.jvmargs", value: "-Xmx6g -XX:MaxMetaspaceSize=2g -XX:+HeapDumpOnOutOfMemoryError" });
  return c;
});
