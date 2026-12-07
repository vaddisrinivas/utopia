// Resolve the Anthropic SDK through its CommonJS build: its ESM build has an import cycle Metro's refresh trips on.
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const resolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) =>
  (resolve ?? ctx.resolveRequest)(name.startsWith("@anthropic-ai/sdk") ? { ...ctx, unstable_conditionNames: ["require", "react-native", "browser"] } : ctx, name, platform);
module.exports = config;
