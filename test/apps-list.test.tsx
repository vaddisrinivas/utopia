// @vitest-environment jsdom
// Settings › Apps (ADR 0029): compact rows that open the app's page, search and sort, system apps behind a switch, and removing or clearing several at once with one Undo.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "../src/utopia/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, NativeModule: class {}, requireNativeModule: () => ({}), registerWebModule: (c: unknown) => c, EventEmitter: class {} }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn(), back: vi.fn(), canGoBack: () => true }, usePathname: () => "/", Stack: { Screen: () => null }, useLocalSearchParams: () => ({}), useFocusEffect: (f: () => void) => useEffect(() => f(), [f]) }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const { library } = await import("../src/utopia/device");
const { AppsList, bytesText } = await import("../src/shell/AppsList");
const { removeMany, resetMany } = await import("../src/shell/undo");
const { stamp } = await import("../src/utopia/appsettings");
const { Toasts } = await import("../src/renderer/ui");

const make = (id: string, name: string): ReturnType<typeof parsePackage> => parsePackage({ name, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const NAMES: [string, string][] = [["alpha", "Alpha"], ["beta", "Beta"], ["gamma", "Gamma"], ["wg-chess", "Chess saves"]];
beforeEach(() => {
  disk.clear();
  NAMES.forEach(([id, n], i) => { library.install(make(id, n)); library.save(id, { items: Array.from({ length: (i + 1) * 40 }, (_, k) => ({ id: String(k), text: "x".repeat(20) })) }); });
});
afterEach(() => (cleanup(), push.mockClear()));
const rowsOf = () => screen.queryAllByTestId(/^app-row-/).map((r) => r.getAttribute("data-testid")!.slice(8));

describe("the list", () => {
  it("one compact row per app: tapping opens its settings page; system apps are behind a switch", () => {
    render(<AppsList />);
    expect(rowsOf()).toEqual(["alpha", "beta", "gamma"]);
    fireEvent.click(screen.getByTestId("app-row-beta"));
    expect(push).toHaveBeenCalledWith("/app/beta/settings");
    expect(screen.queryByText("Remove")).toBeNull(); // no destructive buttons on the list
    fireEvent.click(screen.getByLabelText("Show system apps"));
    expect(rowsOf()).toContain("wg-chess");
    expect(screen.getByText(/^Apps use \d+ KB$/)).toBeTruthy();
    expect(bytesText(5 * 1024 * 1024)).toBe("5.0 MB");
  });
  it("searches by name and sorts by size or by use", () => {
    stamp("alpha");
    render(<AppsList />);
    fireEvent.change(screen.getByLabelText("Search your apps"), { target: { value: "gam" } });
    expect(rowsOf()).toEqual(["gamma"]);
    fireEvent.change(screen.getByLabelText("Search your apps"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Size"));
    expect(rowsOf()).toEqual(["gamma", "beta", "alpha"]);
    fireEvent.click(screen.getByText("Recently used"));
    expect(rowsOf()[0]).toBe("alpha");
  });
});

describe("select several", () => {
  it("Remove 3 apps asks once, lists them with their size, and removes them to Undo; Undo brings all back with their data", async () => {
    const data = Object.fromEntries(["alpha", "beta", "gamma"].map((id) => [id, library.data(id)]));
    render(<><AppsList /><Toasts /></>);
    fireEvent.click(screen.getByText("Select"));
    fireEvent.click(screen.getByText("Select all"));
    expect(screen.getByText("3 selected")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getAllByText("Remove 3 apps")[0]));
    expect(screen.getByText("Alpha, Beta, Gamma")).toBeTruthy();
    expect(library.ids()).toHaveLength(4); // nothing yet
    await act(async () => void fireEvent.click(screen.getAllByText("Remove 3 apps").at(-1)!));
    expect(library.ids()).toEqual(["wg-chess"]);
    expect(screen.getByText("Removed 3 apps")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByText("Undo")));
    expect(library.ids().sort()).toEqual(["alpha", "beta", "gamma", "wg-chess"]);
    for (const id of ["alpha", "beta", "gamma"]) expect(library.data(id)).toEqual(data[id]);
  });
  it("system apps can't be selected, and Select all leaves them out", () => {
    render(<AppsList />);
    fireEvent.click(screen.getByLabelText("Show system apps"));
    fireEvent.click(screen.getByText("Select"));
    fireEvent.click(screen.getByTestId("app-row-wg-chess"));
    expect(screen.getByText("0 selected")).toBeTruthy();
    fireEvent.click(screen.getByText("Select all"));
    expect(screen.getByText("3 selected")).toBeTruthy();
  });
  it("Done leaves selection mode; a row then opens its page again", () => {
    render(<AppsList />);
    fireEvent.click(screen.getByText("Select"));
    fireEvent.click(screen.getByTestId("app-row-alpha"));
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Done"));
    fireEvent.click(screen.getByTestId("app-row-alpha"));
    expect(push).toHaveBeenCalledWith("/app/alpha/settings");
  });
  it("Cmd-click enters selection; Shift-click picks a range", () => {
    render(<AppsList />);
    fireEvent.click(screen.getByTestId("app-row-alpha"), { metaKey: true });
    expect(screen.getByText("1 selected")).toBeTruthy();
    fireEvent.click(screen.getByTestId("app-row-gamma"), { shiftKey: true });
    expect(screen.getByText("3 selected")).toBeTruthy();
  });
  it("Escape leaves selection mode", () => {
    render(<AppsList />);
    fireEvent.click(screen.getByText("Select"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText("Select")).toBeTruthy();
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
