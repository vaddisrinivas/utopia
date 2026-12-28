// Modes (packages/device/modes.ts): enter and exit run their commands and put the theme back; home, widgets and notifications follow the mode on;
// an iPhone Focus maps to a mode; the OS triggers (osModes.ts: wifi, bluetooth, focus) fire Workflows rules whose step is enter_mode.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "android", Version: 36 }, PermissionsAndroid: { request: async () => "granted" }, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
const os = vi.hoisted(() => ({ state: { focus: "off", bluetooth: [] as string[] } as { focus: string; mode?: string; at?: number; bluetooth: string[] }, ssid: "Home", told: [] as string[], heard: [] as (() => void)[] }));
vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => ({ state: async () => os.state, setModes: (j: string) => void os.told.push(j), addListener: (_: string, f: () => void) => (os.heard.push(f), { remove() {} }) }) }));
vi.mock("@react-native-community/netinfo", () => ({ default: { configure() {}, fetch: async () => ({ type: "wifi", details: { ssid: os.ssid } }), addEventListener: () => () => undefined } }));
const mem = vi.hoisted(() => ({ data: new Map<string, Record<string, unknown>>(), ran: [] as [string, Record<string, unknown>][], pref: [] as (string | null)[] }));
vi.mock("@utopia/device/device", async () => { const { changeIn } = await import("@utopia/util/libraryPort"); return {
  library: {
    change(id: string, e: never, s?: never) { return changeIn(this as never, id, e, s); },
    get: (id: string) => (id === "workflows" ? { name: "Workflows", utopia: { id } } : null), all: () => [], data: (id: string) => mem.data.get(id), flows: () => true,
    save: (id: string, d: Record<string, unknown>) => void mem.data.set(id, d), note: () => undefined, syncSoon: () => undefined, onSave: () => () => undefined, onSynced: () => () => undefined,
  },
  native: async () => undefined, power: async () => null, net: async () => ({ online: true, wifi: true }), onPower: () => () => undefined, onNet: () => () => undefined,
}; });
vi.mock("@utopia/runner/headless", () => ({ runHeadless: async () => ({ ok: true, text: "" }), told: () => undefined }));
vi.mock("../src/shell/commands", () => ({
  commandOf: (id: string) => ({ id, title: id, destructive: id === "clear_all_data" ? true : undefined }),
  command: async (id: string, p: Record<string, unknown>) => (mem.ran.push([id, p]), id === "enter_mode" ? { ok: true, text: await (await import("@utopia/device/modes")).enterMode(p.mode, "rule") } : { ok: true, text: `did ${id}` }),
  pref: (k: string, v: string | null) => void (mem.pref.push(v), v == null ? globalThis.localStorage.removeItem(k) : globalThis.localStorage.setItem(k, v)),
}));
const M = await import("@utopia/device/modes");
const O = await import("@utopia/device/osModes");
const { checkWhens } = await import("@utopia/runner/flows");
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
  mem.data.clear();
  Object.assign(mem, { ran: [], pref: [] });
  os.state = { focus: "off", bluetooth: [] };
});

