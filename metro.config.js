// Resolve the Anthropic SDK through its CommonJS build: its ESM build has an import cycle Metro's refresh trips on.
// jsonpath-plus lists its Node build (node:vm) under "import": take its browser build.
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const resolve = config.resolver.resolveRequest;
const STUB = (process.env.UTOPIA_STUB ?? "").split(",").filter(Boolean); // libraries a profile leaves out (src/profile.ts); each becomes scripts/off.cjs
const CONDITIONS = { "@anthropic-ai/sdk": ["require", "react-native", "browser"], "jsonpath-plus": ["browser"] };
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (STUB.some((s) => name === s || name.startsWith(`${s}/`))) return { type: "sourceFile", filePath: require("path").join(__dirname, "scripts/off.cjs") }; // a custom build leaves this library out
  if (name.startsWith("cyberchef/src/")) return { type: "sourceFile", filePath: require("path").join(__dirname, "node_modules", name) }; // tools: single CyberChef ops (packages/tools/cc.ts)
  // tools on web/DOM: tslib 1's UMD wrapper loses its exports there (pdf-lib, tsyringe); tslib 2's ES build has the same helpers.
  if (name === "tslib" && platform === "web") return { type: "sourceFile", filePath: require("path").join(__dirname, "node_modules/tslib/tslib.es6.mjs") };
  const c = Object.entries(CONDITIONS).find(([k]) => name.startsWith(k))?.[1];
  return (resolve ?? ctx.resolveRequest)(c ? { ...ctx, unstable_conditionNames: c } : ctx, name, platform);
};
// The barcode polyfill's wasm ships as a file of the build (packages/native/zxing.web.ts), not from a CDN.
config.resolver.assetExts.push("wasm");
module.exports = config;
