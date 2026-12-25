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
vi.setConfig({ testTimeout: 60_000 });
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
let say: (m: object) => void = () => undefined, opened = 0;
const told: { t: string }[] = [];
vi.doMock("react-native-webview", async (orig) => { // one stub stands in for the icons too (vitest.config.mts), so its parts stay
  const stub = await orig<{ default: { glyphMap: object } }>();
  const WebView = forwardRef(function Page({ onMessage }: { onMessage: (e: object) => void }, ref) {
    say = (m) => onMessage({ nativeEvent: { data: JSON.stringify({ v: 1, ...m }) } });
    useImperativeHandle(ref, () => ({ injectJavaScript: (js: string) => void told.push(JSON.parse(/\{data:(.*)\}\)\);true$/.exec(js)![1]!)) }));
    useEffect(() => void opened++, []);
    return null;
  });
  return { ...stub, WebView, default: stub.default };
});
const { default: AppScreen } = await import("../src/app/app/[id]");
const text = (s: string) => [{ object: "block", id: "1", type: "paragraph", has_children: false, paragraph: { rich_text: [{ type: "text", text: { content: s }, plain_text: s }] } }];
const sync = () => act(async () => { changed.forEach((f) => f()); await new Promise((r) => setTimeout(r, 20)); });
const DAY = "2026-12-12T08:00:00", page = { id: "n1", title: "My note", body: "one two three", tags: [], icon: "", photo: "", folder: "", parent: "", remind: "", color: "", sketch: "", pinned: false, locked: false, archived: false, trashed: false, updated: DAY, created: DAY, at: DAY };
beforeEach(() => { disk.clear(); library.install(SHIPPED[0]!); library.grant("notes"); library.change("notes", () => ({ pages: [page] }) as never); });
afterEach(cleanup);

it("writes nothing into the open editor and doesn't open it again, before and after the typed text is saved", async () => {
  render(<AppScreen />); await wait(600);
  fireEvent.click(screen.getAllByText("My note")[0]!);
  await vi.waitFor(() => expect(opened).toBe(1), 20_000);
  act(() => { say({ t: "ready" }); say({ t: "caret", on: true }); });
  await wait(100);
  told.length = 0;
  act(() => say({ t: "change", blocks: text("half a tho") }));
  await sync(); // still waiting to be saved
  await wait(700);
  const saved = JSON.stringify(library.data("notes"));
  expect(saved).toContain("half a tho");
  for (let i = 0; i < 3; i++) await sync();
  act(() => say({ t: "change", blocks: text("half a thought") }));
  await sync(); await wait(700); await sync();
  expect(JSON.stringify(library.data("notes"))).toContain("half a thought");
  expect({ told, opened }).toEqual({ told: [], opened: 1 });
  const theirs = JSON.parse(JSON.stringify(library.data("notes")).replaceAll("half a thought", "from the tablet")); // the counter-test: a sync that brings something does write into it
  library.save("notes", theirs);
  await wait(100);
  expect(told.map((m) => m.t)).toContain("set");
});
