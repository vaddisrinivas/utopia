// Resolve the Anthropic SDK through its CommonJS build: its ESM build has an import cycle Metro's refresh trips on.
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) =>
  (resolve ?? ctx.resolveRequest)(name.startsWith("@anthropic-ai/sdk") ? { ...ctx, unstable_conditionNames: ["require", "react-native", "browser"] } : ctx, name, platform);
// The barcode polyfill's wasm ships as a file of the build (src/renderer/zxing.web.ts), not from a CDN.
config.resolver.assetExts.push("wasm");
module.exports = config;
