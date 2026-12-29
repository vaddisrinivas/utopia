// @vitest-environment jsdom
// A phone's catalog files are unsigned (no url): an app nobody changed still takes the newer one, known by its content; everything else stays.
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { catalogFile, type UtopiaPackage } from "@utopia/runtime/package";
import { contentOf, rev } from "@utopia/spec/sign";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

const file = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8")), older = { ...file, description: "as an earlier release shipped it" };
const app = (f: object) => catalogFile(structuredClone(f)).app;
const known = { notes: Buffer.from(contentOf(app(older)).slice(0, 12), "hex").toString("base64") };
let list: () => unknown = () => known;
vi.doMock("@utopia/device/shippedContent.gen.json", () => ({ get default() { return list(); } }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => [file], retiredApp: async () => undefined }));

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { useApp } = await import("../src/shell/useApp");
const { stayedBehind } = await import("@utopia/device/shipped");
beforeEach(() => { disk.clear(); list = () => known; });
afterEach(cleanup);

const data = { items: [{ id: "a", title: "kept" }] };
async function open(copy: UtopiaPackage, before?: () => void) {
  library.install(copy);
  library.grant("notes");
  library.save("notes", data);
  before?.();
  const { result } = renderHook(() => useApp("notes"));
  expect(result.current.runtime).toBeTruthy(); // at once, with what is there: the check comes beside it
  await act(async () => void (await new Promise((r) => setTimeout(r, 1500))));
  return library.get("notes")!;
}
const moved = (p: UtopiaPackage) => p.description === file.description;
/** The check loads its list with import(), which waits for vitest's main process: under a full run that took longer than the pause above. So what must come is waited for. */
const comes = (what: () => boolean) => act(() => vi.waitFor(() => expect(what()).toBe(true), { timeout: 15_000, interval: 50 }));

it("a shipped copy moves, with its data and its earlier yes", async () => {
  await open(app(older));
  await comes(() => moved(library.get("notes")!));
  expect(library.granted("notes")).toBe(true);
  expect(library.data("notes")).toMatchObject(data);
  expect(stayedBehind("notes")).toBe(false);
});
it.each([["a changed copy", () => ({ ...app(older), name: "Mine" })], ["a changed copy that claims the old rev", () => { const a = app(older); return { ...a, name: "Mine", utopia: { ...a.utopia, rev: rev(older) } }; }]])("%s stays, and is told of the newer one", async (_, copy) => {
  expect((await open(copy())).name).toBe("Mine");
  await comes(() => stayedBehind("notes"));
  expect(library.get("notes")!.name).toBe("Mine"); // still, once the check is through
});
it("a signed copy from another publisher stays", async () => {
  expect(moved(await open(app(older), () => disk.set("utopia:signer:notes", "ab".repeat(32))))).toBe(false);
});
it.each([["noted as got from it", () => disk.set("utopia:from:notes", JSON.stringify({ url: "https://src.example/notes.json" }))], ["listed by it", () => disk.set("utopia:repo", JSON.stringify([older]))]])("an app from an added source (%s) never moves this way", async (_, mark) => {
  expect(moved(await open(app(older), mark))).toBe(false);
});
it.each([["missing", () => { throw new Error("no file"); }], ["broken", () => null]])("with the list %s everything stays and the app opens", async (_, broken) => {
  list = broken;
  expect(moved(await open(app(older)))).toBe(false);
});
