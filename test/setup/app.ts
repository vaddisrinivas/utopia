// Runs before every test file (vitest.config.mts setupFiles): the common words of every language are loaded, so a test reads any table at once (the app loads one
// language's words as it starts), and Skia's wasm, which only a browser can run, answers "not available" (Node would try to load the .wasm file as JavaScript).
import "./noOutside"; // first: nothing below may reach another machine either
import { readFileSync } from "node:fs";
import { Server } from "node:http";
import Module from "node:module";
import { beforeAll, expect, vi } from "vitest";
import { net } from "@utopia/net/fetch";
import { preloadLibs } from "@utopia/util/lazyLib";
import { setLibrary } from "@utopia/util/libraryPort";
import { setNative } from "@utopia/util/nativePort";
import { loadAllSysApps } from "../../src/shell/sys/lazyApp";
import { needsShell, reachesShell } from "./shellNeed";
import { LANGUAGES, loadWords } from "../../src/shell/strings/tables";

// The `expo` root: its entry starts Metro's hot reload in any window (jsdom), and expo 58.1's setupHMR imports "./hmr" without an extension, which
// Node cannot load. Tests never hot-reload: they get expo-modules-core (what `expo` re-exports) with no native modules. A file's own vi.mock("expo") wins.
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
// The renderer loads the Android picker with require() (Metro needs that), which vi.mock does not see, and it has no node entry: hook Node loader.
(globalThis as { nativeFabricUIManager?: unknown }).nativeFabricUIManager = {}; // FlashList v2 refuses to load on iOS/Android without the new architecture; tests that set Platform to ios only need it to import
const M = Module as unknown as { _load: (r: string, ...a: unknown[]) => unknown };
const load = M._load;
M._load = (r, ...a) => (r === "@react-native-community/datetimepicker" ? { default: () => null } : load.call(Module, r, ...a));

vi.mock("@utopia/native/skiaReady", () => ({ skiaReady: () => Promise.reject(new Error("Skia needs a browser or a phone")) }));
await Promise.all(Object.keys(LANGUAGES).map(loadWords));
beforeAll(async () => { // a file that vi.mocks the device module gets that mock's library behind the port; the rest get the real one as device.ts loads (ADR 0097)
  const f = expect.getState().testPath;
  const text = f ? readFileSync(f, "utf8") : "";
  if (/vi\.mock\(\s*["']@utopia\/runner\/headless["']/.test(text)) { // the same for an app action that runs headless: the file's own mock of it
    const { setHeadless } = await import("@utopia/runtime/ran"), m = await import("@utopia/runner/headless"), pick = <K extends "allowed">(k: K) => { try { return m[k]; } catch { return undefined; } };
    setHeadless(m.runHeadless, pick("allowed"));
  }
  if (/vi\.mock\(\s*["']@utopia\/device\/device["']/.test(text)) try { const d = await import("@utopia/device/device"); setLibrary(d.library); setNative(d.native); } catch { /* a mock with no `library` or `native`: the file does not use it */ }
});
beforeAll(() => {
  const f = expect.getState().testPath;
  if (f && !needsShell(readFileSync(f, "utf8"))) return;
  const shell = !f || reachesShell(f); // the host import installs the renderer host (ADR 0096) after the test file's own mocks, so its modules see them; loadAllSysApps: every system app's package (PERF3 loads them when first opened; test/sys-lazy.test.ts covers that)
  return Promise.all([preloadLibs(), shell && loadAllSysApps(), shell && import("../../src/shell/host")]); // libraries the app loads after Home (ADR 0063) are ready before a test calls them
}, 120_000); // loading the shell alone can pass the default 10 s on a busy Mac
// A test's own server closes a connection that was idle for 5 s (Node's default). When this process stalls longer than that, on a loaded Mac, the next request goes out on the
// closed connection and ends as "fetch failed" (ECONNRESET), and tests make each request only once. A server that sets its own time keeps it.
if (!Object.hasOwn(Server.prototype, "listen")) {
  const listen = Server.prototype.listen as (...a: unknown[]) => Server;
  Server.prototype.listen = function (this: Server, ...a: unknown[]) { if (this.keepAliveTimeout === 5000) this.keepAliveTimeout = 0; return listen.apply(this, a); } as Server["listen"];
}
net.retries = 0; // a failing request in a test fails once, at once (the retry is tested in test/net-resilience.test.ts)
