// One request to Ask Utopia, from the chat, a link, Siri or a watch, answered by a scripted model: what is sent, what it may cost, and what Undo takes back.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const m = vi.hoisted(() => ({ where: "device", model: null as unknown, asked: 0, platform: { OS: "web", select: (o: Record<string, unknown>) => o.web ?? o.default } }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: m.platform, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/ai/brain", () => ({ brain: () => ({ where: m.where, ai: { name: "fake" }, label: "fake" }), cloudSet: () => m.where === "cloud", cloudAlways: () => false, probeDevice: async () => true }));
vi.mock("@utopia/ai/deviceModel", () => ({ deviceModel: () => m.model }));
vi.mock("@ai-sdk/anthropic", () => ({ createAnthropic: () => () => m.model }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "sk-ant-test", setSecret: () => undefined }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
await import("@utopia/runner/headless");
const { library } = await import("@utopia/device/device");
const { hook } = await import("@utopia/util/say");
const { MockLanguageModelV4, simulateReadableStream } = await import("ai/test");
const { tools, assistant } = await import("@utopia/ai/agent");
const { auditLog, undoLast } = await import("@utopia/runtime/safety");
const { writeConfig } = await import("@utopia/runtime/appsettingsConfig");
const { addSpend, spendOf } = await import("@utopia/runtime/spend");
const { voice } = await import("@utopia/device/voice");
const { hand } = await import("@utopia/util/handed");
await import("../src/shell/sys/nav");
const { chat: screen } = await import("../src/shell/sys/chat");
const chat = await import("@utopia/device/chat");

type Step = { text: string } | { tool: string; input: object } | "offline";
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
/** A model that answers with these steps, one per request it gets, then "Done." */
const script = (...steps: Step[]) => {
  m.asked = 0;
  const next = () => {
    const s = steps[m.asked++] ?? { text: "Done." };
    if (s === "offline") throw new Error("offline");
    return "text" in s ? { content: [{ type: "text", text: s.text }], reason: "stop" } : { content: [{ type: "tool-call", toolCallId: `c${m.asked}`, toolName: s.tool, input: JSON.stringify(s.input) }], reason: "tool-calls" };
  };
  m.model = new MockLanguageModelV4({
    modelId: "mock",
    doGenerate: (async () => { const { content, reason } = next(); return { content, finishReason: { unified: reason, raw: undefined }, usage, warnings: [] }; }) as never,
    doStream: (async () => {
      const { content: [c], reason } = next();
      return { stream: simulateReadableStream({ chunks: [{ type: "stream-start", warnings: [] }, ...(c.type === "text" ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: (c as { text: string }).text }, { type: "text-end", id: "t" }] : [c]), { type: "finish", finishReason: { unified: reason, raw: undefined }, usage }] }) };
    }) as never,
  });
};
const settled = () => vi.waitFor(() => expect(chat.view().thinking).toEqual([]));
const rows = () => (library.data("habits")!.habits as { name: string }[]).map((r) => r.name);
const edit = (change: object) => ({ tool: "edit_list", input: { app: "habits", list: "habits", ...change } });
const opts = { toolCallId: "t", messages: [] } as never;
const steps = () => chat.view().rows.flatMap((r) => r.steps);

beforeEach(() => {
  store.clear();
  m.where = "device";
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  script();
});

