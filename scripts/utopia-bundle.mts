// Builds the `utopia` command into one file that needs only Node 22+: npm run utopia:bundle → dist-cli/utopia.mjs
// Same mapping as the runner's Node hooks (packages/runner/node-register.mjs): phone-only packages become the stand-ins,
// and the Keychain becomes the 0600 secrets file (packages/runner/secrets.node.ts). Copy the file anywhere and run `node utopia.mjs`.
import { build } from "esbuild";
import { chmodSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const r = (f: string) => resolve(import.meta.dirname, "..", f);
const out = r("dist-cli/utopia.mjs");
const res = await build({
  entryPoints: [r("packages/runner/cli-main.mts")],
  outfile: out,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  minify: process.env.MINIFY !== "0",
  legalComments: "linked",
  metafile: true,
  define: { __DEV__: "false", "process.env.NODE_ENV": '"production"' },
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  resolveExtensions: [".web.tsx", ".web.ts", ".tsx", ".ts", ".web.js", ".js", ".mjs", ".cjs", ".json"],
  loader: { ".png": "empty", ".ttf": "empty", ".jpg": "empty", ".wasm": "empty" },
  plugins: [{
    name: "headless",
    setup(b) {
      const to = (path: string) => () => ({ path });
      b.onResolve({ filter: /(^|\/)native\/secrets$/ }, to(r("packages/runner/secrets.node.ts")));
      b.onResolve({ filter: /^react-native$/ }, () => b.resolve("react-native-web", { kind: "import-statement", resolveDir: r(".") }));
      b.onResolve({ filter: /^(expo-(brightness|constants|device|keep-awake|localization|media-library|network|print)|react-native-nfc-manager)$/ }, to(r("test/stubs/native.ts")));
      b.onResolve({ filter: /^(@expo\/vector-icons|expo-image|@react-native-community\/slider|expo-blur|expo-linear-gradient|expo-video|lottie-react-native|react-native-(calendars|confetti-cannon|gifted-charts|markdown-display|qrcode-svg|svg|webview))$/ }, to(r("test/stubs/ui.tsx")));
      b.onResolve({ filter: /^(expo|expo-.+|@expo\/.+|@shopify\/react-native-skia|react-native\/.+|react-native-.+|@react-native.+)(\/.*)?$/ }, (a) => (/^(expo-crypto|react-native-web)/.test(a.path) ? undefined : { path: r("packages/runner/stub.cjs") }));
    },
  }],
  logLevel: "error", // the stand-ins export less than the real modules: those imports are undefined, as on the runner
});
chmodSync(out, 0o755);
writeFileSync(`${out}.meta.json`, JSON.stringify(res.metafile));
console.log(`dist-cli/utopia.mjs: ${(res.metafile.outputs["dist-cli/utopia.mjs"].bytes / 1024 / 1024).toFixed(1)} MB`);
