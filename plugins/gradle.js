// Gradle's heap and Metaspace: Skia, Rive and Reanimated (drawing as data) outgrew the template's 2 GB / 512 MB, and the daemon died thrashing.
// And the template's release build type, which signs with the public debug key: it signs with the upload key from ANDROID_KEYSTORE* env vars
// (scripts/release-android.sh; AGP 9 ignores the old android.injected.signing.* properties) or stays unsigned, never the debug key.
const { withAppBuildGradle, withGradleProperties } = require("expo/config-plugins");

const RELEASE_SIGNING = `if (System.getenv("ANDROID_KEYSTORE")) { release { storeFile file(System.getenv("ANDROID_KEYSTORE")); storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD"); keyAlias System.getenv("ANDROID_KEY_ALIAS"); keyPassword System.getenv("ANDROID_KEY_PASSWORD") ?: System.getenv("ANDROID_KEYSTORE_PASSWORD") } }`;
const unsignRelease = (s) => s
  .replace(/(buildTypes\s*\{[\s\S]*?\brelease\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/, '$1signingConfig System.getenv("ANDROID_KEYSTORE") ? signingConfigs.release : null')
  .replace(/signingConfigs\s*\{/, (m) => `${m}\n        ${RELEASE_SIGNING}`);

module.exports = (config) => withAppBuildGradle(withGradleProperties(config, (c) => {
  c.modResults = c.modResults.filter((p) => !(p.type === "property" && p.key === "org.gradle.jvmargs"));
  c.modResults.push({ type: "property", key: "org.gradle.jvmargs", value: "-Xmx6g -XX:MaxMetaspaceSize=2g -XX:+HeapDumpOnOutOfMemoryError" });
  return c;
}), (c) => {
  c.modResults.contents = unsignRelease(c.modResults.contents);
  return c;
});
module.exports.unsignRelease = unsignRelease;
