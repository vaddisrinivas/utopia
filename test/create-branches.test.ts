// What the Create screen is given today, state by state. The library, the model and the catalog are stand-ins.
import { beforeEach, describe, expect, it, vi } from "vitest";

type O = Record<string, any>;
const h = vi.hoisted(() => ({
  ai: null as O | null, url: "", installed: {} as O, listed: [] as O[], tools: [] as O[],
  review: { asks: [] as string[], problems: [] as string[] }, parsed: {} as O, generate: vi.fn(),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => undefined }));
vi.mock("@utopia/core/ui", async (real) => ({ ...(await real<object>()), toast: () => undefined }));
vi.mock("../src/shell/incoming", () => ({ take: () => undefined }));
vi.mock("../src/shell/sys/nav", () => ({ getAndOpen: async () => undefined, have: async () => undefined }));
vi.mock("@utopia/device/device", async (real) => {
  const d = await real<O>();
  return { ...d, library: { ...d.library, ai: () => h.ai, aiUrl: () => h.url, get: (id: string) => h.installed[id], keep: () => undefined, setAiUrl: () => undefined } };
});
vi.mock("@utopia/ai/ai", async (real) => ({ ...(await real<object>()), generate: h.generate, onDevice: async () => "" }));
vi.mock("@utopia/ai/aiedit", () => ({ WHY: "why", review: () => h.review }));
vi.mock("@utopia/ai/specedit", () => ({ confirmView: (spec: O, asked: string) => ({ spec: spec.id, asked }), editSpec: (s: O) => s }));
vi.mock("@utopia/ai/selfcheck", () => ({ probeNotes: async () => [] }));
vi.mock("@utopia/runtime/bundled", () => ({ PRESET_BASE: { "p-two": "p-base" }, catalog: async () => h.listed }));
vi.mock("@utopia/runtime/toolhost", () => ({ toolApps: () => h.tools }));
vi.mock("@utopia/runtime/toolload", () => ({ catalogDenied: async () => new Set(["off-app"]) }));
vi.mock("../src/shell/create/reply", () => ({ parseReply: () => h.parsed, promptText: () => "", fixRequest: () => "" }));

const { Talk, NeedsKey } = await import("@utopia/ai/ai");
await import("../src/shell/sys/create");
const { scope } = await import("../src/shell/capabilities");
const names = ["create", "create.send", "create.blank", "create.family", "create.chatbot", "create.check", "create.confirmDone"];
const sys = scope(names, true);
const op = (name: string, a: O = {}) => sys.run(`create.${name}`, a as never) as Promise<unknown>;
/** The screen's data, without the parts that are not shown. */
const shown = () => Object.fromEntries(Object.entries(sys.state().create as O).filter(([, v]) => v.length));
const open = async (params: O = {}) => { sys.reset(params as never); await sys.warm(); };
const app = (id: string, over: O = {}) => ({ name: id, spec: undefined, utopia: { id, icon: "fire", color: "#112233", category: "Fitness" }, messages: [], ...over });

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  h.ai = null; h.url = ""; h.installed = {}; h.listed = []; h.tools = []; h.review = { asks: [], problems: [] }; h.parsed = {};
  h.generate.mockReset();
});

describe("the templates", () => {
  it("lists families, with the no-key note", async () => {
    h.listed = [app("habit-one")];
    h.tools = [app("tool-x", { utopia: { id: "tool-x", category: "Tools" } }), app("off-app"), app("habit-one")];
    await open();
    expect(shown()).toMatchSnapshot();
  });

  it("a family's apps: those with other ways first, then Open or Get", async () => {
    h.ai = { name: "Claude" };
    h.listed = [app("p-none"), app("p-base", { description: "Words" }), app("p-two")];
    h.installed["p-none"] = app("p-none");
    await open();
    const id = (sys.state().create as O).templates[0].families[0].id;
    await op("family", { id });
    expect(shown()).toMatchSnapshot();
  });
});

describe("the pasted chatbot path", () => {
  it("is the empty state without a key, and for an idea", async () => {
    await open({ d: "an idea" });
    expect(shown()).toMatchSnapshot();
  });

  it("shows one problem, several problems, a message and warnings", async () => {
    await open({ d: "x" });
    h.parsed = { errors: ["bad"], warnings: [], message: "said" };
    await op("check", { reply: "r" });
    expect(shown()).toMatchSnapshot("one problem");
    h.parsed = { errors: ["bad", "worse"], warnings: ["w"] };
    await op("check", { reply: "r" });
    expect(shown()).toMatchSnapshot("two problems, warnings without an app");
    h.parsed = { errors: [], warnings: ["careful"], pkg: app("made") };
    await op("check", { reply: "r" });
    expect(shown()).toMatchSnapshot("an app with a warning");
    h.parsed = { errors: [], warnings: [], pkg: app("made") };
    await op("check", { reply: "r" });
    expect(shown()).toMatchSnapshot("a clean app");
  });

  it("asks about the app being changed, and with a key offers the way back", async () => {
    h.installed.mine = app("mine");
    h.ai = { name: "Claude" };
    await open({ base: "mine" });
    await op("chatbot", { on: true });
    expect(shown()).toMatchSnapshot();
  });
});

