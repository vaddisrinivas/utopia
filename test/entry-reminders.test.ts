// A reminder follows its entry: one per row, set again on every save, gone with the tick, the row or its done mark, back with undo and restore.
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { preloadLibs } from "@utopia/util/lazyLib";

type Req = { identifier: string };
const n = vi.hoisted(() => ({ pending: new Map<string, unknown>(), perm: { granted: true }, alert: vi.fn() }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default }, AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Alert: { alert: n.alert }, Linking: { openSettings: vi.fn() } }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {},
  SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  requestPermissionsAsync: async () => n.perm,
  getAllScheduledNotificationsAsync: async () => [...n.pending.values()],
  cancelScheduledNotificationAsync: async (id: string) => void n.pending.delete(id),
  scheduleNotificationAsync: async (r: Req) => (n.pending.set(r.identifier, r), r.identifier),
  addNotificationReceivedListener: () => ({ remove() {} }),
  getExactAlarmPermissionsAsync: async () => ({ granted: true }),
}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });

const later = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
type Row = Record<string, unknown> & { id: string };
const load = async () => ({ ...(await import("@utopia/device/device")), ...(await import("@utopia/native/reminders")), ...(await import("@utopia/native/follow")) });
let m: Awaited<ReturnType<typeof load>>;

beforeAll(async () => { await preloadLibs(); });
beforeEach(async () => {
  store.clear(); n.pending.clear(); n.perm = { granted: true }; n.alert.mockClear(); vi.resetModules();
  m = await load();
  m.followEntries();
});

/** The app as installed, driven as its screens drive it; a notify of its own reaches the real reminders. */
function open(id: string) {
  const app = parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  m.library.install(app);
  m.library.grant(id);
  const rt = () => new AppRuntime(app, structuredClone(m.library.data(id) ?? initialData(app)), { save: (d) => void m.library.save(id, d), native: async (kind, args) => (kind === "notify" && !(args as { follows?: boolean }).follows ? m.remind(args as Record<string, unknown>, id) : undefined) }, true);
  const run = async (ops: unknown[], event: Record<string, unknown> = {}) => { await rt().run(ops as never, event); await m.followed(); };
  const action = (name: string) => [{ call: name }];
  const [list, rule] = Object.entries((app.utopia as unknown as { "x-utopia-reminds"?: Record<string, { on: string; title: string }> })["x-utopia-reminds"] ?? {})[0] ?? ["", { on: "", title: "" }];
  const listKey = list || { "cleaning-rota": "chores", "lingolane-streak": "lesson days" }[id]!;
  const rows = () => ((m.library.data(id) ?? initialData(app))![listKey] ?? []) as Row[];
  const draft = (d: Record<string, unknown>) => Object.entries(d).map(([k, v]) => ({ set: `/draft/${k}`, to: v }));
  const on = rule.on || (id === "lingolane-streak" ? "day" : "date"), title = rule.title || (id === "lingolane-streak" ? "day" : "chore");
  return {
    app, rows, on, title,
    add: (d: Record<string, unknown>) => run([...draft(d), ...action("save")]),
    edit: (row: Row, d: Record<string, unknown>) => run([{ set: "/ui/editing", to: row.id }, { set: "/draft", to: { ...row, ...d } }, ...action("save")]),
    remove: (row: Row) => run(action("delete_row"), { id: row.id }),
    tick: (row: Row) => run(action("toggle"), { id: row.id, v: false }),
    erase: (row: Row) => run([{ set: "/ui/editing", to: row.id }, ...action("remove")]),
  };
}
const set = () => m.reminders().map((r) => r.title).sort();
const chore = (name: string, more: Record<string, unknown> = {}) => ({ chore: name, date: later(3), remind: true, freq: ["Weekly"], ...more });

