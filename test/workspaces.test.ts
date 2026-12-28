// @vitest-environment jsdom
// Workspaces (ADR 0062, lane WS): what a person can do. Switch -> Home shows that workspace's apps; make, rename and leave one; Personal holds everything that exists
// today (nothing lost); Notes can read and switch through the registered capabilities.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseV1 as parsePackage } from "./support/v1";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, NativeModule: class {}, requireNativeModule: () => ({}), registerWebModule: (c: unknown) => c, EventEmitter: class {} }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const { library } = await import("@utopia/device/device");
const { SYSTEM } = await import("../src/shell/sys");
const { apps } = await import("../src/shell/sys/kit");
const { describe: describeAll } = await import("../src/shell/capabilities");
const { workspaces } = await import("@utopia/runtime/perms");
const { PERSONAL, current } = await import("@utopia/device/workspace");

const make = (id: string, name: string) => parsePackage({ name, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const run = (n: string, a: Record<string, unknown> = {}) => SYSTEM.workspaces.run!(n, a);
const home = () => (SYSTEM.start.mount!() as { apps: { id: string }[]; folders: { apps: { id: string }[] }[]; feed: { recent: { id: string }[] } });
const shown = () => home().apps.map((a) => a.id).sort();
const list = () => run("workspace.list") as { id: string; name: string; current: boolean }[];

beforeEach(() => { disk.clear(); for (const [id, n] of [["notes", "Notes"], ["money", "Money"], ["chess", "Chess"]]) { library.install(make(id, n)); library.save(id, { items: [{ id: "1", text: `${id} data` }] }); } });

describe("migration: Personal holds everything that exists today", () => {
  it("with no workspace made, Personal is open and shows every app and every byte of data", () => {
    expect(current()).toBe(PERSONAL);
    expect(shown()).toEqual(["chess", "money", "notes"]);
    expect(run("workspace.current")).toEqual({ id: PERSONAL, name: "Personal" });
    expect(list()).toEqual([{ id: PERSONAL, name: "Personal", personal: true, current: true }]);
    expect(library.data("notes")).toEqual({ items: [{ id: "1", text: "notes data" }] });
  });
  it("making workspaces and moving apps around never loses an app or its data; leaving puts the apps back in Personal", () => {
    const fam = run("workspace.new", { name: "Family" }) as string;
    run("workspace.assign", { id: fam, app: "chess", on: true });
    run("workspace.switch", { id: PERSONAL });
    expect(shown()).toEqual(["money", "notes"]); // chess lives in Family now
    run("workspace.leave", { id: fam });
    expect(shown()).toEqual(["chess", "money", "notes"]);
    for (const id of ["notes", "money", "chess"]) expect(library.data(id)).toEqual({ items: [{ id: "1", text: `${id} data` }] });
    expect(library.ids().sort()).toEqual(["chess", "money", "notes"]);
  });
});

describe("switch: Home shows that workspace's apps", () => {
  it("Home, its folders and its widgets follow the open workspace", () => {
    const work = run("workspace.new", { name: "Work" }) as string;
    expect(current()).toBe(work); // making one opens it
    expect(shown()).toEqual([]); // nothing in it yet
    run("workspace.assign", { id: work, app: "money", on: true });
    run("workspace.assign", { id: work, app: "notes", on: true });
    expect(shown()).toEqual(["money", "notes"]);
    expect(home().folders.flatMap((f) => f.apps.map((a) => a.id)).filter((id) => id === "chess")).toEqual([]); // folders hold only this workspace's apps
    run("workspace.switch", { id: PERSONAL });
    expect(shown()).toEqual(["chess"]);
    expect(home().feed.recent.every((r) => r.id === "chess")).toBe(true);
    run("workspace.switch", { id: work });
    expect(shown()).toEqual(["money", "notes"]);
  });
  it("Home's cards follow the open workspace, and switching writes nothing to the page", async () => {
    const { page } = await import("@utopia/device/page");
    page.set([{ id: "h", type: "heading", text: "Mine" }, ...["notes", "money"].map((app) => ({ id: `w-${app}`, type: "widget" as const, app, widget: "main", size: "m" as const }))]);
    const cards = () => (SYSTEM.start.mount!() as unknown as { page: { blocks: { id: string }[] } }).page.blocks.map((b) => b.id), before = page.get();
    expect(cards()).toEqual(["h", "w-notes", "w-money"]);
    const work = run("workspace.new", { name: "Work" }) as string;
    run("workspace.assign", { id: work, app: "money", on: true });
    expect(cards()).toEqual(["h", "w-money"]);
    run("workspace.switch", { id: PERSONAL });
    expect(cards()).toEqual(["h", "w-notes"]);
    expect(page.get()).toEqual(before);
  });
  it("a shared workspace's own record is no app: no list offers it and no count has it", () => {
    library.install(make("ws-0123456789abcdef", "Family"));
    const t = (SYSTEM.workspaces.mount!() as unknown as { workspaces: { list: { count: number }[]; apps: { id: string }[] } });
    expect([t.workspaces.apps, apps()].map((l) => l.map((a) => a.id).sort())).toEqual([["chess", "money", "notes"], ["chess", "money", "notes"]]);
    expect(t.workspaces.list[0].count).toBe(3);
  });
  it("an unknown workspace is refused", () => expect(() => run("workspace.switch", { id: "nope" })).toThrow(/No such workspace/));
  it("the Home switcher shows the current name and lists yours", () => {
    run("workspace.new", { name: "Team" });
    const s = SYSTEM.start.mount!() as unknown as { workspaces: { name: string; list: { name: string; on: boolean }[] } };
    expect(s.workspaces.name).toBe("Team");
    expect(s.workspaces.list.map((x) => [x.name, x.on])).toEqual([["Personal", false], ["Team", true]]);
  });
});

describe("create, rename, leave", () => {
  it("creates (named, owned, opened), renames, and leaves back to Personal", async () => {
    expect(() => run("workspace.new", { name: "  " })).toThrow(/name/);
    const id = run("workspace.new", { name: "Family" }) as string;
    expect(workspaces.get(id)).toMatchObject({ name: "Family", apps: [] });
    run("workspace.rename", { id, name: "Home crew" });
    expect(list().map((x) => x.name)).toEqual(["Personal", "Home crew"]);
    expect(() => run("workspace.rename", { id: PERSONAL, name: "X" })).toThrow();
    run("workspace.leave", { id });
    expect(current()).toBe(PERSONAL);
    expect(list().map((x) => x.id)).toEqual([PERSONAL]);
    await expect(Promise.resolve().then(() => run("workspace.leave", { id: PERSONAL }))).rejects.toThrow(/can't be left/); // leaving waits for a workspace that manages this device
  });
  it("the New workspace field makes one only on Enter or Create (a field `action` fires on every keystroke: it made one workspace per letter)", () => {
    const spec = JSON.parse(readFileSync("apps/system/workspaces.utopia.json", "utf8"));
    const c = (id: string) => spec.messages[0].createSurface.components.find((x: { id: string }) => x.id === id);
    expect(c("newField").action).toBeUndefined();
    expect(c("newField").onSubmit.event.name).toBe("create");
    expect(c("renameRow").action).toBeUndefined();
    expect(spec.utopia.actions.create[0].args.name).toEqual({ "@path": "/newName" });
  });
  it("a taken name gets a number; Personal's name is taken; delete moves apps back to Personal and loses no data", () => {
    const a = run("workspace.new", { name: "Side project" }) as string, b = run("workspace.new", { name: "side project" }) as string;
    expect(workspaces.get(b)?.name).toBe("side project 2");
    expect(workspaces.get(run("workspace.new", { name: "Personal" }) as string)?.name).toBe("Personal 2");
    run("workspace.rename", { id: a, name: "Side project" }); // its own name is not a clash
    expect(workspaces.get(a)?.name).toBe("Side project");
    run("workspace.assign", { id: a, app: "chess", on: true });
    const st = () => (SYSTEM.workspaces.mount!() as unknown as { workspaces: { team: { mine: { asking: unknown[] }[]; notMine: unknown[]; hasGroups: unknown[] }[] } }).workspaces.team[0];
    run("workspace.switch", { id: a });
    expect([st().mine.length, st().notMine.length, st().hasGroups.length, st().mine[0]?.asking.length]).toEqual([1, 0, 0, 0]);
    run("workspace.ask", { on: true });
    expect(st().mine[0]?.asking.length).toBe(1);
    run("workspace.delete", { id: a });
    expect(st()?.mine[0]?.asking.length ?? 0).toBe(0);
    expect(current()).toBe(PERSONAL);
    expect(shown()).toContain("chess");
    expect(library.data("chess")).toEqual({ items: [{ id: "1", text: "chess data" }] });
    expect(() => run("workspace.delete", { id: PERSONAL })).toThrow();
  });
  it("a workspace left here does not come back from another device's sync", () => {
    const id = run("workspace.new", { name: "Family" }) as string;
    const snap = JSON.parse(JSON.stringify(workspaces.all()));
    run("workspace.leave", { id });
    workspaces.take(snap);
    expect(list().map((x) => x.id)).toEqual([PERSONAL]);
  });
  it("Settings › Workspaces shows the open workspace's people, groups, devices and apps", () => {
    const id = run("workspace.new", { name: "Family" }) as string;
    workspaces.set({ ...workspaces.get(id)!, groups: { kids: ["data.read"] }, people: { mum: ["kids"] }, devices: { d1: { person: "mum" } } });
    run("workspace.assign", { id, app: "chess", on: true });
    const t = (SYSTEM.workspaces.mount!() as unknown as { workspaces: { team: { people: unknown[]; groups: unknown[]; devices: unknown[] }[]; apps: { id: string; add: unknown[]; drop: unknown[] }[] } }).workspaces;
    expect(t.team).toHaveLength(1);
    expect(t.team[0].people).toHaveLength(2); // the owner and mum
    expect(t.team[0].groups).toHaveLength(1);
    expect(t.team[0].devices).toHaveLength(1);
    expect(t.apps.find((a) => a.id === "chess")).toMatchObject({ drop: [{ id: "chess" }], add: [] });
    expect(t.apps.find((a) => a.id === "notes")).toMatchObject({ add: [{ id: "notes" }], drop: [] });
    run("workspace.switch", { id: PERSONAL });
    expect((SYSTEM.workspaces.mount!() as unknown as { workspaces: { team: unknown[] } }).workspaces.team).toEqual([]);
  });
});

describe("capabilities", () => {
  it("workspace.current, .list and .switch are registered, and written to packages/spec/v2/capabilities.json", () => {
    const names = describeAll().ops.map((o) => o.name);
    for (const n of ["workspace.current", "workspace.list", "workspace.switch"]) expect(names).toContain(n);
    const json = JSON.parse(readFileSync("packages/spec/v2/capabilities.json", "utf8")) as { ops: { name: string }[]; providers: { name: string }[] };
    expect(json.ops.map((o) => o.name)).toEqual(expect.arrayContaining(["workspace.current", "workspace.list", "workspace.switch"]));
    expect(json.providers.map((p) => p.name)).toContain("workspaces");
  });
});

describe("the Delete confirm", () => {
  it("belongs to the workspace it was opened on", () => {
    const a = run("workspace.new", { name: "A" }) as string, b = run("workspace.new", { name: "B" }) as string;
    const team = () => (SYSTEM.workspaces.state!() as unknown as { team: { mine: { asking: unknown[] }[] }[] }).team[0]!.mine[0]!.asking;
    run("workspace.switch", { id: a });
    run("workspace.ask", { on: true });
    expect(team()).toHaveLength(1);
    run("workspace.switch", { id: b });
    expect(team()).toHaveLength(0);
  });
});
