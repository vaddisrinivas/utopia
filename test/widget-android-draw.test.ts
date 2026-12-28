// What the Android widgets draw (WIDGETS): a number keeps its label, and an empty widget still answers a tap by opening Utopia.
import { readFileSync } from "node:fs";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ draw: {} as Record<string, (p: unknown, e: unknown) => unknown>, tap: undefined as ((e: { source: string; target: string }) => void) | undefined, openURL: vi.fn(), updates: {} as Record<string, ReturnType<typeof vi.fn>>, scheme: undefined as (() => void) | undefined }));
vi.mock("expo-widgets", () => ({
  createWidget: (n: string, f: (p: unknown, e: unknown) => unknown) => ((h.draw[n] = f), { updateSnapshot: (h.updates[n] = vi.fn()) }),
  addUserInteractionListener: (cb: typeof h.tap) => ((h.tap = cb), { remove: vi.fn() }),
}));
vi.mock("@expo/ui/jetpack-compose", () => ({ Button: "Button", Image: "Image", Column: "Column", LinearProgressIndicator: "P", Checkbox: "Checkbox", LazyColumn: "LazyColumn", Row: "Row", Spacer: "Spacer", Text: "Text" }));
vi.mock("@expo/ui/jetpack-compose/modifiers", () => ({ background: () => ({}), cornerRadius: () => ({}), fillMaxSize: () => ({}), fillMaxWidth: () => ({}), height: () => ({}), padding: () => ({}), weight: () => ({}) }));
vi.mock("@utopia/device/widgetNodes", () => ({ widgetsSnapshot: () => ({ v: 1, at: 0, widgets: [] }) }));
vi.mock("@utopia/native/widgetPics", () => ({ withPictures: async (x: unknown) => x }));
vi.mock("@utopia/native/actionWidget", () => ({ NAME: "UtopiaActions", quickKey: () => undefined, startActions: () => () => undefined }));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null, requireOptionalNativeModule: () => null }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Appearance: { addChangeListener: (f: () => void) => ((h.scheme = f), { remove: vi.fn() }) }, AppState: { addEventListener: () => ({ remove: vi.fn() }) }, Linking: { openURL: h.openURL } }));
vi.mock("@utopia/device/device", () => ({ library: { onSave: () => () => undefined, pinned: () => [] } }));
vi.mock("@utopia/device/home", () => ({ widgetSnapshot: () => ({ v: 1, at: 0, apps: [] }), onHome: () => () => undefined }));

const { startWidget } = await import("@utopia/native/widget.android");
const { link } = await import("@utopia/util/brand");
type El = { type: unknown; key: string | null; props: { children?: ReactNode } };
const all = (n: unknown): El[] => (Array.isArray(n) ? n.flatMap(all) : isValidElement(n) ? [n as El, ...all((n as El).props.children)] : []);
const c = { bg: "#fff", text: "#000", muted: "#888" };
const base = { look: { light: c, dark: c }, style: { size: { xs: 1, sm: 2, lg: 3, xl: 4 }, round: 1 } };
const drawn = (name: string, p: object) => all(h.draw[name]!({ ...base, ...p }, { colorScheme: "light" }));

describe("Android widgets drawing", () => {
  it("a number keeps its label", () => {
    const els = drawn("Utopia", { widgets: [{ key: "a", title: "My Day", buttons: [], nodes: [{ t: "stat", label: "Done today", value: "0" }] }] });
    expect(els.map((e) => e.props.children)).toContain("Done today");
  });
  it("a ring is as full as it is, and a list row is a line, not a box that does nothing", () => {
    const els = drawn("Utopia", { widgets: [{ key: "a", title: "My Day", buttons: [], nodes: [{ t: "ring", pct: 0.8 }, { t: "list", items: ["Milk"] }] }] });
    expect(els.find((e) => e.type === "P")!.props).toMatchObject({ progress: 0.8 });
    expect(els.map((e) => e.props.children)).toContain("• Milk"); expect(els.some((e) => e.type === "Checkbox")).toBe(false);
  });
  it("an iPhone's Home widgets are drawn again after a save with no app pinned too", () => expect(readFileSync("packages/native/widget.ios.tsx", "utf8")).toContain("library.onSave(soon)"));
  it.each([["UtopiaPinned", { apps: [] }], ["Utopia", { widgets: [] }], ["UtopiaActions", { items: [] }]])("an empty %s opens Utopia on a tap", (name, p) => {
    startWidget();
    h.openURL.mockClear();
    const col = drawn(name, p).find((e) => e.key === "_home");
    expect(col && all(col.props.children).some((e) => e.type === "Button")).toBe(true);
    h.tap!({ source: name, target: "__expo_widgets_target_0__home" });
    expect(h.openURL).toHaveBeenCalledWith(link());
  });
  it("a light or dark switch redraws the Utopia widget too", async () => {
    startWidget();
    await new Promise((r) => setTimeout(r, 20)); // the first draw
    h.updates.Utopia!.mockClear();
    h.scheme!();
    await vi.waitFor(() => expect(h.updates.Utopia).toHaveBeenCalled());
  });
});
