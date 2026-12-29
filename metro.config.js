// Resolve the Anthropic SDK through its CommonJS build: its ESM build has an import cycle Metro's refresh trips on.
// jsonpath-plus lists its Node build (node:vm) under "import": take its browser build.
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const resolve = config.resolver.resolveRequest;
// Phones only: every browser has Intl.PluralRules (the polyfill is for Hermes), and HealthKit is read on iPhone alone. Kept out of the web's start-up download.
const NOT_WEB = ["@formatjs/intl-pluralrules/", "@kingstinct/react-native-healthkit"];
const STUB = (process.env.UTOPIA_STUB ?? "").split(",").filter(Boolean); // libraries a profile leaves out (scripts/profile.ts); each becomes scripts/off.cjs
// Apple TV (scripts/tv.mts, ADR 0055): libraries with no tvOS build are not linked, so the tvOS bundle gets an inert stand-in (scripts/tv-off.cjs) for each
const TVOS_OFF = process.env.EXPO_TV === "1" ? require("./scripts/tvos-off.json") : [];
const CONDITIONS = { "@anthropic-ai/sdk": ["require", "react-native", "browser"], "jsonpath-plus": ["browser"], "bwip-js": ["browser"] }; // bwip-js: its react-native build imports react-zlib-js, which is not installed
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (STUB.some((s) => name === s || name.startsWith(`${s}/`))) return { type: "sourceFile", filePath: require("path").join(__dirname, "scripts/off.cjs") }; // a custom build leaves this library out
  if (platform === "web" && NOT_WEB.some((s) => name.startsWith(s))) return { type: "empty" };
  if (platform === "ios" && TVOS_OFF.some((s) => name === s || name.startsWith(`${s}/`))) return { type: "sourceFile", filePath: require("path").join(__dirname, "scripts/tv-off.cjs") };
  if (platform === "web" && name === "react-native-webview") return { type: "sourceFile", filePath: require("path").join(__dirname, "packages/core/webview.web.tsx") }; // 10tap-editor's iframe on web
  if (name.startsWith("cyberchef/src/")) return { type: "sourceFile", filePath: require("path").join(__dirname, "node_modules", name) }; // tools: single CyberChef ops (packages/tools/cc.ts)
  // tools on web/DOM: tslib 1's UMD wrapper loses its exports there (pdf-lib, tsyringe); tslib 2's ES build has the same helpers.
  if (name === "tslib" && platform === "web") return { type: "sourceFile", filePath: require("path").join(__dirname, "node_modules/tslib/tslib.es6.mjs") };
  if (/(^|\/)locales\/index(\.js)?$/.test(name) && /[\\/]node_modules[\\/]zod[\\/]/.test(ctx.originModulePath)) return { type: "sourceFile", filePath: require("path").join(__dirname, "scripts/zod-locales.js") }; // zod's 40 languages of messages are 300 KB nobody reads: English only
  const c = Object.entries(CONDITIONS).find(([k]) => name.startsWith(k))?.[1];
  return (resolve ?? ctx.resolveRequest)(c ? { ...ctx, unstable_conditionNames: c } : ctx, name, platform);
};
// The barcode polyfill's wasm ships as a file of the build (packages/native/zxing.web.ts), not from a CDN.
config.resolver.assetExts.push("wasm");
// The web build's shared chunk loads on the first dynamic import, not at start-up (scripts/async-require.js, scripts/pwa.mjs).
config.transformer.asyncRequireModulePath = require("path").join(__dirname, "scripts/async-require.js");
// The web build alone keeps Hindi, Arabic or Japanese as letters: as \uXXXX codes a word file is up to a fifth bigger to download. Every page says it is UTF-8 in its first 1024 bytes (scripts/pwa.mjs).
// A phone's bundle, or one run for both, stays as it is.
const asked = process.argv.flatMap((a, i, all) => (a === "-p" || a === "--platform" ? [all[i + 1]] : a.startsWith("--platform=") ? [a.slice(11)] : []));
if (asked.length && asked.every((p) => p === "web")) config.transformer.minifierConfig = { ...config.transformer.minifierConfig, output: { ...config.transformer.minifierConfig?.output, ascii_only: false } };
if (process.argv.includes("--no-bytecode")) config.transformerPath = require.resolve("./scripts/app-json.js"); // a live update (scripts/update.mts): app files as text to parse, not code to compile
module.exports = config;
