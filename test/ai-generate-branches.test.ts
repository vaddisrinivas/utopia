// What generate() does today, every branch. The builders it can hand over to are stand-ins; the checks on the reply are real.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cancelled, client, generate, NeedsKey, onDevice, Talk, type AI, type GenerateOptions } from "@utopia/ai/ai";
import { toolApps } from "@utopia/tools/app";
import "@utopia/device/device";

const h = vi.hoisted(() => ({
  guide: "", model: "", blocks: [] as string[], unmet: [] as string[], notes: [] as string[],
  specFirst: vi.fn(), patchSpec: vi.fn(), build: vi.fn(), intent: vi.fn(), nearest: vi.fn(), toIntent: vi.fn(),
}));
vi.mock("@utopia/ai/guide", () => ({ guideFor: () => h.guide, modelGuide: () => h.model, blocksFor: () => h.blocks, unmet: () => h.unmet }));
vi.mock("@utopia/ai/specfirst", () => ({ specFirst: h.specFirst }));
vi.mock("@utopia/ai/specedit", () => ({ patchSpec: h.patchSpec, build: h.build }));
vi.mock("@utopia/ai/intentgen", () => ({ generateFromIntent: h.intent }));
vi.mock("@utopia/ai/intentbase", () => ({ nearest: h.nearest, appToIntent: h.toIntent }));
vi.mock("@utopia/ai/selfcheck", async (real) => ({ ...(await real<object>()), editNotes: () => h.notes }));

type O = Record<string, any>;
const valid = toolApps().find((a) => a.utopia.id === "tool-wc") as O;
const copy = (over: O = {}) => ({ ...structuredClone(valid), ...over });
const json = JSON.stringify(valid);
/** A model that answers in order; `sent` is what it was asked. */
function scripted(...replies: string[]) {
  const sent: O[] = [];
  const ai: AI = { name: "scripted", reply: async (messages, effort, system, schema) => { sent.push({ messages: structuredClone(messages), effort, system, schema }); return replies.shift() ?? ""; } };
  return { ai, sent };
}
/** Runs it and keeps what it said on the way. */
async function run(ai: AI, base?: O, o: GenerateOptions = {}, description = "count words") {
  const said: string[] = [];
  const out = await generate(ai, description, base as never, (s) => said.push(s), o).then((app) => ({ app: app as O, error: undefined as Error | undefined }), (error: Error) => ({ app: undefined as O | undefined, error }));
  return { ...out, said };
}
const plain = { specFirst: false };
const filled = JSON.stringify({ name: "Run Log", icon: "🏃", color: "#22aa66", category: "Fitness", desc: "Log runs.", item: "run", items: "runs", kind: "log", tip: "Log each run.", fields: [{ key: "Route", label: "Route", type: "text", options: [], unit: "" }], seed: [["Park loop"]] });

beforeEach(() => {
  h.guide = h.model = ""; h.blocks = []; h.unmet = []; h.notes = [];
  for (const f of [h.specFirst, h.patchSpec, h.build, h.intent, h.nearest, h.toIntent]) f.mockReset();
});

describe("a small model", () => {
  const small = (ai: AI) => ({ ...ai, small: true });
  it("cannot change an app", async () => {
    const r = await run(small(scripted().ai), copy());
    expect(r.error).toBeInstanceOf(NeedsKey);
    expect(r.error!.message).toBe("Changing an app needs your own AI key or server. Add one, then try again.");
  });
  it("makes a new one the guided way", async () => {
    const r = await run(small(scripted(filled).ai));
    expect([r.app!.name, r.said]).toEqual(["Run Log", ["Sketching…"]]);
  });
});

