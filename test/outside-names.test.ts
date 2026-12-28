// A managed device (ADR 0172): what the system keeps outside Utopia (widgets, notifications, alarms, live statuses, the phone's search) goes into the phone's backup and out of an
// erase's reach, so of a workspace's app it is handed the name and no word of an entry. The person's own apps are said as before. The car's and the watch's copy: car-glance.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceAsk } from "@utopia/device/voice";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

type Req = { identifier: string; content: { title: string; body: string; categoryIdentifier?: string; data: Record<string, unknown> } };
const n = vi.hoisted(() => ({ pending: new Map<string, Req>(), press: null as null | ((r: unknown) => void), alarms: [] as unknown[][], live: [] as { title: string; line: string }[], events: [] as { title?: string; notes?: string; location?: string }[] }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default }, Alert: {}, Linking: {}, Share: {}, AppState: { currentState: "background", addEventListener: () => ({ remove() {} }) } }));
vi.mock("@utopia/native/asked", async () => { (await import("@utopia/net/rules")).heardHere.has = () => true; return {}; }); // this phone has asked the group: restored-phone.test.ts has the rest
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
for (const x of ["expo-audio", "expo-battery", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.mock("expo-calendar/legacy", () => ({ createEventInCalendarAsync: async (e: (typeof n.events)[number]) => (n.events.push(e), { action: "saved" }) }));
vi.mock("expo-widgets", () => ({ addUserInteractionListener: () => ({ remove() {} }) }));
vi.mock("@utopia/native/liveLayout", () => ({ liveFactory: () => ({ start: (p: (typeof n.live)[number]) => (n.live.push(p), { getId: () => "a1", update: async (q: (typeof n.live)[number]) => void n.live.push(q), end: async () => undefined }) }) }));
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
  dropRules("shop"); store.clear(); n.pending.clear(); n.alarms.length = n.live.length = n.events.length = 0;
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
  it("a locked app, also while it is open here: the widgets, the watch and the car get no word of an entry, nor by an app's widget that reads it", async () => {
    const { setShutCheck } = await import("@utopia/runtime/shut"), { glance } = await import("@utopia/device/glance");
    grants.set("both", "till", true); custom.save({ id: "both", title: "Both", sizes: ["s"], components: [{ id: "root", component: "Text", text: { "@path": "/till/rows/0/title" } }], sources: [{ app: "till", paths: ["/rows"] }] } as never);
    page.set([{ id: "1", type: "widget", app: "till", widget: "top", size: "s" }, { id: "2", type: "widget", app: "yours", widget: "both", size: "s" }]);
    const all = () => JSON.stringify([widgetSnapshot(), widgetsSnapshot(), glance(20, true)]);
    expect(all(), "control").toContain("Secret of till");
    setShutCheck(() => false, (id) => id === "till");
    try { expect(all()).not.toContain("Secret of till"); expect(all()).toContain("Secret of diary"); } finally { setShutCheck(() => false, () => false); }
    expect(all()).toContain("Secret of till");
  });
  it("a device locked as lost names no quick action", async () => {
    const { withApps } = await import("@utopia/device/quick");
    store.set("utopia:quick", JSON.stringify([{ key: "k", label: "Secret", ask: { do: "run", app: "diary", action: "up" } }])); expect(withApps()).toHaveLength(1);
    store.set("utopia:held", JSON.stringify({ by: "Phone", at: 1 })); expect(withApps()).toEqual([]);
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

it("a widget of the person's own: its title and button labels can name an entry, so the system gets names", () => {
  grants.set("both", "till", true);
  custom.save({ id: "both", title: "Secret title", sizes: ["s"], components: [{ id: "root", component: "Text", text: "x" }], sources: [{ app: "till", paths: ["/rows"] }], buttons: [{ label: "Secret button", app: "till", action: "up" }] } as never);
  page.set([{ id: "2", type: "widget", app: "yours", widget: "both", size: "s" }]);
  managed();
  const [w] = widgetsSnapshot(8, () => "k").widgets;
  expect(w).toMatchObject({ title: "Till", buttons: [{ label: "Up", k: "k" }] });
  expect(JSON.stringify(w)).not.toMatch(WORD);
});

it("an event put in the phone's calendar by the shop's app has its name and nothing of the entry", async () => {
  await import("@utopia/native/calendarContacts");
  const { natives } = await import("@utopia/native/registry");
  managed();
  for (const app of ["till", "diary"]) await natives.get("addEvent")!.run!({ kind: "addEvent", args: {}, a: { title: `Secret of ${app}`, notes: "Secret note", place: "Secret room", at: soon() }, text: "", web: false, app } as never);
  expect(n.events.map((e) => [e.title, e.notes, e.location])).toEqual([["Till", undefined, undefined], ["Secret of diary", "Secret note", "Secret room"]]);
});

it("an app that reads the shop's app gets nothing of it, so it can put none of its entries in the phone's calendar under its own name", async () => {
  await import("@utopia/native/calendarContacts");
  const { AppRuntime } = await import("@utopia/runtime/runtime"), { open } = await import("@utopia/sync/channel"), { natives } = await import("@utopia/native/registry"), { runHeadless } = await import("@utopia/runner/headless");
  const till = plain("till", "Till") as { utopia: object }, reader = plain("diary", "Diary") as { utopia: object }, title = { "@path": "/$apps/till/rows/0/title" };
  library.install({ ...till, utopia: { ...till.utopia, shares: ["rows"] } } as never); library.grant("till");
  library.install({ ...reader, utopia: { ...reader.utopia, permissions: ["calendar"], reads: ["till.rows"], actions: { cal: [{ native: "addEvent", args: { title, notes: title, at: soon() } }] } } } as never); library.grant("diary");
  const app = library.get("diary")!, screen = new AppRuntime(app, library.data("diary")!, { save: () => undefined, linked: () => open("diary").linked(), native: async (kind: string, a: Record<string, unknown>) => natives.get(kind)!.run!({ kind, args: a, a, text: "", web: false, app: "diary" } as never) } as never, true);
  const go = async () => { n.events.length = 0; await runHeadless("diary", "cal"); await screen.run([{ call: "cal" }] as never, {}); return n.events.map((e) => `${e.title} ${e.notes}`).join(); };
  expect(await go(), "control: its own app, not managed").toMatch(WORD);
  managed({}); screen.relink(); // as the open screen does when rules come: useApp-live.test.tsx
  expect(await go()).not.toMatch(WORD); expect(n.events).toHaveLength(1);
});

it("a device locked as lost: the widgets placed on Home and the phone's search hold nothing, and have it again once it is opened", async () => {
  let index: { title: string }[] = []; registerOSIndexer({ set: async (items) => void (index = items) });
  page.set([{ id: "1", type: "widget", app: "diary", widget: "top", size: "s" }]);
  const { setHeld } = await import("@utopia/net/manage"), see = () => [widgetsSnapshot().widgets.length, index.length];
  await setPhoneFind("diary", true); expect(see(), "control").toEqual([1, 1]);
  setHeld({ by: "Asha", at: 1 }); await setPhoneFind("diary", true); expect(see()).toEqual([0, 0]);
  setHeld(null); await setPhoneFind("diary", true); expect(see()).toEqual([1, 1]);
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

it("a locked app that is open just now: the phone's calendar, a notification said now and a reminder from its row have no word of an entry; nor has a reminder of an entry locked by itself", async () => {
  await import("@utopia/native/calendarContacts");
  const { natives } = await import("@utopia/native/registry"), { setShutCheck } = await import("@utopia/runtime/shut"), { followEntries, followed } = await import("@utopia/native/follow");
  const add = () => natives.get("addEvent")!.run!({ kind: "addEvent", args: {}, a: { title: "Secret of till", notes: "Secret note", at: soon() }, text: "", web: false, app: "till" } as never), day = soon().slice(0, 10);
  await add(); expect(n.events[0].title, "control").toBe("Secret of till");
  setShutCheck(() => false, (id) => id === "till");
  try {
    await add(); expect(n.events[1]).toMatchObject({ title: "Till", notes: undefined });
    n.pending.clear(); tell("Done: Secret of till", "app/till", "till"); expect([...n.pending.values()].map((r) => r.content.body)).toEqual([NAME]);
  } finally { setShutCheck(() => false, () => false); }
  const p = plain("diary", "Diary") as { utopia: object }; library.install({ ...p, utopia: { ...p.utopia, actions: { lock: [{ op: "native", name: "unlock", args: { reason: "Lock it" }, into: "/ui/ok" }] }, "x-utopia-reminds": { rows: { on: "date", title: "title" } } } } as never); library.grant("diary"); followEntries();
  const next = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), row = (locked: boolean) => ({ id: "a", title: "Secret of diary", date: next, remind: true, locked });
  library.save("diary", { rows: [row(false)] } as never); await followed(); expect(JSON.stringify(reminders()), day).toMatch(WORD);
  library.save("diary", { rows: [row(true)] } as never); await followed(); expect(reminders()).toHaveLength(1); expect(JSON.stringify([reminders(), held("diary")])).not.toMatch(WORD);
  const said = async (title: string) => { await natives.get("notify")!.run!({ kind: "notify", args: {}, a: { id: "own", title, at: soon() }, text: "", web: false, app: "diary" } as never); return reminders().find((r) => r.id === "own")!.title; };
  expect(await said("Water the plants")).toBe("Water the plants"); expect(await said("Soon: Secret of diary")).toBe("Diary"); // the app hands over the words itself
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