describe("enter and exit", () => {
  it("runs enter steps, sets the theme last, and leaving runs exit steps and puts the theme back", async () => {
    localStorage.setItem("utopia:theme", "light");
    M.saveMode({ id: "sleep", name: "Sleep", theme: "dark", quiet: true, enter: [{ do: "set_accent", with: { value: "red" } }], exit: [{ do: "sync_now" }] });
    expect(await M.enterMode("sleep mode")).toBe("Sleep is on. did set_accent");
    expect(mem.ran).toEqual([["set_accent", { value: "red" }]]);
    expect(localStorage.getItem("utopia:theme")).toBe("dark");
    expect(await M.enterMode("Sleep")).toBe("Sleep is already on");
    expect(await M.leaveMode()).toBe("Sleep is off. did sync_now");
    expect(localStorage.getItem("utopia:theme")).toBe("light");
    expect(M.activeMode()).toBeUndefined();
    expect(await M.leaveMode()).toBe("No mode is on");
  });

  it("a mode can also change density, font, text size and language, and leaving puts each back", async () => {
    localStorage.setItem("utopia:density", "comfortable");
    M.saveMode({ id: "drive2", name: "Drive2", look: { density: "compact", textScale: "large", lang: "es" } });
    await M.enterMode("drive2");
    expect(["utopia:density", "utopia:textScale", "utopia:lang"].map((k) => localStorage.getItem(k))).toEqual(["compact", "large", "es"]);
    await M.leaveMode();
    expect(["utopia:density", "utopia:textScale", "utopia:lang"].map((k) => localStorage.getItem(k))).toEqual(["comfortable", null, null]);
  });

  it("a mode entered from another puts back what that one changed, and leaving it brings the look from before both", async () => {
    localStorage.setItem("utopia:theme", "light");
    M.saveMode({ id: "read", name: "Read", theme: "system", look: { font: "serif" } });
    const look = () => ["utopia:theme", "utopia:textScale", "utopia:font"].map((k) => localStorage.getItem(k));
    M.saveMode({ ...M.SIMPLE, theme: "dark" });
    await M.enterMode("simple");
    await M.enterMode("Drive"); // no look of its own
    expect(look()).toEqual(["light", null, null]);
    await M.enterMode("simple");
    await M.enterMode("read");
    expect(look()).toEqual(["system", null, "serif"]);
    await M.leaveMode();
    expect(look()).toEqual(["light", null, null]);
  });

  it("closed while the second mode's commands run: leaving still brings back the look from before both", async () => {
    localStorage.setItem("utopia:theme", "light");
    M.saveMode({ id: "drive", name: "Drive", enter: [{ do: "sync_now" }] });
    await M.enterMode("sleep");
    void M.enterMode("drive", "you", () => new Promise(() => undefined)); // never answers: as if closed there
    await vi.waitFor(() => expect(M.activeMode()?.id).toBe("drive"));
    expect(localStorage.getItem("utopia:theme")).toBe("dark");
    await M.leaveMode();
    expect(localStorage.getItem("utopia:theme")).toBe("light");
  });

  it("what is changed or deleted is named exactly: Focus isn't Focus mode", async () => {
    const { commandOf } = await vi.importActual<typeof import("../src/shell/commands")>("../src/shell/commands"), run = (id: string, p: object) => (commandOf(id) as unknown as { run(p: object): Promise<string> }).run(p), names = () => M.modes().map((m) => m.name);
    M.saveMode({ id: "f1", name: "Focus mode", quiet: true });
    expect(await run("make_mode", { name: "Focus", theme: "dark" })).toBe("Made Focus");
    expect(M.modes().find((m) => m.id === "f1")).toEqual({ id: "f1", name: "Focus mode", quiet: true });
    await run("delete_mode", { mode: "focus" });
    expect(names()).toContain("Focus mode"); expect(names()).not.toContain("Focus");
    await run("delete_mode", { mode: "focus" });
    expect(names()).toContain("Focus mode");
  });

  it("a mode whose own name ends in mode is found by it", () => {
    M.saveMode({ id: "s1", name: "Study mode" }), M.saveMode({ id: "s2", name: "Work mode" });
    expect(["Study mode", "study", "Work mode", "work", "Sleep mode"].map((x) => M.modeOf(x)?.id)).toEqual(["s1", "s1", "s2", "work", "sleep"]);
  });

  it("Simple: plain Home (no widgets or cards), quiet, bigger text; leaving puts everything back", async () => {
    expect(M.plainHome()).toBe(false);
    expect(M.showsWidget("notes")).toBe(true);
    M.saveMode(M.SIMPLE);
    await M.enterMode("simple");
    expect([M.plainHome(), M.showsWidget("notes"), M.hushed("notes"), M.hushed("notes", "urgent"), localStorage.getItem("utopia:textScale")]).toEqual([true, false, true, false, "large"]);
    await M.leaveMode();
    expect([M.plainHome(), M.showsWidget("notes"), localStorage.getItem("utopia:textScale")]).toEqual([false, true, null]);
  });

  it("entering another leaves the first; a mode never runs destructive commands or switches modes", async () => {
    M.saveMode({ id: "work", name: "Work", exit: [{ do: "clear_all_data" }] });
    M.saveMode({ id: "gym", name: "Gym", enter: [{ do: "enter_mode", with: { mode: "work" } }] });
    await M.enterMode("work");
    const said = await M.enterMode("gym");
    expect(said).toContain("Work is off. clear_all_data needs you to say yes");
    expect(said).toContain("A mode doesn't switch modes");
    expect(mem.ran).toEqual([]);
    expect(M.activeMode()?.id).toBe("gym");
    expect(await M.enterMode("nope")).toMatch(/^No mode nope: yours are/);
  });

  it("home, widgets and notifications follow the mode on", async () => {
    const apps = ["a", "b", "c"].map((id) => ({ utopia: { id } }));
    M.saveMode({ id: "drive", name: "Drive", apps: ["a"], widgets: ["b"], quiet: true, allow: ["a"] });
    expect(M.shownApps(apps)).toHaveLength(3);
    expect(M.hushed("c")).toBe(false);
    await M.enterMode("drive");
    expect(M.shownApps(apps).map((a) => a.utopia.id)).toEqual(["a"]);
    expect([M.showsWidget("a"), M.showsWidget("b")]).toEqual([false, true]);
    expect([M.hushed("a"), M.hushed("c")]).toEqual([false, true]);
  });

  it("starts with Work, Sleep, Drive and Gym; a mode can be removed", () => {
    expect(M.modes().map((m) => m.name)).toEqual(["Work", "Sleep", "Drive", "Gym"]);
    M.saveMode(null, "gym");
    expect(M.modeOf("gym")).toBeUndefined();
  });
});

