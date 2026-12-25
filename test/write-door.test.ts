// @vitest-environment jsdom
// The one write door (library.change): it edits the data as it is now, and a write the device refuses is reported, never said to be done.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));
const said: string[] = [];
vi.doMock("@utopia/sync/files", async (orig) => ({ ...(await orig<object>()), pickText: async () => "title\nrice" }));
vi.doMock("@utopia/core/ui", async (orig) => ({ ...(await orig<object>()), toast: (m: string) => void said.push(m) }));
vi.doMock("@utopia/blocks/noteNotion", async (orig) => ({ ...(await orig<object>()), notionToNotes: () => [{ id: "n1", title: "from Notion" }] }));
const { library } = await import("@utopia/device/device");
const { listen } = await import("@utopia/util/changes");
const { CATALOG_ID } = await import("@utopia/runtime/package");
const { parseV1 } = await import("./support/v1");

const app = (id: string) => parseV1({ name: "Groceries", description: "", utopia: { v: 1, id, lists: { items: { title: "text", done: "boolean" } } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const rows = () => (library.data("g")?.items ?? []) as { id: string; title?: string; done?: boolean }[];
/** The device stops taking app data (a full store). */
const full = () => { const set = Storage.prototype.setItem; vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) { if (k.startsWith("utopia:data:")) throw new Error("quota"); set.call(this, k, v); }); };

beforeEach(() => { localStorage.clear(); library.install(app("g")); library.save("g", { items: [{ id: "a", title: "milk" }], note: "mine" }); });
afterEach(() => vi.restoreAllMocks());

describe("library.change", () => {
  it("keeps what was written since the caller last looked, and tells once", () => {
    const seen = library.data("g")!;
    library.save("g", { ...seen, items: [{ id: "a", title: "milk" }, { id: "b", title: "eggs" }] }); // elsewhere
    let told = 0;
    const off = listen(() => told++);
    expect(library.change("g", (now) => ({ items: [...(now.items as object[]), { id: "c" }] as never }))).toEqual({ ok: true });
    off();
    expect(rows().map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(library.data("g")!.note).toBe("mine"); // only the named field changed
    expect(told).toBe(1);
  });
  it("says it was refused when the device can't store it", () => {
    full();
    expect(library.change("g", () => ({ note: "new" }))).toMatchObject({ ok: false, text: expect.stringContaining("Groceries") });
    expect(library.data("g")!.note).toBe("mine");
  });
});

describe("the assistant", () => {
  it("does not say Added when nothing was stored", async () => {
    const { editList } = await import("@utopia/ai/agent");
    full();
    expect(editList({ app: "g", list: "items", add: { title: "rice" } })).toMatchObject({ ok: false });
  });
});

describe("voice and Siri", () => {
  it("do not say Added or Done when nothing was stored", async () => {
    const { voice } = await import("@utopia/device/voice");
    full();
    expect(await voice({ do: "add", app: "g", text: "rice" }, true)).toMatchObject({ ok: false });
    expect(await voice({ do: "check", app: "g", item: "items/a" }, true)).toMatchObject({ ok: false });
    expect(rows()).toEqual([{ id: "a", title: "milk" }]);
  });
});

describe("workflows", () => {
  const rule = { id: "r1", name: "Copy", on: "g/items", when: "added", then: "h/items", enabled: true };
  const setup = () => { library.install(app("h")); library.install(app("workflows")); library.save("h", { items: [] }); library.setFlows("g", true); library.setFlows("h", true); };
  it("do not save a rule in silence when the device refuses it", async () => {
    const { addFlow } = await import("@utopia/runner/flows");
    setup();
    full();
    expect(() => addFlow({ ...rule } as never)).toThrow(/Nothing was saved/);
  });
  it("record a run as failed when its row wasn't stored", async () => {
    const { addFlow, runFlows, flowRuns } = await import("@utopia/runner/flows");
    setup();
    addFlow({ ...rule } as never);
    full();
    runFlows("g", { items: [] }, { items: [{ id: "b", title: "eggs" }] });
    await new Promise((r) => setTimeout(r, 0));
    expect(flowRuns()[0]).toMatchObject({ ok: false });
    expect(library.inbox().map((n) => n.body).join()).not.toContain("Added to");
  });
});

describe("requests", () => {
  it("stay open when the change couldn't be stored", async () => {
    const { addRequest, requests } = await import("../src/shell/sys/requests");
    const { ask } = await import("@utopia/sync/requests");
    addRequest(ask({ id: "q", app: "g", record: "a", from: "Sam", at: 1, base: { id: "a", title: "milk" }, change: { title: "oat milk" } }));
    full();
    await requests.run!("requests.accept", { id: "q" }, {});
    expect(JSON.parse(localStorage.getItem("utopia:requests")!)[0].status).toBe("open");
    expect(rows()[0].title).toBe("milk");
  });
});

describe("import", () => {
  it("does not say Added when nothing was stored", async () => {
    const { SYSTEM } = await import("../src/shell/sys");
    said.length = 0;
    full();
    await SYSTEM.appsettings.run!("import.csv", { id: "g", list: "items" }, {});
    expect(said.join()).toContain("Nothing was saved");
    expect(said.join()).not.toContain("Added");
  });
});

describe("a refused write is said", () => {
  it("by an app's own option", async () => {
    const { setOption } = await import("@utopia/runtime/appsettings");
    full();
    expect(() => setOption(library.get("g")!, "g", { path: "/note", type: "text", label: "Note" } as never, "new")).toThrow(/Nothing was saved/);
  });
  it("by a new mode rule", async () => {
    const { addModeRule, modes } = await import("@utopia/device/modes");
    library.install(app("workflows"));
    full();
    expect(() => addModeRule(modes()[0].id, { when: "time" })).toThrow(/Nothing was saved/);
  });
  it("by a Notion import", async () => {
    const { install } = await import("@utopia/import/notionBridge");
    library.install(app("notes"));
    library.save("notes", { pages: [{ id: "mine" }] });
    full();
    expect(() => install({} as never, () => undefined)).toThrow(/Nothing was saved/);
    expect(library.data("notes")!.pages).toEqual([{ id: "mine" }]);
  });
  it("by a pack's rules", async () => {
    const { getPack } = await import("@utopia/native/discover");
    library.install(app("workflows"));
    full();
    const got = await getPack({ id: "p", name: "P", folder: "F", apps: [], rules: [{ id: "r", on: "g/items", then: "g/items" }] } as never, []);
    expect(got.rules).toBe(0);
    expect(got.skipped.join()).toContain("Nothing was saved");
  });
});

describe("a whole replace the device refuses", () => {
  it("is not said to be taken in from a shared file", async () => {
    const { receive } = await import("@utopia/device/sharing");
    full();
    expect(() => receive({ pkg: app("g"), data: { items: [] } } as never, { data: "replace" })).toThrow(/Nothing was saved/);
    expect(() => receive({ pkg: app("g"), data: { items: [{ id: "z" }] } } as never, { data: "add" })).toThrow(/Nothing was saved/);
  });
  it("is not said to be restored", () => {
    library.keep("g", "kept");
    library.save("g", { items: [] });
    full();
    expect(() => library.restore("g", library.history("g")[0].at)).toThrow(/Nothing was saved/);
  });
  it("stops a join before your app is taken off its id", async () => {
    const { newShare, shareText } = await import("@utopia/runtime/session/shared");
    full();
    await expect(library.join(shareText(newShare("http://127.0.0.1:9", "g")), "b", "aside")).rejects.toThrow(/Nothing was saved/);
    expect(library.ids()).toEqual(["g"]);
  });
});

describe("a failed run's put-back", () => {
  it("does not say it was put back when the device refused that", async () => {
    const { addFlow, runFlows, flowRuns } = await import("@utopia/runner/flows");
    library.install(app("h")); library.install(app("workflows")); library.save("h", { items: [] }); library.setFlows("g", true); library.setFlows("h", true);
    addFlow({ id: "r2", name: "Two", on: "g/items", when: "added", steps: [{ then: "h/items" }, { then: "zz/items" }], enabled: true } as never);
    const set = Storage.prototype.setItem;
    let took = 0; // the step's own write is stored, the one after it is not
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) { if (k === "utopia:data:h" && took++) throw new Error("quota"); set.call(this, k, v); });
    runFlows("g", { items: [] }, { items: [{ id: "b", title: "eggs" }] });
    await new Promise((r) => setTimeout(r, 0));
    const run = JSON.stringify(flowRuns()[0]);
    expect(run).toContain("couldn't all be put back (h)");
    expect(run).not.toContain("was put back");
  });
});