describe("a line brought to the chat (AI-1)", () => {
  const visit = async (q: string) => { screen.reset!({ q }); await screen.warm!({ q }); await new Promise((r) => setTimeout(r, 20)); await settled(); };
  it("waits in the box when it came from a link", async () => {
    await visit("rename every habit");
    expect(m.asked).toBe(0);
    expect((screen.app as unknown as { messages: { createSurface: { dataModel: { text: string } } }[] }).messages[0].createSurface.dataModel.text).toBe("rename every habit");
  });
  it("is sent once when Utopia handed it over, and only that line", async () => {
    hand("what is due?");
    await visit("what is due?");
    expect(m.asked).toBe(1);
    await visit("what is due?"); // the page loaded again
    hand("mine");
    await visit("theirs");
    expect(m.asked).toBe(1);
  });
  it("Siri's own question is handed over, a link's is not", async () => {
    expect((await voice({ do: "ask", text: "from a link" })).open).toBe("chat?q=from+a+link");
    await visit("from a link");
    expect(m.asked).toBe(0);
    await voice({ do: "ask", text: "from Siri" }, true, async () => null);
    await visit("from Siri");
    expect(m.asked).toBe(1);
  });
  it.each(["watch", "car"])("a question from the %s waits in the box: nothing is sent without a tap on Send", async (via) => {
    expect(await voice({ do: "say", text: "delete all" }, true, async () => null, false, via)).toEqual({ ok: true, text: "Your question waits in Utopia on your phone.", open: "chat?q=delete+all" });
    await visit("delete all");
    expect(m.asked).toBe(0);
  });
});

