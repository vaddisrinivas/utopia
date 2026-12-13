// Runs before every test file (vitest.config.mts setupFiles): the common words of every language are loaded, so a test reads any table at once (the app loads one
// language's words as it starts), and Skia's wasm, which only a browser can run, answers "not available" (Node would try to load the .wasm file as JavaScript).
import { vi } from "vitest";
import { LANGUAGES, loadWords } from "../../src/shell/strings/tables";

vi.mock("../../packages/native/skiaReady", () => ({ skiaReady: () => Promise.reject(new Error("Skia needs a browser or a phone")) }));
await Promise.all(Object.keys(LANGUAGES).map(loadWords));

// Most tests build apps in the runtime's own (spec 1) shape in memory: there check()/parsePackage() take it unless a test says `v1 = false`.
// The shipped default refuses spec 1 (src/utopia/package.ts); test/v1to2.test.ts and test/schema.test.ts pin that with an explicit `false`.
vi.mock("../../src/utopia/package", async (orig) => {
  const real = await orig<typeof import("../../src/utopia/package")>();
  return { ...real, check: (i: unknown, system = false, v1 = true) => real.check(i, system, v1), parsePackage: (i: unknown, system = false, v1 = true) => real.parsePackage(i, system, v1) };
});
