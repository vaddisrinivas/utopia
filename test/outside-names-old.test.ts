// What the system was handed of a workspace's app before the managing began, or by an older Utopia: alarms, live statuses and delivered notifications are cured once (packages/native/namesOnly.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const n = vi.hoisted(() => ({ shown: new Map<string, { title: string; body?: string; app: string }>(), put: [] as unknown[][], titles: {} as Record<string, string>, named: 0, refuse: false }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "android", select: (o: Record<string, unknown>) => o.android ?? o.default }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: () => ({ remove() {} }) } }));
for (const x of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(x, () => ({}));
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: () => {}, AndroidImportance: { LOW: 2 }, SchedulableTriggerInputTypes: { DATE: "date" }, addNotificationReceivedListener: () => ({ remove() {} }), requestPermissionsAsync: async () => ({ granted: true }), setNotificationChannelAsync: async () => undefined,
  scheduleNotificationAsync: async (r: { identifier: string; content: { title: string; body: string } }) => void n.put.push([r.identifier, r.content.title, r.content.body]),
  getPresentedNotificationsAsync: async () => [...n.shown].map(([identifier, { title, body, app }]) => ({ request: { identifier, content: { title, body, data: { app } } } })), dismissNotificationAsync: async (id: string) => void n.shown.delete(id),
}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { keygen, sign } = await import("@utopia/spec/sign"), { dropRules, takeRules } = await import("@utopia/net/manage"), { rulesChanged } = await import("@utopia/net/rules");
const { library } = await import("@utopia/device/device"), { driver } = await import("@utopia/native/deviceModule"), { startNames } = await import("@utopia/native/namesOnly");

const boss = keygen();
let v = 0, stop = () => {};
const managed = () => expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: ++v, group: "g", name: "Counter", limits: { scope: "workspace" as const } }, boss.secret), boss.key, "me")).toBe("");
const plain = (id: string, name: string) => ({ name, description: "", utopia: { v: 1, id, actions: {}, lists: {} }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: {}, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
beforeEach(() => {
  dropRules("shop"); store.clear(); n.put.length = 0; n.named = 0; n.refuse = false;
  store.set("utopia:wsIds", '["shop"]'); store.set("utopia:ws:shop", '{"id":"shop","apps":["till"]}');
  library.install(plain("till", "Till")); library.install(plain("diary", "Diary"));
  n.titles = { "till:a": "Secret alarm", "diary:a": "My alarm" };
  n.shown = new Map([["1", { title: "Secret order", app: "till" }], ["2", { title: "Till", app: "till" }], ["3", { title: "My own", app: "diary" }], ["4", { title: "Till", body: "Secret total", app: "till" }], ["5", { title: "Till", body: "Open it to see", app: "till" }]]);
  for (const id of ["till", "diary"]) store.set(`utopia:live:${id}`, JSON.stringify({ l: { title: `Secret of ${id}`, body: "x" } }));
  driver.device = () => ({ alarmIds: async () => Object.keys(n.titles), alarmName: async (id: string, t: string) => { if (n.refuse) throw new Error("ringing"); n.named++; n.titles[id] = t; } }) as never;
});
afterEach(() => stop());

it("nothing is touched while nothing here is managed; from the managing on, what was handed over before says the name", async () => {
  stop = startNames(); await new Promise((r) => setTimeout(r, 20));
  expect([n.titles["till:a"], n.shown.size, n.put.length]).toEqual(["Secret alarm", 5, 0]);
  managed();
  await vi.waitFor(() => expect(n.put).toEqual([["till:l", "Till", ""]]));
  expect(n.titles).toEqual({ "till:a": "Till", "diary:a": "My alarm" }); expect([...n.shown.keys()]).toEqual(["2", "3", "5"]); // one titled by the app's name can still say an entry below
});
it("an update on a device already managed: at the first start; each alarm once, one that was refused again later", async () => {
  managed(); n.refuse = true; stop = startNames();
  await vi.waitFor(() => expect(n.put).toHaveLength(1)); expect(n.titles["till:a"]).toBe("Secret alarm");
  n.refuse = false; rulesChanged(); await vi.waitFor(() => expect(n.titles["till:a"]).toBe("Till"));
  rulesChanged(); await vi.waitFor(() => expect(n.put).toHaveLength(3)); expect(n.named).toBe(1);
});

// An iPhone can't rename an alarm: a second one is set, then the first goes. `first` and `twin` are what the system holds; the fake refuses what the Swift side refuses (modules/utopia-device/ios/Alarms.swift).
describe("an iPhone's alarms: never lost, and one of each in the end", () => {
  const first = new Map<string, string>(), twin = new Map<string, string>(), steps: string[] = [];
  let no = "";
  const rings = () => [...first.values(), ...twin.values()].sort();
  const step = (name: string) => { steps.push(name); if (no === name) throw new Error("refused"); };
  beforeEach(() => {
    first.clear(); twin.clear(); steps.length = 0; no = ""; first.set("till:a", "Secret alarm"); first.set("diary:a", "My alarm");
    driver.device = () => ({
      alarms: () => "alarm", alarmIds: async () => ["till:a", "diary:a"],
      alarmName: async (id: string, t: string) => { if (first.has(id) && !twin.has(id)) { step("set"); twin.set(id, t); } },
      alarmNamed: async (id: string) => { if (!first.has(id)) return; if (!twin.has(id)) throw new Error("no twin"); step("drop"); first.delete(id); },
      alarmCancel: async (id: string) => { first.delete(id); twin.delete(id); }, alarmSet: async (id: string, _at: number, t: string) => { first.delete(id); twin.delete(id); first.set(id, t); },
    }) as never;
  });
  const ran = async (k: number) => vi.waitFor(() => expect(n.put).toHaveLength(k)); // the live status is said last, so the alarms are through

  it("the new one is there before the old one goes", async () => {
    managed(); stop = startNames(); await ran(1);
    expect(steps).toEqual(["set", "drop"]); expect(rings()).toEqual(["My alarm", "Till"]);
  });
  it("the system refuses the new one: the old one stays with its title, and it is tried again at the next start", async () => {
    managed(); no = "set"; stop = startNames(); await ran(1);
    expect(steps).toEqual(["set"]); expect(rings()).toEqual(["My alarm", "Secret alarm"]);
    stop(); no = ""; stop = startNames(); await ran(2);
    expect(rings()).toEqual(["My alarm", "Till"]);
  });
  it("Utopia is ended between the two steps, or the old one won't go: both ring until the next start, then one", async () => {
    managed(); no = "drop"; stop = startNames(); await ran(1);
    expect(rings()).toEqual(["My alarm", "Secret alarm", "Till"]);
    stop(); no = ""; steps.length = 0; stop = startNames(); await ran(2);
    expect(steps).toEqual(["drop"]); expect(rings()).toEqual(["My alarm", "Till"]); // not a third one
    stop(); stop = startNames(); await ran(3); expect(steps).toEqual(["drop"]);
  });
  it("one set or cancelled by its app meanwhile waits its turn: nothing comes back, nothing is lost", async () => {
    const { ops } = await import("@utopia/native/alarm"), c = (a: object) => ({ kind: "", args: a, a, text: "", web: false, app: "till" }) as never;
    managed(); stop = startNames(); void ops.alarmSet(c({ id: "a", at: new Date(Date.now() + 36e5).toISOString(), title: "Secret alarm" })); await ran(1);
    await vi.waitFor(() => expect(rings()).toEqual(["My alarm", "Till"]));
  });
});