describe("iPhone Focus", () => {
  it("a Focus with a mode switches it on; its end switches off only the mode a Focus switched on; each change once", async () => {
    expect(await M.fromFocus({ mode: "work", at: 10 })).toBe("Work is on");
    expect(M.activeMode()?.id).toBe("work");
    expect(await M.fromFocus({ mode: "work", at: 10 })).toBe(""); // seen
    expect(await M.fromFocus({ mode: "", at: 11 })).toBe("Work is off");
    await M.enterMode("gym"); // by hand
    expect(await M.fromFocus({ mode: "", at: 12 })).toBe("");
    expect(M.activeMode()?.id).toBe("gym");
  });

  it("startModes tells iOS the modes and follows the Focus the module reports", async () => {
    os.told = [];
    os.state = { focus: "on", mode: "sleep", at: 99, bluetooth: [] };
    const stop = M.startModes();
    await flush();
    await flush();
    expect(JSON.parse(os.told[0]).map((m: { id: string }) => m.id)).toEqual(["work", "sleep", "drive", "gym"]);
    expect(M.activeMode()?.id).toBe("sleep");
    stop();
  });
});

describe("OS triggers", () => {
  const f = (o: Record<string, unknown>) => ({ id: "r", ...o });
  it("edge fires on crossing in (or out, with leave), never on the first look", () => {
    expect(O.edge(f({}), true, undefined).fire).toBeUndefined();
    expect(O.edge(f({}), true, false).fire).toEqual({});
    expect(O.edge(f({}), true, true).fire).toBeUndefined();
    expect(O.edge(f({ on: "leave" }), false, true).fire).toEqual({});
    expect(O.edge(f({ on: "leave" }), true, false).fire).toBeUndefined();
  });
  it("focus and bluetooth match what the rule names", () => {
    const s = { focus: "priority", bluetooth: ["My Car Kit", "Buds"] };
    expect([O.focusHolds(f({}), s), O.focusHolds(f({ is: "dnd" }), s), O.focusHolds(f({ is: "priority" }), s), O.focusHolds(f({ is: "off" }), { focus: "off", bluetooth: [] })]).toEqual([true, false, true, true]);
    expect(O.focusHolds(f({ is: "sleep" }), { focus: "on", mode: "Sleep", bluetooth: [] })).toBe(true);
    expect([O.btHolds(f({ is: "car" }), s), O.btHolds(f({ is: "watch" }), s), O.btHolds(f({}), s)]).toEqual([true, false, false]);
  });

  it("mode_trigger's rule is the trigger plus one step, the command enter_mode or leave_mode (flows.ts runs it)", () => {
    mem.data.set("workflows", { flows: [] });
    M.addModeRule("sleep", { when: "focus", is: "priority" });
    M.addModeRule("drive", { when: "bluetooth", is: "car", on: "leave" }, true);
    expect((mem.data.get("workflows")!.flows as Record<string, unknown>[]).map(({ when, is, on, steps }) => ({ when, is, on, steps }))).toEqual([
      { when: "focus", is: "priority", on: undefined, steps: [{ command: "enter_mode", args: { mode: "sleep" } }] },
      { when: "bluetooth", is: "car", on: "leave", steps: [{ command: "leave_mode", args: { mode: "drive" } }] },
    ]);
  });

  it("focus, bluetooth and wifi rules fire on a change the module or netinfo reports, once", async () => {
    const { flowRuns } = await import("@utopia/runner/flows");
    mem.data.set("workflows", { flows: [
      { id: "a", name: "DND on", when: "focus", is: "priority", then: "notify" },
      { id: "b", name: "Car gone", when: "bluetooth", is: "car", on: "leave", then: "notify" },
      { id: "c", name: "At office", when: "wifi", is: "Office", then: "notify" },
    ] });
    os.state = { focus: "off", bluetooth: ["Car"] };
    os.ssid = "Home";
    await checkWhens(1);
    os.state = { focus: "priority", bluetooth: [] };
    os.ssid = "office";
    await checkWhens(2);
    await checkWhens(3);
    expect(flowRuns().map((r) => r.flow).sort()).toEqual(["At office", "Car gone", "DND on"]);
  });

  it("a rule can't add itself without Workflows, or for a mode that isn't there", () => {
    expect(() => M.addModeRule("nope", { when: "time" })).toThrow("No mode nope");
  });
});