describe("an app with a spec", () => {
  it("is changed through its spec", async () => {
    const spec = { id: "new" }, seen: unknown[] = [], fixes: string[] = [];
    h.patchSpec.mockResolvedValue(spec);
    h.build.mockReturnValue({ pkg: copy({ name: "Built" }), fixes: ["mended"] });
    const r = await run(scripted().ai, copy(), { spec: { id: "old" } as never, onSpec: (s) => seen.push(s), fixes });
    expect([r.app!.name, r.said, seen, fixes, h.patchSpec.mock.calls[0].slice(1)]).toEqual(["Built", ["Remixing…"], [spec], ["mended"], [{ id: "old" }, "count words"]]);
    expect((await run(scripted().ai, copy(), { spec: {} as never })).app!.name).toBe("Built");
  });
  it("falls back to the whole file when the patch fails, but not when the account is out", async () => {
    h.patchSpec.mockRejectedValue(new Error("no such field"));
    const r = await run(scripted(json).ai, copy(), { spec: {} as never });
    expect([r.app!.utopia.id, r.said]).toEqual(["tool-wc", ["Remixing…", "Remixing…"]]);
    h.patchSpec.mockRejectedValue(new Error("quota exceeded"));
    expect((await run(scripted(json).ai, copy(), { spec: {} as never })).error!.message).toBe("quota exceeded");
  });
  it("is not asked when the spec way is off", async () => {
    await run(scripted(json).ai, copy(), { spec: {} as never, specFirst: false });
    expect(h.patchSpec).not.toHaveBeenCalled();
  });
});

describe("the intent path", () => {
  it("starts from the nearest verified app when there is one", async () => {
    h.intent.mockResolvedValue(copy({ name: "From intent" }));
    h.nearest.mockReturnValue({ near: 1 });
    h.toIntent.mockReturnValue({ intent: 1 });
    const r = await run(scripted().ai, undefined, { intent: true, catalog: [valid as never] });
    expect([r.app!.name, r.said, h.intent.mock.calls[0].slice(1)]).toEqual(["From intent", ["Imagining…"], ["count words", { rounds: 2, base: { intent: 1 } }]]);
  });
  it("starts from nothing without a catalog, or when the nearest cannot be read back", async () => {
    h.intent.mockResolvedValue(copy());
    await run(scripted().ai, undefined, { intent: true });
    h.nearest.mockReturnValue({ near: 1 });
    h.toIntent.mockReturnValue(null);
    await run(scripted().ai, undefined, { intent: true, catalog: [] });
    expect(h.intent.mock.calls.map((c) => c[2])).toEqual([{ rounds: 2, base: undefined }, { rounds: 2, base: undefined }]);
  });
  it("falls through when it cannot build, but not when the account is out", async () => {
    h.intent.mockRejectedValue(new Error("cannot"));
    const r = await run(scripted(json).ai, undefined, { intent: true, ...plain });
    expect([r.app!.utopia.id, r.said]).toEqual(["tool-wc", ["Imagining…", "Imagining…"]]);
    h.intent.mockRejectedValue(new Error("Unauthorized"));
    expect((await run(scripted(json).ai, undefined, { intent: true })).error!.message).toBe("Unauthorized");
  });
});

describe("a new list app", () => {
  it("comes from the small spec, handed on with its fixes", async () => {
    const seen: unknown[] = [], fixes: string[] = [], confirm = async () => null, probe = async () => [];
    h.specFirst.mockResolvedValue({ pkg: copy({ name: "Listed" }), fixes: ["f"], spec: { s: 1 } });
    const r = await run(scripted().ai, undefined, { onSpec: (s) => seen.push(s), fixes, bestOf: 3, probe, confirm });
    expect([r.app!.name, r.said, seen, fixes]).toEqual(["Listed", ["Imagining…"], [{ s: 1 }], ["f"]]);
    expect(h.specFirst.mock.calls[0].slice(1)).toEqual(["count words", undefined, { n: 3, probe, confirm }]);
    h.specFirst.mockResolvedValue({ pkg: copy(), fixes: [] });
    await run(scripted().ai, undefined, { onSpec: (s) => seen.push(s) });
    expect(seen).toHaveLength(1);
  });
  it("is written whole when the spec way gives an error or throws, but not when the account is out", async () => {
    h.specFirst.mockResolvedValue({ error: "no" });
    expect((await run(scripted(json).ai)).app!.utopia.id).toBe("tool-wc");
    h.specFirst.mockRejectedValue(new Error("boom"));
    expect((await run(scripted(json).ai)).said).toEqual(["Imagining…", "Imagining…"]);
    h.specFirst.mockRejectedValue(new Error("billing problem"));
    expect((await run(scripted(json).ai)).error!.message).toBe("billing problem");
  });
  it("is written whole from the start when it needs a special block, with that block's guide", async () => {
    h.guide = "GUIDE";
    const { ai, sent } = scripted(json);
    await run(ai);
    expect(h.specFirst).not.toHaveBeenCalled();
    expect(sent[0].messages[0].content.endsWith("\n\nGUIDE")).toBe(true);
    expect([sent[0].messages.length, sent[0].effort]).toEqual([1, "medium"]);
  });
});

