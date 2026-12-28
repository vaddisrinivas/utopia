// Edits and files a person would lose: a run or a slow action saving over what changed meanwhile.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const secrets = new Map<string, string>();
vi.doMock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));
globalThis.fetch = (async () => { throw new Error("offline"); }) as typeof fetch;

const { library, screenSave } = await import("@utopia/device/device");
const { runHeadless } = await import("@utopia/runner/headless");
const { davStore } = await import("@utopia/sync/folder");
const crdt = await import("@utopia/runtime/session/crdt");
const { fromParts, fromWatch, toWatch } = await import("@utopia/device/watchsync");
const { mergeData, outbox } = await import("@utopia/runtime/watchSync");
library.syncSoon = (() => undefined) as never;

const actions = { add: [{ add: "/items", item: { id: "run", name: "from the run" } }] };
const app = (extra: object = {}): UtopiaPackage => ({
  name: "Shop", description: "x",
  utopia: { v: 1, id: "shop", permissions: [], actions, uses: [], ...extra } as never,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [{ id: "a", name: "tea" }] }, components: [{ id: "root", component: "Text", text: "x" }] } }],
}) as UtopiaPackage;
type Row = { id: string; name: string };
const items = () => (library.data("shop")?.items ?? []) as Row[];
const ids = () => items().map((r) => r.id).sort();
beforeEach(() => { store.clear(); library.install(app()); library.grant("shop"); });

describe("a run without the screen", () => {
  it("keeps what was added and edited while it ran", async () => {
    library.save("shop", { items: [{ id: "a", name: "tea" }] });
    const run = runHeadless("shop", "add");
    library.save("shop", { items: [{ id: "a", name: "green tea" }, { id: "you", name: "typed meanwhile" }] });
    expect(await run).toMatchObject({ ok: true });
    expect(ids()).toEqual(["a", "run", "you"]);
    expect(items().find((r) => r.id === "a")!.name).toBe("green tea");
  });
  it("works on the person's rows, not the examples", async () => {
    store.clear();
    library.install(app({ sample: ["items"], actions: { count: [{ set: "/n", to: { call: "len", args: { value: { path: "/items" } } } }], add: actions.add } }));
    library.grant("shop");
    library.save("shop", { $demoTagged: true, items: [{ id: "a", name: "tea", $demo: true }] } as never);
    expect(await runHeadless("shop", "add")).toMatchObject({ ok: true });
    expect(items().filter((r) => (r as Row & { $demo?: boolean }).$demo).map((r) => r.id)).toEqual(["a"]); // the sample row is still marked as one
    expect(ids()).toEqual(["a", "run"]);
  });
});

describe("a screen that saves after another device's change arrived", () => {
  it("keeps the change and adds its own", () => {
    library.save("shop", { items: [{ id: "a", name: "tea" }] });
    const save = screenSave("shop");
    library.save("shop", { items: [{ id: "a", name: "tea" }, { id: "them", name: "from the other device" }] });
    expect(save({ items: [{ id: "a", name: "tea" }, { id: "late", name: "the slow action's" }] })).toBe(true);
    expect(ids()).toEqual(["a", "late", "them"]);
    save({ items: [{ id: "a", name: "tea" }, { id: "late", name: "renamed" }] });
    expect(ids()).toEqual(["a", "late", "them"]);
    expect(items().find((r) => r.id === "late")!.name).toBe("renamed");
  });
  it("saves as it is when nothing else changed, deletes included", () => {
    library.save("shop", { items: [{ id: "a", name: "tea" }, { id: "b", name: "milk" }] });
    const save = screenSave("shop");
    expect(save({ items: [{ id: "b", name: "milk" }] })).toBe(false);
    expect(ids()).toEqual(["b"]);
  });
  it("keeps what a refused save held: the next save writes it", () => {
    library.save("shop", { items: [{ id: "a", name: "tea" }] });
    const save = screenSave("shop"), set = localStorage.setItem;
    localStorage.setItem = () => { throw new Error("full"); };
    try { expect(save({ items: [{ id: "a", name: "tea" }, { id: "b", name: "typed while full" }] })).toBe(false); } finally { localStorage.setItem = set; }
    expect(save({ items: [{ id: "a", name: "tea" }, { id: "b", name: "typed while full" }, { id: "c", name: "later" }] })).toBe(false);
    expect(ids()).toEqual(["a", "b", "c"]);
  });
  it("keeps an assistant's write when it only re-saves what it already had", () => {
    library.save("shop", { items: [{ id: "a", name: "tea" }] });
    const save = screenSave("shop");
    library.save("shop", { items: [{ id: "a", name: "set by the assistant" }] });
    save({ items: [{ id: "a", name: "tea" }] });
    expect(items()[0].name).toBe("set by the assistant");
  });
});

