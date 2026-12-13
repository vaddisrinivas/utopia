// Runs before every test file (vitest.config.mts setupFiles): the common words of every language are loaded, so a test reads any table at once (the app loads one
// language's words as it starts), and Skia's wasm, which only a browser can run, answers "not available" (Node would try to load the .wasm file as JavaScript).
import { vi } from "vitest";
import { LANGUAGES, loadWords } from "../../src/shell/strings/tables";

vi.mock("../../packages/native/skiaReady", () => ({ skiaReady: () => Promise.reject(new Error("Skia needs a browser or a phone")) }));
await Promise.all(Object.keys(LANGUAGES).map(loadWords));
