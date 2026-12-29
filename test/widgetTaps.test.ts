// Buttons tapped on a widget while Utopia is closed run once at the next start, and no redraw drops one that hasn't run.
import { beforeEach, describe, expect, it, vi } from "vitest";

const ran: string[] = [], store = new Map<string, string>();
const stored: Record<string, { k: string; at: number }[]> = {}; // the taps each widget's props hold, as the OS keeps them
const hears: ((e: object) => void)[] = []; // who listens for taps
const draws: { name: string; before: number; tapped: unknown[] }[] = [];
const widgetOf = (name: string) => ({
  updateSnapshot: async (p: { tapped?: { k: string; at: number }[] }) => { if (p.tapped) { draws.push({ name, before: stored[name]?.length ?? 0, tapped: p.tapped }); stored[name] = p.tapped; } },
  getTimeline: async () => [{ props: { tapped: stored[name] } }],
});
vi.mock("@utopia/util/store", () => ({ ls: () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }), readJson: (k: string, fallback: unknown) => (store.has(k) ? JSON.parse(store.get(k)!) : fallback) })); // the widget code reads stored JSON through readJson
vi.mock("@utopia/device/device", () => ({ library: { all: () => [], granted: () => [], onSave: () => () => undefined, pinned: () => [] } }));
vi.mock("@utopia/util/libraryPort", () => ({ isOurs: () => false, library: { all: () => [], get: (id: string) => (id === "habits" ? { utopia: { id } } : undefined), granted: () => [], onSave: () => () => undefined, pinned: () => [] } }));
vi.mock("@utopia/device/voice", () => ({ names: () => ({}), SHELL: "utopia", voice: async (a: { action: string }) => (ran.push(a.action), { ok: true, text: "Done" }) }));
vi.mock("@utopia/runtime/contributes", () => ({ contributors: () => [], shortcutsOf: () => [] }));
vi.mock("@utopia/device/widgetNodes", () => ({ widgetsSnapshot: () => ({ v: 1, at: 0, widgets: [] }) }));
vi.mock("@utopia/device/home", () => ({ widgetSnapshot: () => ({ v: 1, at: 0, apps: [] }), onHome: () => () => undefined }));
vi.mock("@utopia/runtime/page", () => ({ page: { on: () => () => undefined } }));
vi.mock("@utopia/native/widgetPics", () => ({ withPictures: async (x: unknown) => x }));
vi.mock("@utopia/native/reminders", () => ({ tell: () => undefined }));
vi.mock("@utopia/sync/applock", () => ({ onLocks: () => () => undefined }));
vi.mock("expo-router", () => ({ router: { push: () => undefined } }));
vi.mock("expo-widgets", () => ({ createWidget: (n: string) => widgetOf(n), addUserInteractionListener: (f: (e: object) => void) => (hears.push(f), { remove: () => undefined }) }));
vi.mock("expo", async () => ({ requireOptionalNativeModule: () => ({ widgetProps: (n: string) => JSON.stringify({ tapped: stored[n] }) }), requireNativeView: () => () => null }));
vi.mock("@expo/ui/jetpack-compose", () => ({}));
vi.mock("@expo/ui/jetpack-compose/modifiers", () => ({}));
vi.mock("@expo/ui/swift-ui", () => ({}));
vi.mock("@expo/ui/swift-ui/modifiers", () => ({}));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Appearance: { addChangeListener: () => ({ remove() {} }) }, AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) }, Linking: { openURL: () => undefined } }));

const tap = (k: string, ago: number) => ({ k, at: Date.now() - ago });
const settle = () => new Promise((r) => setTimeout(r, 30));

describe.each(["android", "ios"])("widget taps made while Utopia was closed (%s)", (os) => {
  beforeEach(() => {
    vi.resetModules();
    ran.length = 0; draws.length = 0; hears.length = 0; store.clear();
    store.set("utopia:quick", JSON.stringify(["water", "walk"].map((k) => ({ key: k, label: k, ask: { do: "run", app: "habits", action: k } }))));
  });
  it("runs each one once, from either widget, and every redraw keeps them", async () => {
    stored.UtopiaActions = [tap("water", 90_000)];
    stored.Utopia = [tap("walk", 60_000)];
    const { startWidget } = os === "ios" ? await import("../packages/native/widget.ios") : await import("../packages/native/widget.android");
    const stop = startWidget();
    await settle();
    expect([...ran].sort()).toEqual(["walk", "water"]);
    expect(draws.filter((d) => d.tapped.length < d.before)).toEqual([]);
    stop();
    startWidget();
    await settle();
    expect(ran).toHaveLength(2);
  });
  it("a tap a redraw overwrote is run from its event, once; one that is kept is not run twice", async () => {
    stored.UtopiaActions = []; stored.Utopia = [];
    const { startWidget } = os === "ios" ? await import("../packages/native/widget.ios") : await import("../packages/native/widget.android");
    const stop = startWidget();
    await settle();
    const say = (source: string, target: string, timestamp: number) => hears.forEach((f) => f({ source, target, timestamp }));
    say("UtopiaActions", "water", Date.now()); // nothing kept: the redraw that ran at the same moment wrote the older list
    await settle();
    expect(ran).toEqual(["water"]);
    const at = Date.now();
    stored.Utopia = [{ k: "walk", at }];
    say("Utopia", "walk", at + 40);
    await settle();
    say("Utopia", "__expo_widgets_target_0_x", Date.now()); // a button that asks first, or an unknown one: nothing is guessed
    await settle();
    expect(ran).toEqual(["water", "walk"]);
    stop();
  });
});

it("two widgets with a button of the same name each run their own app's action", async () => {
  vi.resetModules(); ran.length = 0; store.clear();
  const { joinQuick } = await import("@utopia/device/widgetSpec"), { quickKey } = await import("../packages/native/actionWidget"), { runTapped } = await import("@utopia/device/quick");
  const button = (app: string, action: string) => ({ label: "+1", app, action }), cups = button("water", "drink"), laps = button("walk", "lap");
  for (const b of [cups, laps, laps]) joinQuick({ buttons: [b] } as never);
  await runTapped([{ k: quickKey("+1", laps)!, at: 1 }, { k: quickKey("+1", cups)!, at: 2 }], () => undefined);
  expect([ran, JSON.parse(store.get("utopia:quick")!).length]).toEqual([["lap", "drink"], 2]);
});
