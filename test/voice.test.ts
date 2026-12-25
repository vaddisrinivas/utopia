// Voice (packages/device/voice.ts): the index Siri, Shortcuts, Assistant and Gemini read, and how what they ask is matched and answered.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" } })) }));
const mem = vi.hoisted(() => ({ apps: new Map<string, unknown>(), data: new Map<string, unknown>(), lock: null as string | null, shut: new Set<string>(), ran: [] as unknown[] }));
vi.mock("@utopia/device/device", async () => { const { changeIn } = await import("@utopia/util/libraryPort"); return {
  library: { get: (id: string) => mem.apps.get(id) ?? null, all: () => [...mem.apps.values()], data: (id: string) => mem.data.get(id), save: (id: string, d: unknown) => void mem.data.set(id, d), change(id: string, e: never, s?: never) { return changeIn(this as never, id, e, s); } },
}; });
vi.mock("@utopia/runner/headless", () => ({ allowed: (p: { utopia: { id: string } }) => p.utopia.id !== "vault", told: () => undefined, runHeadless: async (...a: unknown[]) => (mem.ran.push(a.slice(0, 3).filter((x) => x !== undefined)), { ok: true, text: "Done" }) }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => mem.lock }));
vi.mock("@utopia/runtime/soloLock", () => ({ lockedApp: () => mem.lock }));
vi.mock("@utopia/runtime/shut", async (orig) => ({ ...(await orig<object>()), isShut: (id: string) => mem.shut.has(id) }));
const { voice, voiceIndex, findApp, findAction, listOf } = await import("@utopia/device/voice");

const surface = (dataModel: Record<string, unknown>) => ({ createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel, components: { root: { id: "root", component: "Column" } } } });
const groceries = {
  name: "Groceries", description: "", messages: [surface({ items: [], count: 0 })],
  utopia: { v: 1, id: "groceries", icon: "🛒", lists: { items: { qty: "number", title: "text" } }, actions: { add_item: [{ add: "/items", value: { title: "${/$event/title}" } }], clear: [{ set: "/items", value: [] }], snap: [{ native: "pickImage" }] } },
};
const water = { name: "Water log", description: "", messages: [surface({ glasses: 0 })], utopia: { v: 1, id: "water", actions: { water_up: [{ set: "/glasses", value: 1 }] } } };
const notes = { name: "Notes", description: "", messages: [surface({ notes: [{ id: "a", body: "x" }] })], utopia: { v: 1, id: "notes", accepts: { notes: { text: "body" } } } };
const vault = { name: "Vault", description: "", messages: [surface({ items: [] })], utopia: { v: 1, id: "vault", permissions: ["camera"], lists: { items: { title: "text" } } } };

beforeEach(() => {
  [mem.apps, mem.data, mem.shut].forEach((m) => m.clear());
  mem.lock = null;
  mem.ran = [];
  for (const p of [groceries, water, notes, vault]) mem.apps.set(p.utopia.id, p);
});

describe("voice index", () => {
  it("lists every reachable app with its list and screen-free actions", () => {
    expect(voiceIndex().apps.slice(0, 3)).toEqual([
      { id: "groceries", name: "Groceries", icon: "🛒", list: "items", actions: [{ id: "add_item", name: "Add item", args: ["title"] }, { id: "clear", name: "Clear", args: [] }] },
      { id: "water", name: "Water log", actions: [{ id: "water_up", name: "Water up", args: [] }] },
      { id: "notes", name: "Notes", list: "notes", actions: [] },
    ]);
  });
  it("leaves out shut apps, and all but the one app Utopia is locked to", () => {
    mem.shut.add("water");
    expect(voiceIndex().apps.map((a) => a.id)).toEqual(["groceries", "notes", "vault", "shell"]); // Utopia's own commands last
    mem.lock = "notes";
    expect(voiceIndex().apps.map((a) => a.id)).toEqual(["notes"]);
  });
  it("adds to the list's text role, else its first text field", () => {
    expect(listOf(notes as never)).toEqual({ key: "notes", field: "body" });
    expect(listOf(groceries as never)).toEqual({ key: "items", field: "title" });
    expect(listOf(water as never)).toBeUndefined();
  });
});