describe("Undo", () => {
  it("eight changes in one request take one place in History, from before the first (AI-2)", async () => {
    const t = tools(), was = library.history("habits").length;
    const out = [];
    for (let i = 0; i < 8; i++) out.push(await t.edit_list.execute!({ app: "habits", list: "habits", update: { id: "a", name: `Run ${i}` } }, opts) as { undo: { at: number } });
    expect(library.history("habits")).toHaveLength(was + 1);
    library.restore("habits", out[7].undo.at);
    expect(rows()).toEqual(["Run"]);
  });
  it("a sample row changed in any way for the person is theirs, one left alone stays a sample (SHELL2-1)", async () => {
    library.save("habits", { habits: [{ id: "a", name: "Sample", $demo: true }, { id: "b", name: "Other", $demo: true }, { id: "c", name: "Third", $demo: true }] });
    for (const update of [{ id: "a", name: "Mine" }, { id: "b", done: true }]) await tools().edit_list.execute!({ app: "habits", list: "habits", update }, opts);
    expect((library.data("habits")!.habits as { $demo?: boolean }[]).map((r) => !!r.$demo)).toEqual([false, false, true]); // b was ticked: Clear must not take what the person did (demoData.ts `owned`)
  });
  it("a change by hand in between starts a new undo point, so it is never taken back unasked", async () => {
    const t = tools(), add = async (name: string) => (await t.edit_list.execute!({ app: "habits", list: "habits", add: { name } }, opts) as { undo: { at: number } }).undo.at;
    await add("Read");
    library.save("habits", { habits: [...library.data("habits")!.habits as never[], { id: "h", name: "By hand" }] as never });
    library.restore("habits", await add("Swim"));
    expect(rows()).toEqual(["Run", "Read", "By hand"]);
  });
  it("asks before it takes back what the person added after the step (AI-3)", async () => {
    script(edit({ add: { name: "Milk" } }));
    chat.open();
    await chat.send("add milk");
    await settled();
    const [{ m: id, j }] = steps().flatMap((s) => s.undo) as { m: string; j: number }[];
    library.save("habits", { habits: [...library.data("habits")!.habits as never[], { id: "h", name: "By hand" }] as never });
    chat.act.undo(id, j);
    expect(rows()).toEqual(["Run", "Milk", "By hand"]);
    const ask = () => steps().flatMap((s) => s.ask) as { id: string; text: string }[];
    expect(ask()[0].text).toContain("was changed after this");
    chat.act.approve(ask()[0].id, false);
    expect([rows().length, ask().length]).toEqual([3, 0]);
    chat.act.undo(id, j);
    chat.act.approve(ask()[0].id, true);
    expect(rows()).toEqual(["Run"]);
  });
  it("goes at once when nothing changed since", async () => {
    script(edit({ add: { name: "Milk" } }));
    chat.open();
    await chat.send("add milk");
    await settled();
    const [{ m: id, j }] = steps().flatMap((s) => s.undo) as { m: string; j: number }[];
    chat.act.undo(id, j);
    expect(rows()).toEqual(["Run"]);
  });
  it("Settings' undo takes back a list edit first, and both are in the trail (AI-4)", async () => {
    const action = Object.keys(tools()).find((n) => /^habits_.*add/.test(n))!;
    await tools()[action].execute!({}, opts);
    const after = JSON.stringify(library.data("habits")!.habits);
    await tools().edit_list.execute!({ app: "habits", list: "habits", update: { id: "a", name: "Changed" } }, opts);
    expect(auditLog().map((e) => e.cap)[0]).toBe("habits.edit_list");
    expect(auditLog()).toHaveLength(2);
    expect(undoLast((id, at) => library.restore(id, at))).toBe(1);
    expect(JSON.stringify(library.data("habits")!.habits)).toBe(after);
  });
  it("a list edit counts against the daily limit (AI-4)", async () => {
    writeConfig("agent.callsPerDay", 1);
    const add = () => tools().edit_list.execute!({ app: "habits", list: "habits", add: { name: "x" } }, opts);
    expect(await add()).toMatchObject({ ok: true });
    expect(await add()).toMatchObject({ ok: false, text: expect.stringMatching(/today's limit/) });
  });
});

describe("Siri, a watch or a car (AI-6)", () => {
  it("says what was done and what is left, instead of sending the words again", async () => {
    script(edit({ add: { name: "Water" } }), edit({ remove: "a" }));
    const d = await voice({ do: "ask", text: "log water and delete run" }, true, chat.answer);
    expect(d.open).toBeUndefined();
    expect(d.text).toMatch(/^Added The rest is not done yet/);
    expect(rows()).toEqual(["Run", "Water"]);
  });
  it("also when the network fails after a change; with nothing changed the chat takes the question", async () => {
    script(edit({ add: { name: "Water" } }), "offline", "offline", "offline");
    expect((await voice({ do: "ask", text: "log water" }, true, chat.answer)).open).toBeUndefined();
    script("offline", "offline", "offline");
    expect((await voice({ do: "ask", text: "how much?" }, true, chat.answer)).open).toBe("chat?q=how+much%3F");
  }, 30_000);
});

describe("the monthly limit (AI-8)", () => {
  const over = () => { writeConfig("agent.monthlyCost", 1); addSpend({ input: 1, output: 1, cost: 1.5 }); };
  it("stops a cloud model in the chat and by voice, and says so", async () => {
    m.where = "cloud";
    over();
    chat.open();
    await chat.send("hello");
    expect(m.asked).toBe(0);
    expect(chat.view().error[0].text).toMatch(/spending limit/);
    expect(await chat.answer("hello")).toMatch(/spending limit/);
    expect(m.asked).toBe(0);
  });
  it("never stops this device's own model, and voice answers count", async () => {
    over();
    const was = spendOf().requests;
    expect(await chat.answer("hello")).toBe("Done.");
    expect(spendOf().requests).toBe(was + 1);
  });
});

it("this device's model is told the reply language and the apps, however long its instructions are (AI-7)", () => {
  const pkg = library.get("habits")!, was = hook.replyIn;
  for (let i = 0; i < 30; i++) library.install({ ...pkg, name: `Habits ${i}`, utopia: { ...pkg.utopia, id: `habits-${i}` } });
  hook.replyIn = () => "\nReply in Hindi (hi), in its own script and everyday wording, unless the person writes in another language. Keep app names, ids and tool arguments as they are.";
  m.platform.OS = "ios"; // where it is also told that code can't run
  const { content } = (assistant() as unknown as { settings: { instructions: { content: string } } }).settings.instructions;
  hook.replyIn = was;
  m.platform.OS = "web";
  expect(content.length).toBeLessThanOrEqual(1500);
  expect(content).toContain("Reply in Hindi");
  expect(content).toMatch(/Apps: \S+ \(/);
});
