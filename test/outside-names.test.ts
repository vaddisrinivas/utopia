// A managed device (ADR 0172): what the system keeps outside Utopia (widgets, notifications, alarms, live statuses, the phone's search) goes into the phone's backup and out of an
// erase's reach, so of a workspace's app it is handed the name and no word of an entry. The person's own apps are said as before. The car's and the watch's copy: car-glance.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceAsk } from "@utopia/device/voice";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

type Req = { identifier: string; content: { title: string; body: string; categoryIdentifier?: string; data: Record<string, unknown> } };
const n = vi.hoisted(() => ({ pending: new Map<string, Req>(), press: null as null | ((r: unknown) => void), alarms: [] as unknown[][], live: [] as { title: string; line: string }[] }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default }, Alert: {}, Linking: {}, Share: {}, AppState: { currentState: "background", addEventListener: () => ({ remove() {} }) } }));
vi.mock("@utopia/native/asked", async () => { (await import("@utopia/net/rules")).heardHere.has = () => true; return {}; }); // this phone has asked the group: restored-phone.test.ts has the rest
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.mock("expo-widgets", () => ({ addUserInteractionListener: () => ({ remove() {} }) }));
vi.mock("@utopia/native/liveLayout", () => ({ liveFactory: () => ({ start: (p: (typeof n.live)[number]) => (n.live.push(p), { update: async (q: (typeof n.live)[number]) => void n.live.push(q), end: async () => undefined }) }) }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {}, DEFAULT_ACTION_IDENTIFIER: "open", SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" },
  requestPermissionsAsync: async () => ({ granted: true }), getAllScheduledNotificationsAsync: async () => [...n.pending.values()], cancelScheduledNotificationAsync: async (id: string) => void n.pending.delete(id),
  scheduleNotificationAsync: async (r: Req) => { const id = r.identifier ?? `now${n.pending.size}`; n.pending.set(id, { ...r, identifier: id }); return id; },
  addNotificationReceivedListener: () => ({ remove() {} }), addNotificationResponseReceivedListener: (f: typeof n.press) => ((n.press = f), { remove() {} }), getLastNotificationResponse: () => null,
  setNotificationCategoryAsync: async () => undefined, dismissNotificationAsync: async () => undefined, getExactAlarmPermissionsAsync: async () => ({ granted: true }),
}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });

const { keygen, sign } = await import("@utopia/spec/sign"), { dropRules, takeRules } = await import("@utopia/net/manage");
const { library } = await import("@utopia/device/device"), { page } = await import("@utopia/device/page");
const { widgetSnapshot } = await import("@utopia/device/home"), { widgetsSnapshot } = await import("@utopia/device/widgetNodes"), { custom, grants } = await import("@utopia/device/widgets");
const { due, remind, reminders, startReminders, tell } = await import("@utopia/native/reminders");
const { driver } = await import("@utopia/native/deviceModule"), alarm = await import("@utopia/native/alarm"), live = await import("@utopia/native/live"), { startActions } = await import("@utopia/native/actionWidget");
const { registerOSIndexer } = await import("@utopia/sync/osSearch"), { setPhoneFind } = await import("@utopia/native/phoneSearch");