describe("a reminder follows its entry", () => {
  it("is one per entry, and goes when unticked", async () => {
    const a = open("cleaning-rota"), was = a.rows().length;
    await a.add(chore("Mop"));
    expect(a.rows()).toHaveLength(was + 1);
    expect(set()).toEqual(["Cleaning Rota: Mop"]);
    await a.edit(a.rows()[0]!, { remind: false });
    expect(set()).toEqual([]);
  });
  it("rings an hour before an entry that has a start time, and only once", async () => {
    const a = open("game-nights");
    await a.add({ game: "Chess", date: later(3), at: "18:00", remind: true });
    expect(m.reminders().map((r) => [new Date(r.at).getHours(), new Date(r.at).getDate()])).toEqual([[17, new Date(`${later(3)}T18:00`).getDate()]]);
  });
  it("takes the new name on a rename", async () => {
    const a = open("cleaning-rota");
    await a.add(chore("Mop"));
    await a.edit(a.rows()[0]!, { chore: "Mop the hall" });
    expect(set()).toEqual(["Cleaning Rota: Mop the hall"]);
  });
  it("moves with the date, also where the entry is named by its date", async () => {
    const a = open("lingolane-streak");
    await a.add({ day: later(3), remind: true });
    await a.edit(a.rows()[0]!, { day: later(5) });
    expect(m.reminders().map((r) => new Date(r.at).getDate())).toEqual([new Date(`${later(5)}T09:00`).getDate()]);
  });
  it("goes with a deleted entry and comes back with undo", async () => {
    const a = open("cleaning-rota");
    await a.add(chore("Mop", { freq: ["Once"] }));
    const before = m.library.data("cleaning-rota")!;
    await a.erase(a.rows()[0]!);
    expect(set()).toEqual([]);
    m.library.save("cleaning-rota", before);
    await m.followed();
    expect(set()).toEqual(["Cleaning Rota: Mop"]);
  });
  it("goes when done, and the next one of a repeat keeps the choice", async () => {
    const a = open("cleaning-rota");
    await a.add(chore("Mop"));
    await a.tick(a.rows()[0]!);
    const next = a.rows().find((r) => r.chore === "Mop" && !r.done)!;
    expect(next.remind).toBe(true);
    expect(m.reminders().map((r) => r.id)).toEqual([expect.stringContaining(next.id)]);
  });
  it("goes with the app and comes back when the app does", async () => {
    const a = open("cleaning-rota");
    await a.add(chore("Mop"));
    const took = m.library.remove("cleaning-rota")!;
    await m.followed();
    expect(set()).toEqual([]);
    m.library.untrash(took.at);
    await m.followed();
    expect(set()).toEqual(["Cleaning Rota: Mop"]);
  });
  it("is set on a second device when the entry arrives there", async () => {
    const a = open("cleaning-rota");
    await a.add(chore("Mop", { freq: ["Once"] }));
    const wire = m.library.nearWire(); // what the first device sends
    store.clear(); n.pending.clear(); vi.resetModules();
    m = await load();
    m.followEntries();
    open("cleaning-rota"); // installed here too, with nothing to remind of yet
    await m.followed();
    expect(set()).toEqual([]);
    m.library.nearTake(wire);
    await m.followed();
    expect(set()).toEqual(["Cleaning Rota: Mop"]);
  });
});

describe("with notifications off", () => {
  it("the save says it won't ring, offers the switch, and never says the reminder is set", async () => {
    const { native } = await import("@utopia/native/device");
    const a = open("cleaning-rota"), said: string[] = [];
    n.perm = { granted: false };
    const rt = new AppRuntime(a.app, structuredClone(initialData(a.app)), { save: (d) => void m.library.save("cleaning-rota", d), toast: (t: string) => said.push(t), native: (kind, args) => native(kind, args, "cleaning-rota") }, true);
    await rt.run([...Object.entries(chore("Mop")).map(([k, v]) => ({ set: `/draft/${k}`, to: v })), { call: "save" }] as never, {});
    await m.followed();
    expect(a.rows().map((r) => r.chore)).toContain("Mop");
    expect(said).not.toContain("Reminder set");
    expect(said).toContain("Saved. Notifications are off, so it won't ring. Turn them on in your device or browser settings.");
    expect(n.alert.mock.calls[0]?.[2]?.map((b: { text: string }) => b.text)).toEqual(["Not now", "Open settings"]);
  });
});

it("an app made from a filled form (forge): one reminder per entry, moved by an edit, gone with the tick, the done mark or the entry", async () => {
  const { forge } = await import("@utopia/ai/forge"), { v1to2 } = await import("@utopia/spec/src/v1to2"), field = (key: string, type: string, label: string) => ({ key, type, label });
  const app = parsePackage(v1to2(forge({ id: "bills", name: "Bills", desc: "d", icon: "x", color: "#123456", item: "bill", items: "bills", fields: [field("title", "text", "Title"), field("due", "date", "Due"), field("paid", "bool", "Paid")], seed: [] } as never) as never));
  m.library.install(app); m.library.grant("bills");
  const rows = () => ((m.library.data("bills") as { bills?: Row[] } | null)?.bills ?? []), when = () => m.reminders().map((r) => `${r.title} ${new Date(r.at).toISOString().slice(0, 10)}`);
  const open = () => new AppRuntime(app, structuredClone(m.library.data("bills") ?? initialData(app)), { save: (d) => void m.library.save("bills", d), native: async (kind, args) => (kind === "notify" && !(args as { follows?: boolean }).follows ? m.remind(args as Record<string, unknown>, "bills") : undefined) }, true), run = async (ops: unknown[]) => { await open().run(ops as never, {}); await m.followed(); };
  const toggle = async (v: boolean) => { const rt = open(); await rt.onAction({ action: { name: "toggle", surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context: { id: rows()[0].id, v } } } as never); await m.followed(); };
  const save = (d: object) => run([...Object.entries(d).map(([k, v]) => ({ set: `/draft/${k}`, to: v })), { call: "save" }]), edit = (d: object) => run([{ set: "/ui/editing", to: rows()[0].id }, { set: "/draft", to: { ...rows()[0], ...d } }, { call: "save" }]);
  await save({ title: "Rent", due: later(5), remind: true }); expect(when()).toEqual([`Bills: Rent ${later(5)}`]);
  await edit({}); expect(when(), "saved again").toEqual([`Bills: Rent ${later(5)}`]);
  await edit({ title: "Flat", due: later(9) }); expect(when(), "another name and day").toEqual([`Bills: Flat ${later(9)}`]);
  await toggle(false); expect(when(), "paid").toEqual([]);
  await toggle(true); expect(when(), "not paid after all").toEqual([`Bills: Flat ${later(9)}`]);
  await run([{ set: "/ui/editing", to: rows()[0].id }, { call: "remove" }]); expect([rows(), when()]).toEqual([[], []]);
});
