// Runs before every test file (vitest.config.mts setupFiles): the common words of every language are loaded, so a test reads any table at once (the app loads one
// language's words as it starts), and Skia's wasm, which only a browser can run, answers "not available" (Node would try to load the .wasm file as JavaScript).
import { beforeAll, vi } from "vitest";
import { net } from "../../packages/net/fetch";
import { preloadLibs } from "../../packages/runtime/lazyLib";
import { loadAllSysApps } from "../../src/shell/sys/lazyApp";
import { LANGUAGES, loadWords } from "../../src/shell/strings/tables";

// The `expo` root: its entry starts Metro's hot reload in any window (jsdom), and expo 58.1's setupHMR imports "./hmr" without an extension, which
// Node cannot load. Tests never hot-reload: they get expo-modules-core (what `expo` re-exports) with no native modules. A file's own vi.mock("expo") wins.
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.mock("../../packages/native/skiaReady", () => ({ skiaReady: () => Promise.reject(new Error("Skia needs a browser or a phone")) }));
await Promise.all(Object.keys(LANGUAGES).map(loadWords));
beforeAll(() => Promise.all([preloadLibs(), loadAllSysApps()])); // and every system app's package (PERF3 loads them when first opened; test/sys-lazy.test.ts covers that) // libraries the app loads after Home (ADR 0063) are ready before a test calls them
net.retries = 0; // a failing request in a test fails once, at once (the retry is tested in test/net-resilience.test.ts)
