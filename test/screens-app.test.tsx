// @vitest-environment jsdom
// The app route bridge while an app is open: a change from another device keeps you on your screen and brings the new version of the app; Android's Back goes back a screen.
import { act, cleanup, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";

const backs = vi.hoisted(() => [] as (() => boolean)[]);
vi.mock("react-native", async (orig) => ({ TVFocusGuideView: undefined, ...(await orig<object>()), Platform: { OS: "android", select: (o: Record<string, unknown>) => o.android ?? o.default }, BackHandler: { addEventListener: (_: string, f: () => boolean) => (backs.push(f), { remove: () => void backs.splice(backs.indexOf(f), 1) }) } }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({ setNotificationHandler: () => undefined, addNotificationResponseReceivedListener: () => ({ remove: () => undefined }), setNotificationChannelAsync: async () => undefined }));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ TVFocusGuideView: undefined, ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { useApp } = await import("../src/shell/useApp");
afterEach(cleanup);

const pkg = (id: string, title: string) => parseV1({
  name: "T", description: "t", utopia: { v: 1, id },
  messages: ["home", "add"].map((s) => ({ version: "1.0", createSurface: { surfaceId: s, catalogId: CATALOG_ID, dataModel: { n: 0 }, components: [{ id: "root", component: "Text", text: title }] } })),
});
const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));
const open = async (id: string) => {
  library.install(pkg(id, "one"));
  const h = renderHook(() => useApp(id));
  await wait();
  await act(async () => void (await h.result.current.runtime!.run([{ go: "add" }], {})));
  return h.result;
};

describe("an open app", () => {
  it("stays on the screen you are on when another device changes its data", async () => {
    const r = await open("stay"), before = r.current.runtime;
    library.save("stay", { n: 7 });
    await act(async () => changed.forEach((f) => f()));
    await wait();
    expect(r.current.runtime).toBe(before); // nothing starts over: the data comes into the open screen
    expect(before!.data.n).toBe(7);
    expect(before!.current).toBe("add");
  });
  it("takes the new version of the app that arrives from another device", async () => {
    const r = await open("fresh"), gen = r.current.gen;
    library.install(pkg("fresh", "two"), undefined, true);
    await act(async () => changed.forEach((f) => f()));
    await wait();
    expect(JSON.stringify(r.current.pkg)).toContain("two");
    expect(r.current.gen).toBeGreaterThan(gen); // the drawn screen is remounted: its header buttons act on the new runtime, not the old one
    expect(r.current.runtime!.current).toBe("add");
  });
  it("Android's Back goes back a screen, then leaves", async () => {
    const r = await open("back");
    const press = () => [...backs].reverse().some((f) => f());
    await act(async () => expect(press()).toBe(true));
    expect(r.current.runtime!.current).toBe("home");
    expect(press()).toBe(false);
  });
  it("keeps a row the assistant added while it was open", async () => {
    const r = await open("chat");
    library.save("chat", { rows: [] });
    await act(async () => changed.forEach((f) => f()));
    await wait();
    const { editList } = await import("@utopia/ai/agent");
    await act(async () => void editList({ app: "chat", list: "rows", add: { title: "milk" } }));
    await wait();
    await act(async () => r.current.runtime!.write("/n", 1));
    expect(JSON.stringify(library.data("chat"))).toContain("milk");
  });
});
