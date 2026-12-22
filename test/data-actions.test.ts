// ADR 0065 (D1): record changes of an app's actions go through execute("data.write") (workspace rules, agent limits and audit, a guest's read-only);
// screen state stays local; the `data` tool family (filter, sort, group, join, stats, csv) on fixture rows; the spec 2 -> 3 codemod keeps behaviour.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID, type UtopiaPackage } from "@utopia/runtime/package";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } })) }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const { library } = await import("@utopia/device/device");
const { runHeadless } = await import("@utopia/runner/headless");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { execute, executeOn } = await import("@utopia/runtime/capabilities");
const { auditLog } = await import("@utopia/runtime/safety");
const { DATA_TOOLS, runDataTool, percentile } = await import("@utopia/native/toolData");
const { v2to3, dataStep } = await import("@utopia/spec/src/deprecated");
const { registerTools } = await import("@utopia/runtime/toolhost");

const actions = {
  add: [{ add: "/items", item: { id: "n1", name: "milk" } }, { inc: "/count" }],
  rename: [{ patch: "/items", id: "a", with: { name: "oat" } }],
  draft: [{ set: "/draft", to: "hello" }, { toggle: "/open" }],
  drop: [{ remove: "/items", id: "a" }],
};
const app = (): UtopiaPackage => ({
  name: "Shop", description: "x",
  utopia: { v: 1, id: "shop", permissions: [], actions, uses: [] } as never,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [{ id: "a", name: "tea" }], count: 0, draft: "", open: false }, components: [{ id: "root", component: "Text", text: { path: "/count" } }] } }],
}) as UtopiaPackage;
const data = () => library.data("shop") as Record<string, unknown>;
beforeEach(() => { store.clear(); library.install(app()); library.grant?.("shop"); });

describe("record changes through data.write", () => {
  it("a guest is denied a record write through an existing app op; screen state is not a record", async () => {
    const before = JSON.stringify(data());
    expect(await runHeadless("shop", "add", {}, { kind: "guest", id: "g1" })).toMatchObject({ ok: false, text: expect.stringMatching(/guest|pass/i) });
    expect(JSON.stringify(data())).toBe(before);
    expect(await runHeadless("shop", "draft", {}, { kind: "guest", id: "g1" })).toMatchObject({ ok: true }); // /draft and /open are screen state
    expect(data()).toMatchObject({ draft: "hello", open: true });
  });
  it("the app's own caller changes records as before", async () => {
    expect(await runHeadless("shop", "add")).toMatchObject({ ok: true });
    expect(await runHeadless("shop", "rename")).toMatchObject({ ok: true });
    expect(data()).toMatchObject({ items: [{ id: "a", name: "oat" }, { id: "n1", name: "milk" }], count: 1 });
  });
  it("an agent job's record write is audited, and refused unless the person allowed it", async () => {
    const { writeConfig } = await import("@utopia/runtime/appsettingsConfig");
    const job = { kind: "job", id: "nightly" } as const;
    writeConfig("agent.unattended", ["shop.*"]);
    expect(await runHeadless("shop", "add", {}, job)).toMatchObject({ ok: false, text: expect.stringMatching(/needs your OK/) }); // data.write is not allowed unattended yet
    expect(auditLog()[0]).toMatchObject({ who: "job:nightly", cap: "data.write", ok: false });
    writeConfig("agent.unattended", ["shop.*", "data.write"]);
    expect(await runHeadless("shop", "add", {}, job)).toMatchObject({ ok: true });
    expect(auditLog().filter((e) => e.cap === "data.write" && e.ok)).toHaveLength(1); // only the row change is a record op: /count is a plain number
    expect(data().items).toHaveLength(2);
  });
});

describe("A2UI stays as it was", () => {
  it("the surface data model and its update events are the same with the gate as without; the bound text shows the new value", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 }); // items are stamped with the time: hold it still
    const run = async (gated: boolean) => {
      const seen: string[] = [], rt = new AppRuntime(app(), undefined, gated ? { record: async (collection, id) => { const r = await executeOn(() => ({ put: async () => undefined }) as never)("data.write", { app: "shop", collection, ...(id && { id }), value: {} }, { kind: "app", id: "shop" }); return r.ok ? null : r.text; } } : {});
      rt.processor.subscribe(() => seen.push(JSON.stringify(rt.processor.getSurface("home")?.data)));
      await rt.onAction({ action: { name: "add", context: {} } } as never);
      await rt.onAction({ action: { name: "draft", context: {} } } as never);
      return { seen, model: rt.processor.getSurface("home")?.data as Record<string, unknown> };
    };
    const [plain, gated] = [await run(false), await run(true)];
    vi.useRealTimers();
    expect(gated.seen).toEqual(plain.seen);
    expect(gated.model).toEqual(plain.model);
    expect(gated.model.count).toBe(1); // what `{ path: "/count" }` in the root Text resolves to
    expect((gated.model.items as unknown[]).length).toBe(2);
  });
});

