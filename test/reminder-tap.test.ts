// A reminder tapped on a phone: it opens its app at its entry, whether Utopia was quit, behind or in front. What it carries of a locked app is ids alone.
import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { openRow, wayIn } from "@utopia/runtime/newForm";
import { AppRuntime } from "@utopia/runtime/runtime";
import { setShutCheck } from "@utopia/runtime/shut";

type Sent = { identifier: string; content: { title: string; body: string; data: Record<string, unknown> } };
const os = vi.hoisted(() => ({ OS: "ios" as string }));
const n = vi.hoisted(() => ({ sent: new Map<string, unknown>(), last: null as unknown, tap: (_: unknown): void => undefined }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: Object.assign(os, { select: (o: Record<string, unknown>) => o[os.OS] ?? o.default }), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Alert: { alert: () => undefined }, AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) } }));
vi.mock("expo-notifications", () => ({
  DEFAULT_ACTION_IDENTIFIER: "tapped", setNotificationHandler: () => {}, SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  requestPermissionsAsync: async () => ({ granted: true }), getExactAlarmPermissionsAsync: async () => ({ granted: true }), setNotificationCategoryAsync: async () => null, dismissNotificationAsync: async () => undefined,
  getAllScheduledNotificationsAsync: async () => [...n.sent.values()], cancelScheduledNotificationAsync: async (id: string) => void n.sent.delete(id), scheduleNotificationAsync: async (r: Sent) => (n.sent.set(r.identifier, r), r.identifier),
  addNotificationReceivedListener: () => ({ remove() {} }), getLastNotificationResponseAsync: async () => n.last, addNotificationResponseReceivedListener: (f: (r: unknown) => void) => ((n.tap = f), { remove() {} }),
}));
const voiced = vi.hoisted(() => [] as unknown[]);
vi.mock("@utopia/device/voice", async (orig) => ({ ...(await orig<object>()), voice: async (r: unknown) => (voiced.push(r), { ok: true, text: "Done" }) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { library } = await import("@utopia/device/device");
const { due, plan, remind, startButtons } = await import("@utopia/native/reminders");

const file = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const later = () => new Date(Date.now() + 864e5).toISOString();
let date = 1e12;
const tapOn = (s: Sent) => ({ actionIdentifier: "tapped", notification: { date: ++date, request: { identifier: s.identifier, content: s.content } } });
const only = () => [...n.sent.values()].at(-1) as Sent;
const task = { id: "a1b2c3d4e5f60718", title: "Call the bank", done: false };
beforeEach(() => { store.clear(); n.sent.clear(); n.last = null; library.install(file("my-day")); library.grant("my-day"); library.save("my-day", { ...initialData(file("my-day")), tasks: [task] } as never); });

/** Where a tap leads, with Utopia quit (the system hands the tap over at the start) and with it running. */
async function leads(s: Sent) {
  const quit: string[] = [], running: string[] = [];
  n.last = tapOn(s); startButtons((p) => quit.push(p), () => undefined); await vi.waitFor(() => undefined); await new Promise((r) => setTimeout(r, 5));
  n.last = null; startButtons((p) => running.push(p), () => undefined); n.tap(tapOn(s));
  expect(quit).toHaveLength(running.length);
  return [...quit, ...running].map((p) => new URL(p, "https://x.invalid/"));
}
/** The screen the app is on once `entry` was opened, and the row in its form. */
async function opened(entry: string, data = library.data("my-day")!) {
  const rt = new AppRuntime(file("my-day"), structuredClone(data)), to = openRow(rt.pkg, rt.data, entry, []);
  if (to) await rt.run(to.ops as never, to.event);
  return { screen: rt.stack.at(-1), title: (rt.data.draft as { title?: string } | undefined)?.title };
}

for (const system of ["ios", "android"]) it(`${system}: the tap opens the app at the entry, quit or not`, async () => {
  os.OS = system;
  await remind({ id: `task-${task.id}`, title: "Call the bank", at: later() }, "my-day");
  for (const to of await leads(only())) { expect(to.pathname).toBe("/app/my-day"); expect(await opened(to.searchParams.get("entry")!)).toEqual({ screen: "task", title: "Call the bank" }); }
  await remind({ id: "another", title: "x", at: later(), item: { list: "tasks", id: task.id } }, "my-day");
  expect(await opened((await leads(only()))[0]!.searchParams.get("entry")!)).toEqual({ screen: "task", title: "Call the bank" });
});
it("one set by 2.8.9 leads there too; of an app that is gone it does nothing, as before", async () => {
  const old = { identifier: "o", content: { title: "Call the bank", body: "", data: { app: "my-day", remind: { app: "my-day", id: `task-${task.id}`, title: "Call the bank", body: "" } } } };
  expect(await opened((await leads(old))[1]!.searchParams.get("entry")!)).toEqual({ screen: "task", title: "Call the bank" });
  expect(await leads({ ...old, content: { ...old.content, data: { app: "gone", remind: { app: "gone", id: "x", title: "", body: "" } } } })).toEqual([]);
  expect((await leads({ ...old, content: { ...old.content, data: { app: "my-day" } } })).map((x) => x.pathname)).toEqual(["/app/my-day", "/app/my-day"]);
});
it("of a locked app it carries no words, not even those an app put into the id, and still finds the entry", async () => {
  setShutCheck(() => false, (id) => id === "my-day");
  await remind({ id: `Call the bank-${task.id}`, title: "Call the bank", body: "Ask for the loan", at: later() }, "my-day");
  expect(JSON.stringify(only())).not.toMatch(/bank|loan/i);
  expect(await opened((await leads(only()))[0]!.searchParams.get("entry")!)).toEqual({ screen: "task", title: "Call the bank" });
  setShutCheck(() => false, () => false);
});
it("what its button runs in a locked app stays here, and is looked up when it is pressed", async () => {
  const press = async (s: Sent, b = "run") => { voiced.length = 0; startButtons(() => undefined, () => undefined); n.tap({ ...tapOn(s), actionIdentifier: b }); await new Promise((r) => setTimeout(r, 20)); return structuredClone(voiced); };
  const run = { do: "add", app: "my-day", text: "Ask for the loan" };
  for (const by of ["my-day", "shell"]) {
    setShutCheck(() => false, () => false);
    await remind({ id: "ask", title: "Now", at: later(), run }, by);
    expect(await press(only())).toEqual([run]); expect(JSON.stringify(only())).toContain("loan"); // no lock: as before
    n.sent.clear(); setShutCheck(() => false, (id) => id === "my-day");
    await remind({ id: "ask", title: "Now", at: later(), run }, by);
    const s = only(); expect(n.sent.size).toBe(1); expect(JSON.stringify(s)).not.toMatch(/loan/i);
    expect(await press(s)).toEqual([run]); expect(await press(s, "done")).toEqual([run]);
    store.set("utopia:reminders", JSON.stringify((JSON.parse(store.get("utopia:reminders")!) as { app: string; at: number; start: number }[]).map((r) => ({ ...r, at: Date.now() - 1, start: Date.now() - 1 })))); due();
    expect(await press(s), "rung").toEqual([run]);
    store.delete("utopia:reminders"); n.sent.clear();
    expect(await press(s), "not kept any more").toEqual([]); expect(only().content.body).toBe("Open it to see");
    n.sent.clear();
  }
  setShutCheck(() => false, () => false);
});
it("one the system still holds with its request is set again without it once the app has a lock", async () => {
  await remind({ id: "ask", title: "Now", at: later(), run: { do: "add", app: "my-day", text: "Ask for the loan" } }, "shell");
  setShutCheck(() => false, (id) => id === "my-day"); await plan();
  expect(n.sent.size).toBe(1); expect(JSON.stringify([...n.sent.values()])).not.toMatch(/loan/i);
  setShutCheck(() => false, () => false);
});
it("an entry deleted meanwhile, a locked one, or one that two lists could mean opens the app and nothing else", async () => {
  const data = library.data("my-day")! as Record<string, any>, entry = `1:task-${task.id}`;
  for (const d of [{ ...data, tasks: [] }, { ...data, tasks: [{ ...task, locked: true }] }, { ...data, others: [{ id: task.id }] }]) expect(openRow(file("my-day"), d, entry, [])).toBeUndefined();
  expect(openRow(file("my-day"), { ...data, others: [{ id: task.id }] }, `1:tasks:${task.id}`, [])).toBeDefined();
});
it("an address with two entries names none: the app opens where it would without", () => {
  const p = file("my-day"), data = library.data("my-day")!, two = [`1:task-${task.id}`, "b"] as unknown as string;
  expect(wayIn(p, data, undefined, `1:task-${task.id}`)).toBeDefined();
  expect(wayIn(p, data, undefined, two)).toBeUndefined();
  expect(wayIn(p, data, "task", two)).toEqual(wayIn(p, data, "task"));
});
it("what is typed in the form and not saved is never replaced", () => {
  const two = { ...task, id: "b1b2c3d4e5f60718", title: "Water the plants" }, at = (draft: object, editing: string) => openRow(file("my-day"), { ...library.data("my-day")!, tasks: [task, two], draft, ui: { editing } }, `1:task-${two.id}`, ["home", "task"]);
  expect(at({ ...task, title: "Call the bank tod" }, task.id)).toBeUndefined();
  expect(at({ title: "Something new" }, "")).toBeUndefined();
  expect(at({ ...task }, task.id)).toBeDefined();
});
it("the shipped apps that remind by their rows have a way to open one", () => {
  const no: string[] = []; let all = 0;
  for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
    const text = readFileSync(`apps/${f}`, "utf8"); if (!text.includes('"x-utopia-reminds"')) continue;
    const p = parsePackage(JSON.parse(text)), lists = Object.keys((p.utopia as { "x-utopia-reminds"?: object })["x-utopia-reminds"] ?? {});
    for (const list of lists) { all++; if (!openRow(p, { ...initialData(p), [list]: [{ id: "r0w1" }] }, `1:${list}:r0w1`, [])) no.push(`${f} ${list}`); }
  }
  expect(all).toBeGreaterThan(400); expect(no).toEqual(["fitness.utopia.json sessions", "fitness.utopia.json days"]); // no page for one of these: the app opens
});
it("one that 2.8.10 or 2.8.11 gave the phone, with its request in it: the button works before the first start sets it anew, and after it rang; the next start leaves one, without the words", async () => {
  const press = async (s: Sent) => { voiced.length = 0; startButtons(() => undefined, () => undefined); n.tap({ ...tapOn(s), actionIdentifier: "run" }); await new Promise((r) => setTimeout(r, 20)); return structuredClone(voiced); };
  const run = { do: "add", app: "my-day", text: "Ask for the loan" };
  store.delete("utopia:reminders"); n.sent.clear(); setShutCheck(() => false, (id) => id === "my-day");
  await remind({ id: "ask", title: "Now", at: later(), run }, "my-day");
  const { v } = (JSON.parse(store.get("utopia:reminders")!) as { v: string }[])[0]!, now = only(), data = now.content.data as { remind: Record<string, unknown> };
  const { asks: _asks, ...remindThen } = data.remind, then = { ...now, identifier: now.identifier.replace(`:${v}kr:`, `:${v}k:`), content: { ...now.content, data: { ...data, remind: { ...remindThen, id: `${v}k`, run } } } } as Sent;
  expect(then.identifier).not.toBe(now.identifier);
  n.sent.clear(); n.sent.set(then.identifier, then);
  expect(await press(then)).toEqual([run]);
  await plan();
  expect([...n.sent.keys()]).toEqual([now.identifier]); expect(JSON.stringify(only())).not.toMatch(/loan/i); expect((only() as unknown as { trigger: unknown }).trigger).toEqual((now as unknown as { trigger: unknown }).trigger);
  store.delete("utopia:reminders"); expect(await press(then), "still in the shade, its reminder long over").toEqual([run]);
  n.sent.clear(); setShutCheck(() => false, () => false);
});
