// Lets the app's own code load in plain Node (the runner): phone-only packages resolve to the stand-ins the tests use (vitest.config.mts). Node 22.15+.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
const stub = (f) => ({ url: pathToFileURL(new URL(`../../${f}`, import.meta.url).pathname).href, shortCircuit: true });
registerHooks({
  resolve: (spec, ctx, next) =>
    spec === "react-native" ? next("react-native-web", ctx)
    : /^(expo-(brightness|constants|device|keep-awake|localization|media-library|network|print)|react-native-nfc-manager)$/.test(spec) ? stub("test/stubs/native.ts")
    : /^(@expo\/vector-icons|expo-image|@react-native-community\/slider|expo-blur|expo-linear-gradient|expo-video|lottie-react-native|react-native-(calendars|confetti-cannon|gifted-charts|markdown-display|qrcode-svg|svg|webview))$/.test(spec) ? stub("test/stubs/ui.tsx")
    : /^(expo|expo-.+|@expo\/.+|react-native-.+|@react-native.+)$/.test(spec) && !/^(expo-crypto)$/.test(spec) ? stub("packages/runner/stub.cjs")
    : next(spec, ctx),
});
globalThis.__DEV__ = false;
// expo-modules-core reads its native bridge from here; with none, every native module is an empty one.
globalThis.expo ??= { EventEmitter: class { addListener() { return { remove() {} }; } removeAllListeners() {} emit() {} }, modules: {}, NativeModule: class {}, SharedObject: class {}, SharedRef: class {}, uuidv4: () => crypto.randomUUID() };
