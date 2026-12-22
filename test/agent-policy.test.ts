// The assistant path (agent.ts languageModel) obeys the same provider allowlist and daily AI budget as ai.ts client().
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => null }));
const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), clear: () => ls.clear() } });
const { languageModel } = await import("@utopia/ai/agent");
const { client } = await import("@utopia/ai/ai");
const build = (ai: string[], aiPerDay?: number) => { process.env.EXPO_PUBLIC_UTOPIA_BUILD = JSON.stringify({ v: 1, name: "t", features: { ai }, limits: { aiPerDay }, controls: {} }); };
afterEach(() => { vi.unstubAllGlobals(); delete process.env.EXPO_PUBLIC_UTOPIA_BUILD; ls.clear(); });

it("a provider the build does not allow is refused on both paths", () => {
  build(["openai"]);
  expect(client("sk-ant-x")).toBeNull();
  expect(languageModel("sk-ant-x", "m")).toBeNull();
  expect(languageModel("", "m", "https://example.com/v1")).toBeNull();
});

it("an exhausted daily budget refuses the request", async () => {
  build(["claude"], 1);
  const m = languageModel("sk-ant-x", "m") as unknown as { config: { fetch: typeof fetch } } | null;
  expect(m).not.toBeNull();
  const f = m!.config.fetch;
  vi.stubGlobal("fetch", async () => new Response("{}")); // never the real network
  await expect(f("https://api.anthropic.com/v1/messages", { method: "POST", body: "{}" })).resolves.toBeInstanceOf(Response);
  await expect(f("https://api.anthropic.com/v1/messages", { method: "POST", body: "{}" })).rejects.toThrow(/used up/);
});
