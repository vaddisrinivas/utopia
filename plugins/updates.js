// Signed updates of the shell's code (ADR 0174). brand.json's `updates` { url, certificate } turns them on; without both they are
// off, as in a fork. UTOPIA_UPDATES names a file of the same shape for a test build with throwaway keys and a local server.
/* global __dirname */
const { readFileSync } = require("node:fs");
const { dirname, join, relative, resolve } = require("node:path");
const { AndroidConfig, withAndroidManifest, withExpoPlist } = require("expo/config-plugins");

/** The shell's number per platform: up only when native code changes. Updates are asked for at <url>/<number>. */
const RUNTIME = { ios: "ios-1", android: "android-1" };

module.exports = (config) => {
  const root = join(__dirname, ".."), test = process.env.UTOPIA_UPDATES;
  const from = test ? resolve(test) : join(root, "brand.json"), read = JSON.parse(readFileSync(from, "utf8")), u = test ? read : read.updates;
  if (!u?.url || !u?.certificate) return { ...config, updates: { enabled: false } };
  const at = (platform) => `${u.url.replace(/\/$/, "")}/${RUNTIME[platform]}`;
  let out = {
    ...config,
    ios: { ...config.ios, runtimeVersion: RUNTIME.ios },
    android: { ...config.android, runtimeVersion: RUNTIME.android },
    updates: {
      enabled: true,
      url: u.url,
      codeSigningCertificate: relative(root, resolve(dirname(from), u.certificate)),
      codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
      codeSigningIncludeManifestResponseCertificateChain: true, // the shell holds the root; each answer brings the yearly certificate it was signed with (keys.sh)
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0,
      enableBsdiffPatchSupport: true, // only what changed, as a patch; one that doesn't fit is dropped for the whole file
      // set over what Expo's client would send by itself: a per-install id and the last crash's text
      requestHeaders: { "EAS-Client-ID": "", "Expo-Fatal-Error": "" },
    },
  };
  // the config plugin writes the certificate but not the chain switch (seen in a built app), so it is set here
  out = withExpoPlist(out, (c) => ((c.modResults.EXUpdatesURL = at("ios")), (c.modResults.EXUpdatesCodeSigningIncludeManifestResponseCertificateChain = true), c));
  return withAndroidManifest(out, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, "expo.modules.updates.EXPO_UPDATE_URL", at("android"));
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, "expo.modules.updates.CODE_SIGNING_INCLUDE_MANIFEST_RESPONSE_CERTIFICATE_CHAIN", "true");
    return c;
  });
};
