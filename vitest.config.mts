import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Test files that can share one module graph per worker (no per-file isolation: the setup file's words and every import load once, not once per file): plain Node files that
// mock nothing, touch no global, env or module state, import dynamically nowhere and run no timer. Everything else (jsdom, mocks, globals) stays isolated.
// Opt out with a `// @isolate` line. (ADR 0059, lane L04)
const DIRTY = /@vitest-environment|@isolate|\bvi\.(mock|doMock|stubGlobal|stubEnv|resetModules|spyOn|useFakeTimers|unstubAll|importActual)|globalThis|localStorage|process\.(env|chdir|cwd)|\blibrary\.|setLanguage|import\(|\bnet\.|setTimeout|Date\.now|Math\.random|\.web\b/;
const shared = readdirSync("test").filter((f) => f.endsWith(".test.ts") && !DIRTY.test(readFileSync(`test/${f}`, "utf8"))).map((f) => `test/${f}`);

// The files that take minutes each (2.8.8: up to ~40). A local run, so scripts/mirror.sh, runs every case of them. Only ci.yml sets UTOPIA_LONG, because GitHub's runners
// cannot finish them: "skip" leaves them out of a job, "only" runs just them, and the job's -t picks a fixed selection of their cases.
export const LONG = [
  ...["once-attack", "own-word", "lock-table", "back-again-289", "attack3-clock", "share-during-round", "made-here", "keys-start-over", "stamp-twice", "share-rounds", "lock-two"],
  ...["dataloss/twoTabs", "dataloss/locks"],
  ...["own-sync", "no-own-sync", "folder", "workspace", "workspace-own-sync"].map((n) => `dataloss/share-answers-${n}`),
].map((n) => `test/${n}.test.ts`);
// Each project has its own `exclude`, which makes vitest ignore `--exclude` on the command line: take it from there (ci.yml's shards leave out the file that needs dist/).
const asked = process.argv.flatMap((a, i) => (a === "--exclude" ? [process.argv[i + 1]!] : []));
const skipped = [...(process.env.UTOPIA_LONG === "skip" ? LONG : []), ...asked], only = process.env.UTOPIA_LONG === "only";

// One shard of a coverage run holds only part of the numbers: it writes them to a blob, and the floors are checked once, on all blobs merged (ci.yml, job coverage-floors).
const part = process.argv.includes("--reporter=blob") && process.argv.some((a) => a.startsWith("--shard="));

// Renderer tests run React Native components through react-native-web in jsdom.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^cyberchef\/(src\/.*)$/, replacement: `${import.meta.dirname}/node_modules/cyberchef/$1` }, // tools: single CyberChef ops (packages/tools/cc.ts)
      { find: /^@utopia\/([^/]+)\/(.*)$/, replacement: `${import.meta.dirname}/packages/$1/$2` }, // extensionless like the old relative path, so .web.ts is probed first and vi.mock("../packages/native/x") still matches
      { find: /^@utopia\/([^/]+)$/, replacement: `${import.meta.dirname}/packages/$1/index` }, // the bare name too: a worktree without links of its own would read the main checkout's package
      { find: /^react-native$/, replacement: "react-native-web" },
      { find: /^expo-sqlite\/localStorage\/install$/, replacement: `${import.meta.dirname}/test/stubs/native.ts` }, // tests bring their own localStorage; the real one does not load under Node
      { find: /^(expo-(brightness|constants|device|keep-awake|localization|media-library|network|print)|react-native-nfc-manager)$/, replacement: `${import.meta.dirname}/test/stubs/native.ts` },
      { find: /^react-native-reanimated$/, replacement: `${import.meta.dirname}/test/stubs/reanimated.tsx` },
      { find: /^(@expo\/vector-icons(\/MaterialCommunityIcons)?|expo-image|@react-native-community\/slider|expo-blur|expo-linear-gradient|expo-video|lottie-react-native|react-native-(calendars|confetti-cannon|gifted-charts|markdown-display|qrcode-svg|svg|webview))$/, replacement: `${import.meta.dirname}/test/stubs/ui.tsx` },
    ],
    extensions: [".web.tsx", ".web.ts", ".tsx", ".ts", ".web.js", ".js", ".mjs", ".json"],
  },
  define: { __DEV__: "true" },
  test: {
    globals: true,
    environment: "node",
    ...(only ? { include: LONG } : { projects: [
      { extends: true, test: { name: "shared", include: [...shared, "games/*/test/**/*.test.js"], exclude: [...skipped, "**/node_modules/**"], isolate: false } }, // games/<id>/ rules engines: pure JS, sealed bundles
      { extends: true, test: { name: "isolated", include: ["test/**/*.test.{ts,tsx}"], exclude: [...shared, ...skipped, "**/node_modules/**"] } },
    ] }),
    setupFiles: ["test/setup/quarantine.ts", "test/setup/app.ts"], // a flaky file listed in test/quarantine.json is retried
    env: { UTOPIA_COVERAGE: process.argv.includes("--coverage") ? "1" : "" }, // timing tests mean little under instrumentation (the shards run them plain)
    testTimeout: 20000, // the tools' JS sandbox (quickjs) starts slower on CI runners than 5 s
    // `npm run test:coverage` (CI runs it): a run fails when an area drops under its floor, set about two points under the number on 2026-12-12
    // (packages/{runtime,sync,device,ai,blocks} 94.1% lines, 83.5% branches, and so on). Raise a floor when coverage rises; never lower one to get a change through.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}", "packages/{spec,runner,connectors,native,import,drime,profiles,types,runtime,sync,device,ai,blocks,net,capabilities,core,a2ui,theme}/**/*.{ts,tsx}"],
      // Not run under Node or jsdom, so a floor can't count them: Skia and WebGPU drawing, the AR and widget shells, the dev-only screens (e2e/ drives them in a browser or on a device)
      exclude: ["**/*.d.ts", "**/*.gen.ts", "src/app/{debug,eval,design}.tsx", "packages/ai/skills.gen.ts", "packages/core/GameView.tsx", "packages/native/SkiaDraw.tsx", "packages/native/{scene3dEngine.ts,widget.ios.tsx,widget.android.tsx,widgetPics.ts}", "src/app/{debug,eval,scan}.tsx", "src/app/game/**"],
      reportOnFailure: true,
      reporter: ["json-summary", "text-summary"],
      reportsDirectory: "review/coverage",
      thresholds: part ? undefined : {
        "packages/{runtime,sync,device,ai,blocks}/**": { lines: 92, branches: 81 }, // what was src/utopia
        "packages/a2ui/**": { lines: 96, branches: 85 },
        "packages/{core,theme}/**": { lines: 85, branches: 71 },
        "src/shell/**": { lines: 54, branches: 44 },
        "src/app/**": { lines: 6, branches: 5 }, // routes only mount JSON apps now (ADR 0036): the screens are tested as apps (test/system-apps, sys-screens, appframe…); what is left here is boot and bridges
        "packages/spec/**": { lines: 95, branches: 88 },
        "packages/runner/**": { lines: 93, branches: 74 },
        "packages/import/**": { lines: 95, branches: 80 },
        "packages/drime/**": { lines: 95, branches: 84 },
        "packages/native/**": { lines: 72, branches: 59 },
      },
    },
    server: { deps: { inline: ["cyberchef", "crypto-api"] } }, // crypto-api (a CyberChef dep) imports without file extensions
  },
});