describe("writing the whole file", () => {
  it("a change also gets the data model reference", async () => {
    h.model = "MODEL";
    const { ai, sent } = scripted(json);
    await run(ai, copy(), plain);
    expect(sent[0].messages[0].content.endsWith("\n\nData model reference (relations, rules, states):\nMODEL")).toBe(true);
  });

  it("talk is handed to the person, not treated as a bad file", async () => {
    const say = { say: "Which one?", ask: ["a", 2, "b", "c"], options: [{ name: "n1", tradeoff: "t" }, { name: 5 }, null, { name: "n2" }, { name: "n3" }], notAFit: true };
    const talk = (await run(scripted(JSON.stringify(say)).ai, undefined, plain)).error as Talk;
    expect(talk).toBeInstanceOf(Talk);
    expect([talk.say, talk.ask, talk.options, talk.notAFit]).toEqual(["Which one?", ["a", "b"], [{ name: "n1", tradeoff: "t" }, { name: "n2", tradeoff: "" }], true]);
    const only = (await run(scripted(JSON.stringify({ ask: ["why?"], options: "no", notAFit: "yes" })).ai, undefined, plain)).error as Talk;
    expect([only.say, only.ask, only.options, only.notAFit]).toEqual(["", ["why?"], [], false]);
  });

  it("repairs what code can, and says what it repaired", async () => {
    const fixes: string[] = [];
    const r = await run(scripted(JSON.stringify(copy({ extra: 1, utopia: { ...valid.utopia, nonsense: true } }))).ai, undefined, { ...plain, fixes });
    expect([r.app!.utopia.id, fixes]).toMatchSnapshot();
  });

  it("reads a reply in the second format and keeps it in the running shape", async () => {
    const two = readFileSync("apps/habits.utopia.json", "utf8");
    const r = await run(scripted(two, two, two).ai, undefined, plain);
    expect([JSON.parse(two).spec, r.app!.spec, r.app!.utopia.id]).toEqual(["2", undefined, "habits"]);
  });

  it("sends an unreadable or broken reply back with what is wrong, three times, then tries the guided way", async () => {
    const { ai, sent } = scripted("not json", JSON.stringify(copy({ messages: [] })), "nope", filled);
    const r = await run(ai, undefined, plain);
    expect([r.app!.name, r.said]).toEqual(["Run Log", ["Imagining…", "Fixing 1…", "Fixing 2…", "Sketching…"]]);
    expect([sent[1].messages.at(-1), sent[2].messages.at(-1), sent[2].messages.length]).toMatchSnapshot();
  });

  it("says what is wrong when nothing works", async () => {
    const r = await run(scripted("x", "x", "x", "y", "y").ai, undefined, plain);
    expect(r.error!.message).toMatchSnapshot();
    h.blocks = ["Scene3D"]; // a request for a special block never becomes a plain list
    const special = scripted("x", "x", "x", filled);
    expect((await run(special.ai, undefined, plain)).error!.message).toMatch(/^Could not build a valid app — try describing it differently\.\n/);
    expect(special.sent).toHaveLength(3);
    expect((await run(scripted("x", "x", "x", filled).ai, copy(), plain)).said).toEqual(["Remixing…", "Fixing 1…", "Fixing 2…"]);
  });

  it("a change may not touch what the app protects", async () => {
    const id = Object.keys(valid.utopia.actions)[0];
    const base = copy({ utopia: { ...valid.utopia, about: { protected: [`action:${id}`] } } });
    const moved = copy({ utopia: { ...base.utopia, actions: { ...valid.utopia.actions, [id]: [{ toast: "other" }] } } });
    const { ai, sent } = scripted(JSON.stringify(moved), JSON.stringify(base));
    const r = await run(ai, base, plain);
    expect(r.app).toEqual(base);
    expect(sent[1].messages.at(-1).content).toMatchSnapshot();
  });

  it("warnings get one repair round: what was asked for, lint, changed labels, edit notes", async () => {
    const renamed = copy();
    const button = renamed.messages.flatMap((m: O) => m.createSurface?.components ?? m.updateComponents?.components ?? []).find((c: O) => c.component === "Text" && typeof c.text === "string");
    button.text = "Another word";
    renamed.utopia.actions.unused = [{ toast: "hi" }];
    h.unmet = ["not what was asked"]; h.notes = ["an edit note"];
    const base = copy({ utopia: { ...valid.utopia, about: { purpose: "count" } } });
    const change = scripted(JSON.stringify(renamed), JSON.stringify(renamed));
    const changed = await run(change.ai, base, plain);
    expect([changed.app!.utopia.about, change.sent.length, change.sent[1].messages.at(-1).content]).toMatchSnapshot("a change");
    const fresh = scripted(JSON.stringify(renamed), json);
    expect((await run(fresh.ai, undefined, plain)).app).toEqual(valid);
    expect(fresh.sent[1].messages.at(-1).content).toMatchSnapshot("a new app");
  });

  it("a clean file that does nothing when played gets the repair round too", async () => {
    const notes = [["nothing happened"], []], probe = vi.fn(async () => notes.shift()!);
    const { ai, sent } = scripted(json, json);
    const r = await run(ai, undefined, { ...plain, probe });
    expect([r.app!.utopia.id, probe.mock.calls.length, sent[1].messages.at(-1).content]).toMatchSnapshot();
    const broke = await run(scripted(json).ai, undefined, { ...plain, probe: async () => { throw new Error("no host"); } });
    expect(broke.app).toEqual(valid);
    h.unmet = ["warned"];
    const warned = vi.fn(async () => []);
    await run(scripted(json, json).ai, undefined, { ...plain, probe: warned });
    expect(warned).toHaveBeenCalledTimes(1); // not on the file with warnings, only on the repaired one
  });

  it("the first good file stands when the repair rounds break it", async () => {
    h.unmet = ["warned"];
    expect((await run(scripted(json, "x", "x").ai, undefined, plain)).app).toEqual(valid);
    for (const second of [() => { throw new Error("Reply was cut off"); }, () => '{"say": "Which kind?", "ask": ["a or b?"]}']) { // the repair can't be asked, or only talks back
      let n = 0;
      expect((await run({ name: "m", reply: async () => (n++ ? second() : json) }, undefined, plain)).app).toEqual(valid);
    }
  });

  it("Cancel on the confirm screen builds nothing and asks no more", async () => {
    h.specFirst.mockResolvedValue({ cancelled: true });
    const { ai, sent } = scripted(json);
    expect((await run(ai)).error).toBeInstanceOf(Cancelled);
    expect(sent).toEqual([]);
  });
});

describe("the AI set up on this device", () => {
  it("a browser whose own model can't run has none", async () => {
    vi.stubGlobal("LanguageModel", { availability: async () => "unavailable" });
    expect(await onDevice()).toBe("");
    vi.stubGlobal("LanguageModel", { availability: async () => "downloadable" });
    expect(await onDevice()).toBe("downloadable");
    vi.unstubAllGlobals();
  });
  it("a server that answers 200 with only an error says its reason", async () => {
    const net = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response('{"error":{"message":"model not loaded"}}', { status: 200 }));
    await expect(client("", "m", "http://127.0.0.1:9/v1")!.reply([{ role: "user", content: "hi" }], "low")).rejects.toThrow("model not loaded");
    net.mockRestore();
  });
});
