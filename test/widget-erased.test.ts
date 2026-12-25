// Erased means erased (ADR 0172): what a home-screen widget keeps natively is what it was last handed, so an erase hands each one empty content.
import { expect, it, vi } from "vitest";

const handed = vi.hoisted(() => new Map<string, { apps?: unknown[]; widgets?: unknown[]; items?: unknown[]; tapped?: unknown[]; said?: string }>());
const parts = vi.hoisted(() => (names: string) => Object.fromEntries(names.split(" ").map((n) => [n, () => ({})])));
vi.mock("expo-widgets", () => ({
  createWidget: (name: string) => ({ updateSnapshot: (p: object) => void handed.set(name, p), getTimeline: async () => [{ props: { tapped: [{ k: "diary", at: 1 }] } }] }),
  addUserInteractionListener: () => ({ remove() {} }),
}));
vi.mock("@expo/ui/swift-ui", () => parts("Button HStack Image Link ProgressView Spacer Text VStack"));
vi.mock("@expo/ui/swift-ui/modifiers", () => parts("aspectRatio buttonStyle containerBackground font foregroundStyle frame lineLimit minimumScaleFactor resizable tint widgetURL"));
vi.mock("@expo/ui/jetpack-compose", () => parts("Button Checkbox Column Image LazyColumn LinearProgressIndicator Row Spacer Text"));
vi.mock("@expo/ui/jetpack-compose/modifiers", () => parts("background cornerRadius fillMaxSize fillMaxWidth height padding weight"));
vi.mock("@utopia/native/widgetPics", () => ({ withPictures: async (x: unknown) => x }));
vi.mock("@utopia/native/actionWidget", () => ({ NAME: "UtopiaActions", quickKey: () => undefined, startActions: (draw: (p: object) => void) => (draw({ items: [{ key: "diary", label: "Write in Diary" }], tapped: [], said: "Diary: saved" }), () => undefined) }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, requireOptionalNativeModule: () => null, requireNativeView: () => () => null }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Appearance: { addChangeListener: () => ({ remove() {} }) }, AppState: { addEventListener: () => ({ remove() {} }) }, Linking: { openURL: () => undefined } }));
vi.mock("@utopia/device/device", () => ({ library: { onSave: () => () => undefined, pinned: () => ["diary"], get: () => undefined } }));
vi.mock("@utopia/device/page", () => ({ page: { on: () => () => undefined } }));
vi.mock("@utopia/device/home", () => ({ widgetSnapshot: () => ({ v: 1, at: 0, apps: [{ id: "diary", name: "Diary", icon: "", color: "#000", url: "utopia://app/diary", stats: [{ label: "today", value: "private" }] }] }), onHome: () => () => undefined }));
vi.mock("@utopia/device/widgetNodes", () => ({ widgetsSnapshot: () => ({ v: 1, at: 0, widgets: [{ key: "w", title: "Diary", nodes: [{ t: "text", text: "private" }], buttons: [] }] }) }));

it.each(["ios", "android"])("%s: every widget is handed empty content, not a last copy", async (os) => {
  handed.clear();
  vi.resetModules();
  const { startWidget, emptyWidgets } = await import(`../packages/native/widget.${os}.tsx`);
  // the widget reaches the library through its port (ADR 0097), which device.ts fills as the app starts; after resetModules the port is a new, empty one
  (await import("@utopia/util/libraryPort")).setLibrary((await import("@utopia/device/device")).library as never);
  startWidget();
  await vi.waitFor(() => expect(JSON.stringify([...handed])).toContain("private"));
  await emptyWidgets();
  expect(handed.size).toBe(3);
  expect(JSON.stringify([...handed])).not.toMatch(/private|Diary|diary/);
});
