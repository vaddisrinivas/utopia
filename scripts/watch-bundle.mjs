// Builds the watch's headless runtime (packages/runtime/watch.ts) into one JS file for quickjs-ng (ADR 0074, ADR 0071).
// Anything that needs a screen, the phone's device layer or React is replaced by a stub: the watch runs actions and hands a plain tree to SwiftUI.
// Usage: node scripts/watch-bundle.mjs [out.js]   (default targets/watch/Resources/runtime.js)
import { build } from "esbuild";
import { mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? `${root}/targets/watch/Resources/runtime.js`);
mkdirSync(dirname(out), { recursive: true });

const STUB = [/\/packages\/blocks\/fsrs/, /\/packages\/(ai|runtime)\/toolhost/, /\/packages\/runtime\/(starters|bundled|targets)/, /\/packages\/device\/(?!id)/, /\/packages\/native\//, /\/packages\/(sync\/(sign|session)|runtime\/session\/session)/, /\/packages\/device\/quickadd/, /^(react|react-native|expo)([-/].*)?$/, /\/packages\/(core|theme)\//, /^(stream|fs|path|crypto|bwip-js|convert-units|fit-file-parser|@indic-transliteration\/sanscript|ical.js|papaparse|ajv|ajv-formats|yaml|ipaddr.js|@formatjs\/.*|fast-xml-parser|fast-xml-builder|fast-uri|semver|rrule|decimal\.js|temporal-polyfill|libphonenumber-js(\/.*)?|chrono-node|ts-fsrs|@open-spaced-repetition\/.*)$|^ajv(\/.*)?$|\/packages\/(import|runtime\/formats)\//];
const stubs = {
  name: "stubs",
  setup(b) {
    b.onResolve({ filter: /(^|\/)locales\/index\.js$/ }, (a) => (/[\\/]node_modules[\\/]zod[\\/]/.test(a.importer) ? { path: resolve(root, "scripts/zod-locales.js") } : undefined)); // zod's messages in English only, as metro.config.js does for the phone
    b.onResolve({ filter: /.*/ }, (a) => {
      const p = a.path.startsWith(".") ? resolve(a.resolveDir, a.path) : a.path.replace(/^@utopia\/([^/]+)\//, "/packages/$1/"); // package names match the STUB paths too (ADR 0097)
      if (STUB.some((r) => r.test(p))) return { path: a.path, namespace: "stub", pluginData: { dir: a.resolveDir } };
    });
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubFor(a.path), loader: "js" }));
  },
};
// a Proxy-like module: any named import is a harmless function returning undefined, except the few the runtime reads on the watch
const stubFor = (p) => {
  if (/^(decimal\.js|temporal-polyfill|libphonenumber-js|convert-units|chrono-node)/.test(p)) return 'throw new Error("not on the watch");'; // runtime/typefns.ts loads these when an action needs them; it must fail, not count with a stand-in: such an app opens on the phone
  if (/device\/profile/.test(p)) return "export const myName = () => (globalThis.__me || 'Me');";
  const base = (/native\/registry/.test(p) ? "NATIVES: {}, NATIVE: {}, " : "") + (/^ajv/.test(p) ? "Ajv2020: f, Ajv: f, " : ""); // the table of device natives is empty here: a native op says it isn't available
  return `const f = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : f), apply: () => f, construct: () => f }); module.exports = new Proxy({ __esModule: true, default: f, ${base} }, { get: (t, k) => (k in t ? t[k] : f) });`;
};

const r = await build({
  entryPoints: [resolve(root, "packages/runtime/watch.ts")],
  bundle: true, format: "iife", platform: "neutral", mainFields: ["module", "main"], conditions: ["import"],
  target: "es2020", minify: !process.env.NOMIN, legalComments: "none", outfile: out, plugins: [stubs], logLevel: "warning",
  define: { "process.env.EXPO_PUBLIC_UTOPIA_BUILD": '""', "process.env.NODE_ENV": '"production"' },
  loader: { ".ttf": "empty", ".png": "empty" }, metafile: true,
});
if (process.env.META) (await import("node:fs")).writeFileSync(process.env.META, JSON.stringify(r.metafile));
console.log(`${out}: ${(statSync(out).size / 1024).toFixed(0)} KB`);
