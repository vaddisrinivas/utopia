// @vitest-environment jsdom
// NOTE-android-rest: one app open on two screens (a link over the open app). A change from outside made the two reload each other without end, and what was typed meanwhile was lost.
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

const file = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const SHIPPED = ["notes"].map(file);
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("@utopia/runtime/startersLoad", async (orig) => ({ ...(await orig<object>()), loadStarters: async () => SHIPPED, startersNow: () => SHIPPED }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => SHIPPED }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });


await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { useApp } = await import("../src/shell/useApp");
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));
const open = async (id: string) => { const r = renderHook(() => useApp(id)); await settle(); return r.result; };

beforeEach(() => { disk.clear(); SHIPPED.forEach((p) => library.install(p)); library.grant("notes"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
type Note = { title: string; body: string };
const notes = () => (library.data("notes") as unknown as { pages: Note[] }).pages, blank = () => notes().filter((p) => !p.title);
const newNote = (rt: { onAction(m: never): Promise<unknown>; current: string }) => act(async () => void (await rt.onAction({ version: "1.0", action: { name: "new", surfaceId: rt.current, sourceComponentId: "x", timestamp: "", context: {} } } as never)));
const type = (rt: { processor: { process(m: never): unknown }; current: string }, text: string) => rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: rt.current, path: "/pages/0/body", value: text } } as never);

it("a change from outside: both screens settle, and every letter typed is there", async () => {
  const app = await open("notes");
  await newNote(app.current.runtime!);
  renderHook(() => useApp("notes", undefined, "notes"));
  await settle();
  const save = vi.spyOn(library, "save");
  library.change("notes", () => ({ probe: 1 }) as never);
  for (const text of ["a", "ab", "abc"]) { await act(async () => type(app.current.runtime!, text)); await settle(); }
  const n = save.mock.calls.length;
  await settle(); await settle();
  expect(save.mock.calls.length).toBe(n); // at rest: nobody writes, so nobody reloads
  expect(blank().map((p) => p.body)).toEqual(["abc"]);
});
it("started again while open: a letter that arrives before the screen has its data does not replace the app's data", async () => {
  const app = await open("notes"), rt = app.current.runtime!, all = notes().length;
  await newNote(rt);
  const again = new AppRuntime(rt.pkg, library.data("notes"), { save: (d) => void library.save("notes", d) });
  again.resume([...rt.stack]);
  type(again, "x");
  expect(notes().length).toBe(all + 1);
  expect(blank()[0]!.body).toBe("x");
});
