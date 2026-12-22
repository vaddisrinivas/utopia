// T044: when a tool fails the same way twice the assistant gets no more tools, says what it is missing, and stops; a model that ignores that is stopped after four.
import { describe, expect, it, vi } from "vitest";
import { stuck } from "@utopia/runtime/budget";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { assistant } = await import("@utopia/ai/agent");

const fail = (toolName: string, text: string) => ({ content: [{ type: "tool-result", toolName, output: { ok: false, text } }] });
const threw = (toolName: string, message: string) => ({ content: [{ type: "tool-error", toolName, error: new Error(message) }] });
const ok = (toolName: string) => ({ content: [{ type: "tool-result", toolName, output: { ok: true, text: "done" } }] });

describe("stuck()", () => {
  it("is not stuck at the first failure, or with nothing failing", () => {
    expect(stuck([])).toBe(false);
    expect(stuck([fail("edit_list", "No item 3")])).toBe(false);
    expect(stuck([ok("a"), ok("a")])).toBe(false);
  });
  it("is stuck when the same tool fails the same way twice in a row, whether it answered {ok:false} or threw", () => {
    expect(stuck([fail("edit_list", "No item 3"), fail("edit_list", "No item 3")])).toBe(true);
    expect(stuck([threw("search", "offline"), threw("search", "offline")])).toBe(true);
  });
  it("is not stuck when the failure changed, or something worked in between", () => {
    expect(stuck([fail("edit_list", "No item 3"), fail("edit_list", "No item 4")])).toBe(false);
    expect(stuck([fail("edit_list", "No item 3"), fail("search", "No item 3")])).toBe(false);
    expect(stuck([fail("edit_list", "x"), ok("edit_list"), fail("edit_list", "x")])).toBe(false);
  });
  it("counts the last n steps only", () => {
    const f = fail("a", "x");
    expect(stuck([f, f, ok("b"), f], 2)).toBe(false);
    expect(stuck([ok("b"), f, f, f], 3)).toBe(true);
    expect(stuck([f, f, f], 4)).toBe(false);
  });
});

describe("the assistant's loop", () => {
  it("takes the tools away after the same failure twice, and ends on words", async () => {
    const { MockLanguageModelV4 } = await import("ai/test");
    const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
    const offered: number[] = [];
    const mock = new MockLanguageModelV4({
      modelId: "mock",
      doGenerate: (async (o: { tools?: unknown[]; toolChoice?: { type: string } }) => {
        offered.push(o.tools?.length ?? 0);
        return o.toolChoice?.type === "none" || !o.tools?.length
          ? { content: [{ type: "text", text: "I can't: there is no app called nope." }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }
          : { content: [{ type: "tool-call", toolCallId: `c${offered.length}`, toolName: "edit_list", input: JSON.stringify({ app: "nope", list: "x", add: {} }) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] };
      }) as never,
    });
    const r = await assistant({ model: mock as never })!.generate({ prompt: "add to nope" });
    expect(r.steps).toHaveLength(3); // fail, fail, then words
    expect(r.text).toMatch(/no app called nope/);
    expect(offered[0]).toBeGreaterThan(0);
    expect(offered[2]).toBe(0);
  });
});
