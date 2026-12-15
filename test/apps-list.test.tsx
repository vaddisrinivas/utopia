// @vitest-environment jsdom
// Settings › Apps (ADR 0029), the system app `applist` on the `library` capability: rows that open the app's page, search and sort, system apps behind a switch,
// and removing or clearing several at once with one Undo.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseV1 as parsePackage } from "./support/v1";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, NativeModule: class {}, requireNativeModule: () => ({}), registerWebModule: (c: unknown) => c, EventEmitter: class {} }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn(), back: vi.fn(), canGoBack: () => true }, usePathname: () => "/", Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), useFocusEffect: (f: () => void) => useEffect(() => f(), [f]) }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const { library } = await import("../packages/device/device");
const { SYSTEM } = await import("../src/shell/sys");
const { AppRuntime } = await import("../packages/runtime/runtime");
const { removeMany, resetMany } = await import("../src/shell/undo");
const { stamp } = await import("../packages/runtime/appsettings");
const { Toasts } = await import("../src/renderer/ui");

const make = (id: string, name: string): ReturnType<typeof parsePackage> => parsePackage({ name, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const NAMES: [string, string][] = [["alpha", "Alpha"], ["beta", "Beta"], ["gamma", "Gamma"], ["wg-chess", "Chess saves"]];
beforeEach(() => {
  disk.clear();
  NAMES.forEach(([id, n], i) => { library.install(make(id, n)); library.save(id, { items: Array.from({ length: (i + 1) * 40 }, (_, k) => ({ id: String(k), text: "x".repeat(20) })) }); });
});
afterEach(() => (cleanup(), push.mockClear()));
/** The system app, headless: events run its ops through the registry, as SysApp does. */
const open = () => {
  const sys = SYSTEM.applist;
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => sys.mount!(), native: async (kind, args) => { try { return await sys.run!(kind.slice(4), (args ?? {}) as never); } finally { rt.relink(); } } });
  const d = () => rt.data as unknown as { sorted: { id: string }[]; chosen: string[]; picking: boolean; chosenCount: number; $sys: { library: { head: string } } };
  return { d, ids: () => d().sorted.map((r) => r.id), set: (path: string, v: unknown) => rt.write(path, v as never), press: (name: string, context: Record<string, unknown> = {}) => rt.onAction({ action: { name, surfaceId: "home", sourceComponentId: "x", timestamp: "", context } } as never) };
};

describe("the list", () => {
  it("one row per app; a row opens its settings page; system apps are behind a switch", async () => {
    const a = open();
    expect(a.ids()).toEqual(["alpha", "beta", "gamma"]);
    await a.press("open", { id: "beta" });
    expect(push).toHaveBeenCalledWith("/app/beta/settings");
    a.set("/withSystem", true);
    expect(a.ids()).toContain("wg-chess");
    expect(a.d().$sys.library.head).toMatch(/^Apps use \d+ KB$/);
  });
  it("searches by name and sorts by size or by use", () => {
    stamp("alpha");
    const a = open();
    a.set("/q", "gam");
    expect(a.ids()).toEqual(["gamma"]);
    a.set("/q", "");
    a.set("/sort", ["size"]);
    expect(a.ids()).toEqual(["gamma", "beta", "alpha"]);
    a.set("/sort", ["at"]);
    expect(a.ids()[0]).toBe("alpha");
  });
});

describe("select several", () => {
  it("Remove 3 apps asks once, then removes them to Undo; Undo brings all back with their data", async () => {
    const data = Object.fromEntries(["alpha", "beta", "gamma"].map((id) => [id, library.data(id)]));
    const a = open();
    render(<Toasts />);
    await a.press("toggle");
    await a.press("all");
    expect(a.d().chosenCount).toBe(3);
    await a.press("ask", { what: "remove" });
    expect(library.ids()).toHaveLength(4); // nothing yet
    await act(async () => void (await a.press("confirm")));
    expect(library.ids()).toEqual(["wg-chess"]);
    expect(a.d().picking).toBe(false);
    expect(screen.getByText("Removed 3 apps")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByText("Undo")));
    expect(library.ids().sort()).toEqual(["alpha", "beta", "gamma", "wg-chess"]);
    for (const id of ["alpha", "beta", "gamma"]) expect(library.data(id)).toEqual(data[id]);
  });
  it("system apps stay out of Select all unless shown", async () => {
    const a = open();
    await a.press("toggle");
    await a.press("all");
    expect(a.d().chosen.sort()).toEqual(["alpha", "beta", "gamma"]);
  });
  it("Done leaves selection mode and forgets the choice; Cancel keeps everything", async () => {
    const a = open();
    await a.press("toggle");
    await a.press("all");
    await a.press("ask", { what: "clear" });
    await a.press("cancel");
    expect(library.ids()).toHaveLength(4);
    await a.press("toggle");
    expect([a.d().picking, a.d().chosen]).toEqual([false, []]);
  });
});

describe("removeMany and resetMany", () => {
  it("one Undo restores every app in its place, with its data; a second Undo does nothing more", () => {
    const order = library.ids(), data = library.data("beta");
    const undo = removeMany(["alpha", "beta"]);
    expect(library.get("alpha")).toBeNull();
    expect(library.get("beta")).toBeNull();
    undo();
    expect(library.ids()).toEqual(order);
    expect(library.data("beta")).toEqual(data);
    undo();
    expect(library.ids()).toEqual(order);
  });
  it("clearing several empties each, and Undo puts the data back", () => {
    const a = library.data("alpha"), g = library.data("gamma");
    const undo = resetMany(["alpha", "gamma"]);
    expect(library.data("alpha")).toBeFalsy();
    undo();
    expect(library.data("alpha")).toEqual(a);
    expect(library.data("gamma")).toEqual(g);
  });
});
