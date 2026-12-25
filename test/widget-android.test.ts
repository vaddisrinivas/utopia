// P18: the Android home-screen widget draws the SAME widgetSnapshot() payload as iOS and opens the tapped app.
// We mock the native boundaries (@expo/ui, expo-widgets, react-native) so this stays a pure mapping test:
//   1. the snapshot + shell colours are written to the widget unchanged (updateSnapshot payload),
//   2. a tapped Button's interaction target maps back to that app's deep link.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WidgetSnapshot } from "@utopia/device/home";

const snapshot: WidgetSnapshot = {
  v: 1,
  at: 0,
  apps: [
    { id: "todo", name: "To-dos", icon: "✅", color: "#4f7cff", url: "utopia://app/todo", stats: [{ label: "left", value: "3" }] },
    { id: "water_intake", name: "Water", icon: "💧", color: "#00b", url: "utopia://app/water_intake", stats: [{ label: "cups", value: "5", pct: 0.5 }] },
  ],
};

const updateSnapshot = vi.fn();
const openURL = vi.fn();
let tapHandler: ((e: { source: string; target: string }) => void) | undefined;
const widgetSnapshotMock = vi.fn(() => snapshot);
let saveCb: (() => void) | undefined;
const drawn = vi.fn();
const views: Record<string, (p: object, env: object) => unknown> = {};

vi.mock("@utopia/device/widgetNodes", () => ({ widgetsSnapshot: () => (drawn(), { v: 1, at: 0, widgets: [] }) }));
vi.mock("@utopia/native/widgetPics", () => ({ withPictures: async (x: unknown) => x }));
vi.mock("@expo/ui/jetpack-compose", () => ({ Button: "Button", Image: "Image", Column: "Column", LinearProgressIndicator: "P", Checkbox: "Checkbox", LazyColumn: "LazyColumn", Row: "Row", Spacer: "Spacer", Text: "Text" }));
vi.mock("@expo/ui/jetpack-compose/modifiers", () => ({ background: () => ({}), cornerRadius: () => ({}), fillMaxSize: () => ({}), fillMaxWidth: () => ({}), height: () => ({}), padding: () => ({}), weight: () => ({}) }));
vi.mock("expo-widgets", () => ({
  createWidget: (n: string, view: (typeof views)[string]) => ((views[n] = view), { updateSnapshot: n === "Utopia" ? vi.fn() : updateSnapshot }),
  addUserInteractionListener: (cb: (e: { source: string; target: string }) => void) => ((tapHandler = cb), { remove: vi.fn() }),
}));
vi.mock("@utopia/native/actionWidget", () => ({ NAME: "UtopiaActions", quickKey: () => undefined, startActions: () => () => undefined }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, ...(({ requireOptionalNativeModule: () => null })) }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Appearance: { addChangeListener: () => ({ remove: vi.fn() }) }, AppState: { addEventListener: () => ({ remove: vi.fn() }) }, Linking: { openURL } })) }));
vi.mock("@utopia/device/device", () => ({ library: { onSave: (cb: () => void) => ((saveCb = cb), () => undefined), pinned: () => ["todo", "water_intake"] } }));
vi.mock("@utopia/device/home", () => ({ widgetSnapshot: widgetSnapshotMock, onHome: () => () => undefined }));
vi.mock("@utopia/theme/theme", async (orig) => { const o = await orig<typeof import("@utopia/theme/theme")>(); return { ...o, palettes: { light: { bg: "#fff", text: "#000", muted: "#888" }, dark: { bg: "#000", text: "#fff", muted: "#aaa" } }, theme: { ...o.theme, size: { ...o.theme.size, xs: 11, sm: 13, md: 14, lg: 16, xl: 22 }, round: { ...o.theme.round, md: 12 } } }; });

const { appUrlForTarget, startWidget } = await import("@utopia/native/widget.android");