describe("removed apps", () => {
  it("a single removal after many at once leaves those recoverable", () => {
    const put = (id: string) => library.install({ ...app(), utopia: { ...app().utopia, id } });
    const many = Array.from({ length: 8 }, (_, i) => `many-${i}`);
    many.forEach(put);
    many.forEach((id) => library.remove(id));
    put("one");
    library.remove("one");
    expect(library.trash().map((t) => t.id).sort()).toEqual([...many, "one"].sort());
  });
});

describe("removing an app", () => {
  it("from one device leaves the share as it is for everyone else", async () => {
    library.setShare("shop", { code: "abcd-efgh-ijkl", relay: "https://relay.example.test", role: "owner", name: "me" } as never);
    localStorage.setItem("utopia:shareBase:shop", JSON.stringify({ apps: { shop: app() } })); // what the share held after the last round
    library.remove("shop");
    expect(await library.syncShared("shop")).toBe(false); // nothing sent: an absent app would read as "delete it" to the others
  });
  it("turns off what automations may do with it, and Recently removed brings that back", () => {
    library.setFlows("shop", true);
    library.remove("shop");
    library.install(app());
    expect(library.flows("shop")).toBe(false);
    library.remove("shop");
    library.untrash(library.trash().at(-1)!.at);
    expect(library.flows("shop")).toBe(true);
  });
});

describe("a folder that answers with an error", () => {
  it("is not read as having no file", async () => {
    const store = davStore("https://dav.example.test/x");
    const real = globalThis.fetch;
    let status = 500;
    globalThis.fetch = (async () => new Response("", { status })) as typeof fetch;
    try {
      await expect(store.read("utopia.crdt.json")).rejects.toThrow("500");
      status = 404;
      expect(await store.read("utopia.crdt.json")).toBeNull();
    } finally { globalThis.fetch = real; }
  });
});

describe("a save the device refuses", () => {
  it("is not reported as done", async () => {
    library.save("shop", { items: [{ id: "a", name: "tea" }] });
    const real = localStorage.setItem.bind(localStorage), heard = vi.fn(), off = library.onSave(heard);
    const full = vi.spyOn(localStorage, "setItem").mockImplementation((k, v) => { if (k === "utopia:data:shop") throw new Error("QuotaExceededError"); real(k, v); });
    try {
      expect(await runHeadless("shop", "add")).toMatchObject({ ok: false });
      expect(heard).not.toHaveBeenCalled();
    } finally { full.mockRestore(); off(); }
  });
});

