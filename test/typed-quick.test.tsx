// @vitest-environment jsdom
// An empty sync while someone types in the text of a note. Cursor, selection and undo live in the editor's own page: they stay as long as that page is not opened again and nothing is written into it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { forwardRef, useEffect, useImperativeHandle, type ReactNode } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const file = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const SHIPPED = ["notes"].map(file);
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
let arrive!: () => void, gate: Promise<void>;
/** The app's libraries (dates) come in when the test says, as on a busy phone. */
vi.doMock("@utopia/runtime/typefns", async (orig) => { const real = await orig<typeof import("@utopia/runtime/typefns")>(); return { ...real, loadTypes: async (p: unknown) => { await gate; return real.loadTypes(p); } }; });
vi.setConfig({ testTimeout: 60_000 });
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const { default: AppScreen } = await import("../src/app/app/[id]");
const field = () => screen.getByLabelText("Jot something down") as HTMLInputElement;
const addButton = () => screen.getByLabelText("Add this quick note");
const stored = () => (library.data("notes")?.ui as { quick?: string } | undefined)?.quick ?? "";
const entries = (t: string) => ((library.data("notes")?.pages ?? []) as { title: string }[]).filter((p) => p.title === t).length;
const libraries = async () => { await act(async () => arrive()); };
const newer = async () => { const p = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")); p.description += " Newer."; await act(async () => { library.install(parsePackage(p), undefined, true); changed.forEach((f) => f()); }); };
/** A letter event reaches the field it was typed into; if that field has been taken away meanwhile, nobody hears it. */
const heard = (node: HTMLInputElement, value: string) => act(async () => void fireEvent.change(node, { target: { value } }));
beforeEach(() => { gate = new Promise<void>((r) => (arrive = r)); disk.clear(); library.install(SHIPPED[0]!); library.grant("notes"); });
afterEach(cleanup);
const open = async () => { render(<AppScreen />); await wait(800); };

const unheard = async (rebuild: () => Promise<void>) => {
  await open();
  const node = field();
  await rebuild();
  await wait(1800);
  await heard(node, "Own cured 2");
  await wait(300);
  expect({ field: field().value, stored: stored() }, `same field: ${field() === node}`).toEqual({ field: "Own cured 2", stored: "Own cured 2" });
};
it("letters typed, not yet heard, then the libraries arrive: the text is in the field and stored", () => unheard(libraries));
// quarantine: srinivas until 2027-03-31: known gap, a newer version needs a new page and letters on their way go with the old one. Turns red when cured: make it a plain `it` then.
it.fails("letters typed, not yet heard, then a newer version lands: the text is in the field and stored", () => unheard(newer));
it("the field is left just as a newer version lands, its last letters not yet heard: the text is in the field and stored", async () => {
  await open();
  const node = field();
  await act(async () => { node.focus(); node.blur(); });
  await newer();
  await wait(300);
  await heard(node, "Own cured 5");
  await wait(300);
  expect([field().value, stored()]).toEqual(["Own cured 5", "Own cured 5"]);
});
it.each(["before", "during", "after"])("Add tapped %s the libraries come in: one entry, none twice", async (when) => {
  await open();
  await heard(field(), "Own cured 3");
  if (when === "after") { await libraries(); await wait(1800); }
  await act(async () => void fireEvent.click(addButton()));
  if (when === "during") await libraries();
  await wait(1800);
  if (when === "before") { await libraries(); await wait(1800); }
  expect([entries("Own cured 3"), field().value]).toEqual([1, ""]);
});
it("Add tapped and the screen left at once: one entry, or the text kept", async () => {
  await open();
  await heard(field(), "Own cured 4");
  await act(async () => void fireEvent.click(addButton()));
  cleanup();
  await libraries();
  await wait(1800);
  expect(entries("Own cured 4") === 1 || (entries("Own cured 4") === 0 && stored() === "Own cured 4")).toBe(true);
});
it("a newer version lands while nobody types: the page stays scrolled where it was", async () => {
  await open();
  const scroller = () => { let n: HTMLElement | null = field(); while (n && !/auto|scroll/.test(getComputedStyle(n).overflowY)) n = n.parentElement; return n!; };
  const was = scroller(), old = field();
  was.scrollTop = 420;
  await newer();
  await wait(1800);
  expect(field(), "the screen was rebuilt").not.toBe(old);
  expect(scroller()).toBe(was);
  expect(scroller().scrollTop).toBe(420);
});
it("somebody still waiting to be let in presses Add: the screen says why, and their words stay", async () => {
  const { current } = await import("@utopia/util/toast"), share = { relay: "https://r.example", code: "", app: "notes", owner: "ann", role: "viewer", me: "ben", key: "01".repeat(32) };
  const spy = vi.spyOn(library, "shareOf").mockImplementation((id) => (id === "notes" ? share : null) as never);
  try {
    await open();
    await heard(field(), "Let me in");
    await act(async () => void fireEvent.click(addButton()));
    await wait(100);
    expect(current()?.msg ?? "").toContain("Waiting for the owner to let you in");
    expect([entries("Let me in"), field().value]).toEqual([0, "Let me in"]);
  } finally { spy.mockRestore(); }
});