describe("Android widget: snapshot -> widget mapping", () => {
  beforeEach(() => void (updateSnapshot.mockClear(), openURL.mockClear(), widgetSnapshotMock.mockClear()));
  afterEach(() => void vi.useRealTimers());

  it("writes the snapshot apps plus the light/dark shell colours, unchanged", async () => {
    startWidget();
    await vi.waitFor(() => expect(updateSnapshot).toHaveBeenCalled());
    expect(updateSnapshot).toHaveBeenCalledTimes(1);
    const written = updateSnapshot.mock.calls[0][0];
    expect(written.apps).toEqual(snapshot.apps); // widgetSnapshot payload shape unchanged from P17
    expect(written.look).toEqual({ light: { bg: "#fff", text: "#000", muted: "#888" }, dark: { bg: "#000", text: "#fff", muted: "#aaa" } });
    expect(written.style).toEqual({ size: { xs: 11, sm: 13, md: 14, lg: 16, xl: 22 }, round: 12 });
  });

  it("an app closed by a manager: its rows leave the home screen at once, not at the next save", async () => {
    const stop = startWidget(); widgetSnapshotMock.mockReturnValue({ ...snapshot, apps: snapshot.apps.slice(1) }); updateSnapshot.mockClear();
    (await import("@utopia/net/rules")).rulesChanged(); await vi.waitFor(() => expect(updateSnapshot).toHaveBeenCalledTimes(1)); expect(updateSnapshot.mock.calls[0][0].apps.map((a: { id: string }) => a.id)).toEqual(["water_intake"]);
    widgetSnapshotMock.mockReturnValue(snapshot); (await import("@utopia/net/rules")).rulesChanged(); stop(); await vi.waitFor(() => expect(updateSnapshot).toHaveBeenCalledTimes(2));
  });
  it("does not re-write the widget again when the numbers are unchanged", () => {
    // The first startWidget already pushed these numbers; a second start with the same snapshot must stay quiet.
    startWidget();
    expect(updateSnapshot).not.toHaveBeenCalled();
    saveCb?.(); // a save gate runs on a debounce, never synchronously
    expect(updateSnapshot).not.toHaveBeenCalled();
  });

  it("maps a tapped Button target back to its app deep link", () => {
    startWidget();
    tapHandler?.({ source: "UtopiaPinned", target: "__expo_widgets_target_1_water_intake" });
    expect(openURL).toHaveBeenCalledWith("utopia://app/water_intake");
  });

  it("finds the app when the target carries more than one index", () => {
    startWidget();
    tapHandler?.({ source: "UtopiaPinned", target: "__expo_widgets_target_0_2_water_intake" });
    expect(openURL).toHaveBeenCalledWith("utopia://app/water_intake");
  });

  it("ignores interactions from other widgets", () => {
    startWidget();
    openURL.mockClear();
    tapHandler?.({ source: "Other", target: "__expo_widgets_target_0_todo" });
    expect(openURL).not.toHaveBeenCalled();
  });
});

describe("a press while Utopia is closed", () => { // no JS listener runs then: the press itself must leave the link in the props, where modules/utopia-voice (WidgetOpens) sees it
  type El = { type?: unknown; props?: { onClick?: () => { open?: { url: string; at: number } }; children?: unknown } };
  const presses = (x: unknown): (() => { open?: { url: string; at: number } })[] => Array.isArray(x) ? x.flatMap(presses) : !x || typeof x !== "object" ? [] : [...((x as El).props?.onClick ? [(x as El).props!.onClick!] : []), ...presses((x as El).props?.children)];
  const props = (apps: unknown[]) => ({ ...snapshot, apps, look: { light: {}, dark: {} }, style: { size: {}, round: 12 }, home: "utopia://home" });
  const urls = (apps: unknown[]) => presses(views.UtopiaPinned!(props(apps), { colorScheme: "light", widgetFamily: "systemMedium" })).map((f) => f().open);
  it("each card leaves its own app's link and when it was pressed", () => {
    const got = urls(snapshot.apps);
    expect(got.map((o) => o?.url)).toEqual(expect.arrayContaining(["utopia://app/todo", "utopia://app/water_intake"]));
    for (const o of got) expect(o!.at).toBeGreaterThan(Date.now() - 5000);
  });
  it("an empty widget opens Utopia", () => expect(urls([]).map((o) => o?.url)).toEqual(["utopia://home"]));
});

describe("appUrlForTarget", () => {
  const apps = snapshot.apps;
  it("resolves the app id embedded in the target", () => {
    expect(appUrlForTarget("__expo_widgets_target_0_todo", apps)).toBe("utopia://app/todo");
    expect(appUrlForTarget("__expo_widgets_target_3_water_intake", apps)).toBe("utopia://app/water_intake");
  });
  it("falls back to the app home for an unknown or malformed target", () => {
    expect(appUrlForTarget("__expo_widgets_target_0_gone", apps)).toBe("utopia://");
    expect(appUrlForTarget("garbage", apps)).toBe("utopia://");
  });
});

it("many saves in a row (typing a note) work the widgets out once, not once a save", () => {
  vi.useFakeTimers();
  const stop = startWidget();
  drawn.mockClear();
  for (let i = 0; i < 20; i++) { saveCb!(); vi.advanceTimersByTime(80); }
  vi.advanceTimersByTime(5000);
  expect(drawn).toHaveBeenCalledTimes(1);
  saveCb!();
  stop(); // nothing is left running
  vi.advanceTimersByTime(5000);
  expect(drawn).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});