describe("a watch and its phone", () => {
  it("a row deleted on the phone stays deleted when the watch edits another", () => {
    const base = { l: [{ id: "a", n: 0 }, { id: "b", n: 0 }] };
    const r = mergeData(base, { l: [{ id: "a", n: 0 }] }, { l: [{ id: "a", n: 1 }, { id: "b", n: 0 }] }, "mine");
    expect(r.data.l).toEqual([{ id: "a", n: 1 }]);
    expect(mergeData(r.base, r.data, { l: [{ id: "a", n: 1 }, { id: "b", n: 0 }] }, "mine").data.l).toEqual([{ id: "a", n: 1 }]);
  });
  const io = (data: () => Record<string, unknown> | undefined, save: (d: unknown) => boolean | void = () => true) => {
    const m = new Map<string, string>([["utopia:watchBase:x", JSON.stringify({ t: "Run" })]]), saves: unknown[] = [];
    return { m, saves, data, save: (_: string, d: unknown) => (saves.push(d), save(d)), get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v), backup: () => undefined, keep: () => undefined };
  };
  const long = JSON.stringify({ t: "x".repeat(9000) });
  it("an edit that reaches a locked app waits: nothing saved, agreed, sent or acknowledged", () => {
    const x = io(() => ({ $locked: true }));
    expect(fromWatch(x, "x", JSON.stringify({ t: "Swim" }))).toBe(false);
    expect(toWatch(x, "x", 1)).toBeNull();
    const parts = toWatch(io(() => JSON.parse(long)), "x", 1)!.letters;
    for (const p of parts) expect(fromParts(x, outbox(x), p)).toBeNull();
    expect(x.saves).toEqual([]);
    expect(x.m.get("utopia:watchBase:x")).toBe(JSON.stringify({ t: "Run" }));
  });
  it("a large edit this device couldn't save is not acknowledged, and is taken when it comes again", () => {
    let room = false, now: Record<string, unknown> | undefined = { $locked: true };
    const x = io(() => now, (d) => (room && (now = d as typeof now), room)), send = () => toWatch(io(() => JSON.parse(long)), "x", 1)!.letters.map((p) => fromParts(x, outbox(x), p)).filter(Boolean);
    expect(send()).toEqual([]); // locked: what it holds isn't known
    now = { t: "Run" };
    expect(send()).toEqual([]); // no room, or only read here
    room = true;
    expect(send()).toMatchObject([{ ack: expect.stringContaining('"ok":true') }]);
    expect(now).toEqual(JSON.parse(long));
    expect(send()).toHaveLength(1); // a resend after that is acknowledged and changes nothing
    expect(x.saves).toHaveLength(2);
  });
  it("an app that is no longer on the phone: its data is acknowledged, or the watch sends it all again for ever", () => {
    const x = io(() => undefined);
    expect(toWatch(io(() => JSON.parse(long)), "x", 1)!.letters.map((p) => fromParts(x, outbox(x), p)).filter(Boolean)).toMatchObject([{ ack: expect.stringContaining('"ok":true'), reply: false }]);
    expect(x.saves).toEqual([]);
    const y = { ...io(() => undefined), has: () => true }; // installed, but its data was reset: the watch may hold the only copy
    expect(toWatch(io(() => JSON.parse(long)), "x", 1)!.letters.map((p) => fromParts(y, outbox(y), p)).filter(Boolean)).toEqual([]);
  });
  it("an edit this device couldn't save is not marked as agreed", () => {
    const x = io(() => ({ t: "Run" }), () => false);
    fromWatch(x, "x", JSON.stringify({ t: "Swim" }));
    expect(x.m.get("utopia:watchBase:x")).toBe(JSON.stringify({ t: "Run" }));
  });
});

describe("a value that arrives while a sync round waits", () => {
  it("keeps the time it was made, so a newer one still wins", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const t0 = Date.parse("2026-12-01T10:00:00Z");
      vi.setSystemTime(t0);
      library.setSync({ relay: "https://relay.example.test", code: "abcd-efgh-ijkl" });
      library.save("shop", { items: [{ id: "a", name: "tea" }] });
      const start = library.nearWire();
      const other = (name: string, at: number) => {
        const s = crdt.load();
        crdt.take(s, start);
        const was = crdt.snapshot(s) as { data: object };
        crdt.edit(s, was, { ...was, data: { shop: { items: [{ id: "a", name }] } } }, () => at);
        return crdt.wire(s);
      };
      const fromB = other("B, older", t0 + 1000), fromC = other("C, newer", t0 + 2000);
      vi.setSystemTime(t0 + 60_000);
      let go = () => undefined as void, asked = () => undefined as void;
      const wait = new Promise<void>((r) => (go = r)), waiting = new Promise<void>((r) => (asked = r));
      let held = { rev: 0 } as { rev: number; blob?: string };
      const round = library.syncNear({ get: async () => (asked(), await wait, held), put: async (rev, blob) => ((held = { rev: rev + 1, blob }), true) }, "peer");
      await waiting;
      library.nearTake(fromB);
      go();
      await round;
      expect(items()[0].name).toBe("B, older");
      library.nearTake(fromC);
      expect(items()[0].name).toBe("C, newer");
    } finally { vi.useRealTimers(); }
  });
});
