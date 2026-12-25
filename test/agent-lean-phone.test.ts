// The one-tool assistant runs code, which phones can't do yet: they keep the usual tools.
import { expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default }, AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Alert: {}, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
vi.doMock("@utopia/sync/store", () => ({ openFolder: async () => null }));
const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, String(v)), removeItem: (k: string) => void ls.delete(k) } });

const { assistant, languageModel } = await import("@utopia/ai/agent");
const { library } = await import("@utopia/device/device");

it("keeps the assistant's tools on a phone when One tool is on", () => {
  library.setLean(true);
  const a = assistant({ model: languageModel("sk-ant-x", "claude-opus-5-5")! }) as unknown as { settings: { tools: Record<string, unknown> } };
  expect(Object.keys(a.settings.tools)).toContain("more_tools");
});

it("tells a phone's assistant to say plainly that code can't run there, and what does work", () => {
  const a = assistant({ model: languageModel("sk-ant-x", "claude-opus-5-5")! }) as unknown as { settings: { instructions: { content: string } } };
  expect(a.settings.instructions.content.slice(0, 1500)).toContain("I can't run code on a phone yet, but I can still read, search and change your apps and open their screens.");
});