describe("data tools", () => {
  const FILE = `${homedir()}/.cache/utopia-2.7/items-100k.json`;
  const rows: Record<string, unknown>[] = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")).slice(0, 1000) : Array.from({ length: 1000 }, (_, i) => ({ id: `i${i}`, app: ["notes", "tasks", "mail"][i % 3], updatedAt: 1e12 + i * 7 }));
  const call = (id: string, input: Record<string, unknown>) => runDataTool(id, input) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  it("filter by value, by operators and by a json-logic rule", () => {
    const eq = call("data.filter", { rows, where: { app: "notes" } });
    expect(eq).toEqual(rows.filter((r) => r.app === "notes"));
    const t = rows[500].updatedAt as number;
    expect(call("data.filter", { rows, where: { updatedAt: { $gt: t } } })).toEqual(rows.filter((r) => (r.updatedAt as number) > t));
    expect(call("data.filter", { rows, rule: { and: [{ "==": [{ var: "app" }, "tasks"] }, { "<": [{ var: "updatedAt" }, t] }] } })).toEqual(rows.filter((r) => r.app === "tasks" && (r.updatedAt as number) < t));
  });
  it("sort, group, stats", () => {
    const s = call("data.sort", { rows, by: [{ field: "updatedAt", dir: "desc" }] });
    expect(s[0].updatedAt).toBe(Math.max(...rows.map((r) => r.updatedAt as number)));
    const g = call("data.group", { rows, by: "app" });
    expect(g.map((x: { count: number }) => x.count).reduce((a: number, b: number) => a + b, 0)).toBe(rows.length);
    const st = call("data.stats", { rows, field: "updatedAt", p: [0, 50, 100] });
    expect(st).toMatchObject({ count: rows.length, min: Math.min(...rows.map((r) => r.updatedAt as number)), max: Math.max(...rows.map((r) => r.updatedAt as number)) });
    expect(st.sum / st.count).toBeCloseTo(st.avg);
    expect(st.percentiles["0"]).toBe(st.min);
    expect(st.percentiles["100"]).toBe(st.max);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
  });
  it("join and csv round trip", () => {
    const apps = [{ id: "notes", label: "Notes" }, { id: "tasks", label: "Tasks" }];
    const j = call("data.join", { left: rows, right: apps, on: "app", as: "a" });
    expect(j.length).toBe(rows.filter((r) => r.app === "notes" || r.app === "tasks").length);
    expect(j[0].a.label).toBeTruthy();
    expect(call("data.join", { left: rows, right: apps, on: "app", kind: "left" }).length).toBe(rows.length);
    const small = [{ a: "x,y", b: 'say "hi"', c: 3 }, { a: "line\nbreak", b: "", c: 4 }];
    const text = call("data.csv.stringify", { rows: small });
    expect(call("data.csv.parse", { text })).toEqual(small.map((r) => ({ ...r, c: String(r.c) })));
    expect(call("data.csv.parse", { text: "1,2\n3,4", header: false })).toEqual([{ c0: "1", c1: "2" }, { c0: "3", c1: "4" }]);
  });
  it("bad input says what is wrong, and tool.call lets only a tool the app lists run", async () => {
    expect(() => call("data.filter", { rows: 5 })).toThrow(/rows must be a list/);
    expect(Object.keys(DATA_TOOLS).sort()).toEqual(["data.csv.parse", "data.csv.stringify", "data.filter", "data.group", "data.join", "data.sort", "data.stats"]);
    registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => [] });
    library.install({ ...app(), utopia: { ...app().utopia, id: "lister", uses: ["data.filter"] } } as never);
    library.install({ ...app(), utopia: { ...app().utopia, id: "plain" } } as never);
    const args = { tool: "data.filter", input: { rows: [{ a: 1 }, { a: 2 }], where: { a: 2 } } };
    await (await import("@utopia/native/device")).toolDoor(); // the tool door tool.call goes through
    expect(await execute("tool.call", args, { kind: "app", id: "lister" })).toEqual({ ok: true, value: [{ a: 2 }] });
    expect(await execute("tool.call", args, { kind: "app", id: "plain" })).toMatchObject({ ok: false, code: "denied" });
  });
});