describe("matching what was said", () => {
  it("finds an app by id or name, exactly first, then by its start, then anywhere", () => {
    expect(findApp("groceries")?.name).toBe("Groceries");
    expect(findApp("Water Log")?.utopia.id).toBe("water");
    expect(findApp("water")?.utopia.id).toBe("water");
    expect(findApp("groceries app")?.utopia.id).toBe("groceries");
    expect(findApp("log")?.utopia.id).toBe("water");
    expect(findApp("")).toBeUndefined();
    expect(findApp("garden")).toBeUndefined();
  });
  it("finds an action by id or its name in words", () => {
    expect(findAction(water as never, "water up")?.action).toBe("water_up");
    expect(findAction(groceries as never, "Add item")?.action).toBe("add_item");
    expect(findAction(groceries as never, "snap")).toBeUndefined(); // needs the screen
  });
});

describe("answering", () => {
  it("opens an app, or says it isn't here", async () => {
    expect(await voice({ do: "open", app: "Groceries" })).toEqual({ ok: true, text: "Opening Groceries", open: "app/groceries" });
    expect((await voice({ do: "open", app: "Garden" })).ok).toBe(false);
  });
  it("adds to the app's list from the intents, and asks first from a link", async () => {
    expect(await voice({ do: "add", app: "groceries", text: "milk" }, true)).toEqual({ ok: true, text: "Added milk to Groceries" });
    expect(mem.data.get("groceries")).toMatchObject({ count: 0, items: [{ title: "milk" }] });
    expect(await voice({ do: "add", app: "groceries", text: "eggs" })).toEqual({ ok: true, text: "Confirm in Groceries", open: "voice/add?app=groceries&text=eggs" });
    expect((mem.data.get("groceries") as { items: unknown[] }).items).toHaveLength(1);
    expect((await voice({ do: "add", app: "water", text: "x" }, true)).text).toBe("Water log has no list to add to.");
    expect((await voice({ do: "add", app: "vault", text: "x" }, true)).text).toBe("Vault isn't allowed yet: open it once.");
  });
  it("runs an action headless with what was said as its first value", async () => {
    expect(await voice({ do: "run", app: "groceries", action: "add item", text: "bread" }, true)).toEqual({ ok: true, text: "Done" });
    expect(mem.ran).toEqual([["groceries", "add_item", { title: "bread" }]]);
    expect((await voice({ do: "run", app: "water", action: "Water up" })).open).toBe("voice/run?app=water&action=water_up");
    expect((await voice({ do: "run", app: "water", action: "dance" }, true)).text).toBe("Water log has no action dance to run.");
  });
  it("asks the assistant when one is set, else opens the chat", async () => {
    expect(await voice({ do: "ask", text: "how much water today?" }, true, async () => "Three glasses.")).toEqual({ ok: true, text: "Three glasses." });
    expect((await voice({ do: "ask", text: "hi there" }, true, async () => null)).open).toBe("chat?q=hi+there");
    expect((await voice({ do: "ask", text: "hi" }, false, async () => "no")).open).toBe("chat?q=hi"); // a link never spends the AI
  });
  it("takes what a watch or car heard: 'add X to Y' adds, the rest is asked", async () => {
    expect(await voice({ do: "say", text: "Add oat milk to my groceries list" }, true)).toEqual({ ok: true, text: "Added oat milk to Groceries" });
    expect(await voice({ do: "say", text: "add a cat to the moon" }, true, async () => "Can't.")).toEqual({ ok: true, text: "Can't." });
  });
  it("checks off one item by its glance key, from a watch or car only", async () => {
    mem.data.set("notes", { notes: [{ id: "a", body: "Call mum" }, { id: "b", body: "x" }] });
    expect(await voice({ do: "check", app: "notes", item: "notes/a" }, true)).toEqual({ ok: true, text: "Done: Call mum" });
    expect(mem.data.get("notes")).toEqual({ notes: [{ id: "a", body: "Call mum", done: true }, { id: "b", body: "x" }] });
    expect((await voice({ do: "check", app: "notes", item: "notes/zz" }, true)).ok).toBe(false);
    expect((await voice({ do: "check", app: "notes", item: "notes/b" })).open).toBe("app/notes");
  });
});
