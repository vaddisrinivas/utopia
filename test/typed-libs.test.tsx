// @vitest-environment jsdom
// An empty sync while someone types in the text of a note. Cursor, selection and undo live in the editor's own page: they stay as long as that page is not opened again and nothing is written into it.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { forwardRef, useEffect, useImperativeHandle, type ReactNode } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const file = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const SHIPPED = ["notes", "ad-spend"].map(file);
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useIsFocused: () => true, useLocalSearchParams: () => ({ id: "notes" }), Stack: { Screen: ({ options }: { options: Record<string, unknown> }) => <>{(options.headerRight as (() => ReactNode) | undefined)?.()}</> } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("@utopia/runtime/startersLoad", async (orig) => ({ ...(await orig<object>()), loadStarters: async () => SHIPPED, startersNow: () => SHIPPED }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => SHIPPED }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });


await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");

vi.doMock("expo-status-bar", () => ({ StatusBar: () => null }));
let offered: (() => void) | undefined;
vi.doMock("@utopia/util/toast", async (orig) => ({ ...(await orig<object>()), toast: (_: string, undo?: () => void) => void (undo && (offered = undo)) }));
let id = "notes", arrive!: () => void, gate: Promise<void>;
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useIsFocused: () => true, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => (id === "ad-spend" ? { id, screen: "add" } : { id }), Stack: { Screen: () => null } }));
/** The app's libraries come in when the test says, as on a busy phone. */
vi.doMock("@utopia/runtime/typefns", async (orig) => { const real = await orig<typeof import("@utopia/runtime/typefns")>(); return { ...real, loadTypes: async (p: unknown) => { await gate; return real.loadTypes(p); } }; });
vi.setConfig({ testTimeout: 60_000 });
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const { default: AppScreen } = await import("../src/app/app/[id]");
const libraries = async () => { await act(async () => arrive()); await wait(800); };
const open = async (app: string) => { id = app; if (!library.get(app)) library.install(SHIPPED.find((p) => p.utopia.id === app)!); library.grant(app); render(<AppScreen />); await wait(800); process.stdout.write(`SCREEN ${app}: ${document.body.textContent!.slice(0, 500)}\n`); };
const show = (t: string) => process.stdout.write(`SCREEN ${t}: ${document.body.textContent!.slice(0, 400)} LABELS ${[...document.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).join("|").slice(0, 400)}\n`);
const tap = async (el: Element) => { await act(async () => void fireEvent.click(el)); await wait(300); show("after tap"); };
const type = (node: Element, value: string) => act(async () => void fireEvent.change(node, { target: { value } }));
beforeEach(() => { gate = new Promise<void>((r) => (arrive = r)); disk.clear(); offered = undefined; });
afterEach(cleanup);

const mounted = async (app: string) => {
  cleanup();
  library.install(SHIPPED.find((p) => p.utopia.id === app)!); library.grant(app);
  const { useApp } = await import("../src/shell/useApp"), h = renderHook(() => useApp(app));
  await wait(800);
  return () => h.result.current.runtime!;
};
const act1 = (rt: any, name: string, context = {}) => act(async () => { await rt.onAction({ action: { name, context } }); });

// First: the libraries stay loaded for the rest of the file.
it("the libraries arrive while an action runs: its end brings the figures in, and the entry is there once", async () => {
  const rt = await mounted("notes"), week = () => (rt().data as any).view.s.week, first = rt();
  first.acting++; // one of its actions is under way, on a step that shows nothing until it ends
  await libraries();
  const during = week();
  await act(async () => void first.acting--);
  await wait(300);
  expect([typeof during, typeof week(), rt() === first]).toEqual([expect.not.stringMatching("number"), "number", true]);
});
it("a form with several fields: each keeps its place, takes the letters heard late, and saves once", async () => {
  await open("ad-spend");
  const rows = () => (library.data("ad-spend")!.campaigns ?? library.data("ad-spend")!.items) as { id: string; name: string }[];
  const name = screen.getByLabelText("Name"), spend = screen.getByLabelText("Spend ($)");
  await libraries();
  await type(name, "Spring"); await type(spend, "12");
  expect([screen.getByLabelText("Name"), screen.getByLabelText("Spend ($)")]).toEqual([name, spend]);
  expect(library.data("ad-spend")!.draft).toMatchObject({ name: "Spring", spend: "12" });
  await tap(screen.getAllByText("Save")[0]!);
  expect(rows().filter((r) => r.name === "Spring")).toHaveLength(1);
});
it("an open dialog stays open", async () => {
  library.install(SHIPPED[0]!);
  library.change("notes", () => ({ pages: [{ id: "n1", title: "Welcome to Notes", body: "one", tags: [], icon: "", photo: "", folder: "", parent: "", remind: "", color: "", sketch: "", pinned: false, updated: "2026-12-12T08:00:00", created: "2026-12-12T08:00:00" }] }) as never);
  await open("notes");
  await tap(screen.getAllByText("Welcome to Notes")[0]!);
  await tap(screen.getByText(/Attachments/));
  const dialog = () => screen.queryAllByLabelText("Close")[0];
  const before = dialog();
  expect(before).toBeTruthy();
  await libraries();
  expect(dialog()).toBe(before);
});
it("Add tapped, then the libraries: one entry and the figure", async () => {
  const rt = await mounted("notes"), first = rt();
  await act(async () => void first.write("/ui/quick", "Own cured 5"));
  await act(async () => { const going = first.onAction({ action: { name: "quick", context: {} } } as never); arrive(); await going; });
  await wait(800);
  expect((library.data("notes")!.pages as { title: string }[]).filter((p) => p.title === "Own cured 5")).toHaveLength(1);
  expect(typeof (rt().data as any).view.s.week).toBe("number");
});
it("Undo of a removed row still works after the libraries came", async () => {
  library.install(SHIPPED[1]!);
  library.save("ad-spend", { campaigns: [{ id: "c1", name: "Spring", spend: "12", channel: "Search" }] } as never);
  const rt = await mounted("ad-spend"), rows = () => (library.data("ad-spend")!.campaigns as unknown[]).length;
  await libraries();
  await act1(rt(), "delete_row", { id: "c1" });
  expect(rows()).toBe(0);
  await act(async () => offered!());
  await wait(300);
  expect(rows()).toBe(1);
});