describe("codemod: a hand-written filter becomes the data tool", () => {
  const script = (f: string) => `return args.rows.filter((r) => r.${f} === args.value);`;
  const mk = (id: string, f: string, value: unknown, rowsExpr: unknown): UtopiaPackage => ({
    name: id, description: "x", spec: "2",
    utopia: { v: 1, id, permissions: [], actions: { go: [{ script: script(f), args: { rows: rowsExpr, value }, into: "/out" }] } } as never,
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { all: [{ id: "1", kind: "a", n: 1 }, { id: "2", kind: "b", n: 2 }, { id: "3", kind: "a", n: 3 }], out: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }],
  }) as unknown as UtopiaPackage;
  const apps = [mk("c1", "kind", "a", { "@path": "/all" }), mk("c2", "n", 2, { "@path": "/all" }), mk("c3", "kind", "zzz", { "@path": "/all" })];
  const sandbox = async (code: string, globals: Record<string, unknown>) => { let v: unknown; new Function("args", "__done", code)(globals.args, (x: unknown) => (v = x)); void v; return { output: [] }; };
  const runApp = async (pkg: UtopiaPackage) => {
    registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => [], js: async (code, g) => (new Function(...Object.keys(g), code)(...Object.values(g)), { output: [] }) });
    void sandbox;
    library.install(pkg);
    let out: unknown;
    const rt = new AppRuntime(pkg, undefined, { native: async (kind, a) => { const r = await execute<unknown>("tool.call", { tool: (a as { id: string }).id, input: (a as { input: Record<string, unknown> }).input }, { kind: "app", id: pkg.utopia.id }); if (!r.ok) throw new Error(r.text); return r.value; }, save: (d) => (out = d.out) });
    await rt.call("go");
    return rt.data.out;
  };
  it("rewrites only that exact form and adds the tool to uses; the rest is untouched", () => {
    for (const a of apps) {
      const b = v2to3(a as never) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      expect(b.spec).toBe("3");
      expect(b.utopia.actions.go[0]).toMatchObject({ native: "tool", args: { id: "data.filter" }, into: "/out" });
      expect(b.utopia.uses).toEqual(["data.filter"]);
      expect(v2to3(b)).toBe(b);
    }
    expect(dataStep({ script: "return args.rows.slice();", args: { rows: [] }, into: "/o" })).toBeNull();
    expect(dataStep({ script: script("k"), args: { rows: [], value: { x: 1 } }, into: "/o" })).toBeNull(); // an object value could mean an operator: left alone
    expect(dataStep({ script: script("k"), args: { rows: [], value: 1, extra: 1 }, into: "/o" })).toBeNull();
  });
  it("behaves the same before and after on 3 apps", async () => {
    for (const a of apps) {
      const was = await runApp(a);
      const now = await runApp(v2to3(a as never) as unknown as UtopiaPackage);
      expect(now).toEqual(was);
    }
    expect(await runApp(apps[0])).toEqual([{ id: "1", kind: "a", n: 1 }, { id: "3", kind: "a", n: 3 }]);
  });
});

const n = () => (((data() ?? {}).items as unknown[]) ?? [{}]).length; // nothing saved yet: the one starting row
describe("watch and TV asks", () => {
  it("an ask that runs an action reaches data.write with the device as caller: a paired device may, a stranger may not", async () => {
    const { workspaces } = await import("@utopia/runtime/perms");
    workspaces.set({ id: "fam", owner: "me", groups: { adults: ["*"] }, people: { me: ["adults"] }, devices: { wrist: { person: "me" } } });
    expect(await runHeadless("shop", "add", {}, { kind: "device", id: "stranger", workspace: "fam" })).toMatchObject({ ok: false, text: expect.stringMatching(/not in this workspace/i) });
    expect(n()).toBe(1);
    expect(await runHeadless("shop", "add", {}, { kind: "device", id: "wrist", workspace: "fam" })).toMatchObject({ ok: true });
    expect(n()).toBe(2);
    const { voice } = await import("@utopia/device/voice"); // the watch's own ask: the wrist is a device caller
    expect(await voice({ do: "run", app: "shop", action: "add" }, true, undefined, false, "watch")).toMatchObject({ ok: true });
    expect(n()).toBe(3);
  });
  it("a replayed mailbox ask (same id) is answered once, so it applies once", async () => {
    const { once } = await import("@utopia/device/watch");
    const { voice } = await import("@utopia/device/voice");
    const wrist = once(async ({ id: _id, ...a }) => (await voice(a, true, undefined, false, "watch")).text);
    const ask = { id: "m-1", do: "run" as const, app: "shop", action: "add" };
    await wrist(ask); expect(await wrist(ask)).toBe("");
    expect(n()).toBe(2); // `add` appends the same id twice only if it ran twice
    await wrist({ ...ask, id: "m-2" });
  });
});