describe("talking", () => {
  beforeEach(() => void (h.ai = { name: "Claude" }));

  it("starts with ideas, or with the app to change", async () => {
    await open({ d: "x" });
    expect(shown()).toMatchSnapshot("new");
    h.installed.mine = app("mine");
    await open({ base: "mine" });
    expect(shown()).toMatchSnapshot("changing");
  });

  it("is skipped while a family is open", async () => {
    h.listed = [app("a")];
    await open();
    await op("family", { id: (sys.state().create as O).templates[0].families[0].id });
    expect(Object.keys(shown())).toEqual(["templates"]);
  });

  it("shows the status while building, then the draft to install", async () => {
    let done!: (v: O) => void;
    h.generate.mockImplementation((_ai, _m, _base, status) => (status("Imagining…"), new Promise((r) => (done = r))));
    await open({ d: "x" });
    const sent = op("send", { text: "make it" });
    await vi.waitFor(() => expect(h.generate).toHaveBeenCalled());
    expect(shown()).toMatchSnapshot("building");
    done(app("new-app"));
    await sent;
    h.review = { asks: ["network: x", "camera"], problems: [] };
    expect(shown()).toMatchSnapshot("built");
    h.review = { asks: [], problems: ["cannot"] };
    expect(shown()).toMatchSnapshot("built with a problem");
  });

  it("a change shows the app before and asks for approval", async () => {
    h.installed.mine = app("mine");
    h.generate.mockResolvedValue(app("mine", { name: "mine 2" }));
    await open({ base: "mine" });
    await op("send", { text: "rename" });
    expect(shown()).toMatchSnapshot();
  });

  it("shows the model talking, with and without its choices", async () => {
    h.generate.mockRejectedValue(new Talk("Which?", ["a?"], [{ name: "n", tradeoff: "t" }], true));
    await open({ d: "x" });
    await op("send", { text: "one" });
    expect(shown()).toMatchSnapshot("full");
    h.generate.mockRejectedValue(new Talk("Hm"));
    await op("send", { text: "two" });
    expect(shown()).toMatchSnapshot("bare");
  });

  it("shows an error, with the key button only when a key would help", async () => {
    h.generate.mockRejectedValue(new Error("broke"));
    await open({ d: "x" });
    await op("send", { text: "one" });
    expect((shown().talk as O[])[0]).toMatchObject({ error: [{ text: "broke" }], errorKey: [] });
    h.generate.mockRejectedValue(new NeedsKey("need a key"));
    await op("send", { text: "two" });
    expect((shown().talk as O[])[0]).toMatchObject({ error: [{ text: "need a key" }], errorKey: [{}] });
  });

  it("shows the confirm screen while a spec waits", async () => {
    h.generate.mockImplementation((_ai, _m, _base, _status, o) => o.confirm({ id: "S" }).then(() => app("late")));
    await open({ d: "x" });
    const sent = op("send", { text: "track" });
    await vi.waitFor(() => expect((sys.state().create as O).confirm).toHaveLength(1));
    expect(shown()).toMatchSnapshot();
    await op("confirmDone", { ok: false });
    await sent;
  });

  it("the device's own model is left to the paste path", async () => {
    h.url = "device";
    await open({ d: "x" });
    expect(Object.keys(shown())).toEqual(["bot"]);
  });
});

describe("a late answer", () => {
  beforeEach(() => void (h.ai = { name: "Claude" }));

  it.each(["answer", "failure"])("to a conversation that is gone is dropped (%s)", async (kind) => {
    let done!: (v: O) => void, fail!: (e: Error) => void, status!: (s: string) => void, confirm!: (s: O) => Promise<unknown>;
    h.generate.mockImplementation((_ai, _m, _base, onStatus, o) => ((status = onStatus), (confirm = o.confirm), new Promise((ok, no) => { done = ok; fail = no; })));
    await open({ d: "x" });
    const sent = op("send", { text: "old" });
    await vi.waitFor(() => expect(h.generate).toHaveBeenCalled());
    await open({ d: "y" });
    status("Imagining…");
    await expect(confirm({ id: "S" })).resolves.toBeNull();
    if (kind === "answer") done(app("old-app"));
    else fail(new Error("old error"));
    await sent;
    expect((shown().talk as O[])[0]).toMatchObject({ said: [], status: [], error: [], preview: [] });
  });

  it("that changes nothing keeps the draft and its spec, on the device's model too", async () => {
    h.url = "device";
    const draft = app("kept"), specs: unknown[] = [];
    h.generate.mockImplementation(async (_ai, _m, base, _s, o) => (specs.push(o.spec), o.onSpec({ n: specs.length }), base ?? draft));
    await open({ d: "x" });
    for (const text of ["one", "two", "three", " "]) await op("send", { text });
    expect(specs).toEqual([undefined, { n: 1 }, { n: 1 }]); // the same app back keeps the spec it had
  });
});

it("install is not offered while the draft is being changed", async () => {
  h.ai = { name: "Claude" };
  h.generate.mockResolvedValueOnce(app("d")).mockImplementationOnce((_ai, _m, _base, status) => (status("Remixing…"), new Promise(() => undefined)));
  await open({ d: "x" });
  await op("send", { text: "one" });
  void op("send", { text: "two" });
  await vi.waitFor(() => expect(h.generate).toHaveBeenCalledTimes(2));
  expect((shown().talk as O[])[0]).toMatchObject({ install: [], status: [{ text: "Remixing…" }] });
});