const boss = keygen(), WORD = /Secret/, NAME = "Open it to see";
let v = 0;
const managed = (more: object = {}) => expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: ++v, group: "g", name: "Counter", limits: { scope: "workspace" as const, ...more } }, boss.secret), boss.key, "me")).toBe("");
const plain = (id: string, name: string) => ({ name, description: "", utopia: { v: 1, id, permissions: ["notify"], actions: { up: [{ set: "/n", value: 1 }] }, lists: { rows: { title: "text", done: "bool" } }, widget: [{ label: "newest", value: "/rows/0/title" }],
  widgets: [{ id: "top", title: name, sizes: ["s"], components: [{ id: "root", component: "Text", text: { "@path": "/rows/0/title" } }] }] }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
const call = (app: string, a: Record<string, unknown>) => ({ kind: "", args: a, a, text: "", web: false, app }) as never;
const held = (app: string) => [...n.pending.values()].filter((r) => r.content.data?.app === app);
const soon = () => new Date(Date.now() + 36e5).toISOString();

beforeEach(() => {
  dropRules("shop"); store.clear(); n.pending.clear(); n.alarms.length = n.live.length = 0;
  store.set("utopia:wsIds", '["shop"]'); store.set("utopia:ws:shop", '{"id":"shop","apps":["till"]}');
  for (const [id, name] of [["till", "Till"], ["diary", "Diary"]]) { library.install(plain(id, name)); library.grant(id); library.save(id, { rows: [{ id: "a", title: `Secret of ${id}`, done: false }] } as never); library.pin(id); }
  driver.device = () => ({ alarms: () => "alarm", alarmSet: async (...a: unknown[]) => void n.alarms.push(a), alarmIds: async () => [], alarmCancel: async () => undefined }) as never;
});

describe("home-screen widgets", () => {
  it("the pinned apps' numbers: the shop's app shows its name only", () => {
    expect(JSON.stringify(widgetSnapshot()), "control").toContain("Secret of till");
    managed();
    const [till, diary] = ["till", "diary"].map((id) => widgetSnapshot().apps.find((a) => a.id === id)!);
    expect(till).toMatchObject({ name: "Till", stats: [{ label: NAME, value: "" }] }); expect(JSON.stringify(till)).not.toMatch(WORD);
    expect(JSON.stringify(diary)).toContain("Secret of diary");
  });
  it("the widgets placed on Home, also one of the person's own that reads the shop's app", () => {
    grants.set("both", "till", true); custom.save({ id: "both", title: "Both", sizes: ["s"], components: [{ id: "root", component: "Text", text: { "@path": "/till/rows/0/title" } }], sources: [{ app: "till", paths: ["/rows"] }] } as never);
    page.set([{ id: "1", type: "widget", app: "till", widget: "top", size: "s" }, { id: "2", type: "widget", app: "yours", widget: "both", size: "s" }, { id: "3", type: "widget", app: "diary", widget: "top", size: "s" }]);
    expect(JSON.stringify(widgetsSnapshot()).match(/Secret of till/g), "control").toHaveLength(2);
    managed();
    const [own, both, diary] = widgetsSnapshot().widgets;
    expect([own.nodes, both.nodes]).toEqual([[{ t: "text", text: NAME }], [{ t: "text", text: NAME }]]);
    expect(JSON.stringify(diary)).toContain("Secret of diary");
  });
  it("a quick action's own label can name an entry: the system gets the action's and the app's name", async () => {
    const { quickOf, withApps } = await import("@utopia/device/quick");
    store.set("utopia:quick", JSON.stringify(["till", "diary"].map((app) => ({ key: app, label: `Secret of ${app}`, ask: { do: "run", app, action: "up" } })))); managed();
    expect(withApps().map((q) => q.label)).toEqual(["Up · Till", "Secret of diary"]);
    expect(quickOf("Secret of till")?.key).toBe("till"); // said by its own label, it still runs
  });
  it("the answer of a button", async () => {
    store.set("utopia:quick", JSON.stringify([{ key: "k", label: "Up", ask: { do: "run", app: "till", action: "up" } satisfies Partial<VoiceAsk> }])); managed();
    const drawn: string[] = [], stop = startActions((p) => void drawn.push(p.said), async () => [{ k: "k", at: Date.now() }], "one");
    await vi.waitFor(() => expect(drawn.at(-1)).toBe(`Up · Till: ${NAME}`)); stop();
  });
});

describe("notifications", () => {
  const set = (app: string) => remind({ id: `${app}-Secret`, title: "Secret meeting", body: "Secret room", at: soon(), run: { do: "add", app, text: "Secret" } }, app);
  it("what the system holds is the name, without the entry in its buttons or its id; what it held before the managing is set again", async () => {
    const stop = startReminders(() => undefined);
    await set("till"); await set("diary");
    expect(JSON.stringify(held("till")), "control").toMatch(WORD);
    managed();
    await vi.waitFor(() => expect(JSON.stringify(held("till"))).not.toMatch(WORD));
    expect(held("till")).toHaveLength(1); expect(held("till")[0].content).toMatchObject({ title: "Till", body: NAME }); expect(JSON.stringify(held("diary"))).toMatch(WORD);
    expect(reminders().find((r) => r.app === "till")!.title).toBe("Secret meeting"); // Utopia's own list keeps it
    stop();
  });
  it("the inbox, inside Utopia, still says which entry it was", async () => {
    managed(); const notes: { title: string }[] = [], stop = startReminders((x) => void notes.push(x as never));
    await set("till");
    expect(due(Date.now() + 72e5)[0].title).toBe("Till"); expect(notes.at(-1)!.title).toBe("Secret meeting"); stop();
  });
  it("a background round before the phone's first unlock takes none of the shop's off the phone; on a phone that has yet to ask the group they go", async () => {
    const { heardHere } = await import("@utopia/net/rules"), { forgetReminders, plan } = await import("@utopia/native/reminders"), was = { ...heardHere }, of = () => ["diary", "till"].filter((a) => held(a).length);
    try {
      managed(); await set("till"); await set("diary"); expect(of()).toEqual(["diary", "till"]);
      Object.assign(heardHere, { has: () => false, unsure: () => true }); await plan(); expect(of()).toEqual(["diary", "till"]);
      forgetReminders("diary"); await plan(); expect(of()).toEqual(["till"]); // the own app's go and come as ever
      await set("diary"); expect(of()).toEqual(["diary", "till"]);
      heardHere.unsure = () => false; await plan(); expect(of()).toEqual(["diary"]);
    } finally { Object.assign(heardHere, was); }
  });
  it("one said at once", () => {
    managed(); tell("Secret row deleted", "", "till"); tell("Secret of my own", "", "diary");
    expect([...n.pending.values()].map((r) => r.content.body)).toEqual([NAME, "Secret of my own"]);
  });
});

it("a timed run of the shop's app that comes due before the phone's first unlock runs once after it; one its group closed is passed over", async () => {
  const { heardHere } = await import("@utopia/net/rules"), { runDue } = await import("@utopia/runner/schedule"), was = { ...heardHere }, at = (d: number, h = 0) => new Date(2030, 0, d, h).getTime();
  const ask = (has: boolean, unsure: boolean) => void Object.assign(heardHere, { has: () => has, unsure: () => unsure }), till = plain("till", "Till") as { utopia: object };
  try {
    library.install({ ...till, utopia: { ...till.utopia, schedule: [{ run: "up", at: "00:00" }] } } as never); library.grant("till"); managed();
    expect(await runDue(at(7, 11))).toBe(0); // first sight only counts
    ask(false, true); expect(await runDue(at(8))).toBe(0);
    ask(true, false); expect(await runDue(at(8, 1))).toBe(1); expect(await runDue(at(8, 2))).toBe(0);
    ask(false, false); expect(await runDue(at(9))).toBe(0); // read, and nobody was asked: another phone
    ask(true, false); expect(await runDue(at(9, 1))).toBe(0);
  } finally { Object.assign(heardHere, was); }
});

it("alarms ring with the app's name", async () => {
  managed();
  for (const app of ["till", "diary"]) await alarm.ops.alarmSet(call(app, { id: "a", at: soon(), title: "Secret alarm" }));
  expect(n.alarms.map((a) => a[2])).toEqual(["Till", "Secret alarm"]);
});

it("a live status says the app's name, from its next update also one that was on before", async () => {
  await live.ops.liveStart(call("till", { id: "l", title: "Secret order", body: "Secret table" }));
  expect(n.live.at(-1)!.title, "control").toBe("Secret order");
  managed(); await live.ops.liveUpdate(call("till", { id: "l", progress: 0.5 }));
  expect(n.live.at(-1)).toEqual({ title: "Till", line: "" });
});

it("the phone's search: the shop's items leave it, though it was switched on for the app", async () => {
  let index: { title: string }[] = []; registerOSIndexer({ set: async (items) => void (index = items) });
  await setPhoneFind("till", true); await setPhoneFind("diary", true); expect(index.map((i) => i.title).sort(), "control").toEqual(["Secret of diary", "Secret of till"]);
  managed(); await setPhoneFind("diary", true);
  expect(index.map((i) => i.title)).toEqual(["Secret of diary"]); registerOSIndexer(null);
});

describe("the person's own apps on the same managed phone", () => {
  /** All the system is handed of the own app, as a start of Utopia finds it: this run's modules, or fresh ones over the same storage. */
  const own = async () => {
    const [h, x, g, k] = await Promise.all([import("@utopia/device/home"), import("@utopia/device/widgetNodes"), import("@utopia/device/glance"), import("@utopia/device/quick")]), car = g.glance(20, true);
    const mine = <T,>(l: T[]) => l.filter((r) => JSON.stringify(r).includes("diary"));
    return { pinned: mine(h.widgetSnapshot().apps), placed: mine(x.widgetsSnapshot().widgets), car: { items: mine(car.items), apps: mine(car.apps) }, quick: mine(k.withApps()), rings: held("diary").map((r) => ({ id: r.identifier, ...r.content })) };
  };
  it("widgets, the car's list, quick actions and \"Run it\" stay as they were: when the managing begins, when a rule changes, after a restart", async () => {
    page.set([{ id: "1", type: "widget", app: "till", widget: "top", size: "s" }, { id: "2", type: "widget", app: "diary", widget: "top", size: "s" }]);
    store.set("utopia:quick", JSON.stringify([{ key: "q", label: "Secret of diary", ask: { do: "run", app: "diary", action: "up", args: { x: "1" } } }]));
    let stop = startReminders(() => undefined);
    for (const app of ["till", "diary"]) await remind({ id: "r", title: `Secret of ${app}`, body: "b", at: soon(), run: { do: "run", app, action: "up" } }, app);
    const before = await own();
    expect([before.pinned, before.placed, before.car.items, before.car.apps, before.quick, before.rings].map((l) => l.length)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(before.rings[0]).toMatchObject({ title: "Secret of diary", categoryIdentifier: "utopia.run", data: { remind: { run: { app: "diary" } } } });
    managed(); await vi.waitFor(() => expect(held("till")[0].content).toMatchObject({ title: "Till", categoryIdentifier: "utopia.remind" })); // the shop's app has none: the rule is on
    expect(await own()).toEqual(before);
    managed({ hosts: ["example.com"] }); await new Promise((r) => setTimeout(r, 30));
    expect(await own()).toEqual(before);
    stop(); vi.resetModules(); await import("@utopia/device/device");
    stop = (await import("@utopia/native/reminders")).startReminders(() => undefined); await new Promise((r) => setTimeout(r, 30));
    expect(await own()).toEqual(before); expect(JSON.stringify([...n.pending.values()])).not.toContain("Secret of till");
    stop();
  });
});
