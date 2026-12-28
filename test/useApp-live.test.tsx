// @vitest-environment jsdom
// What arrives while an app is open must not close the field or form a person is in (USEAPP), and a removed app is gone from its screen until it is brought back (SHELL2-2, SHELL2-3).
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import type { AppRuntime } from "@utopia/runtime/runtime";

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
const { tell } = await import("@utopia/util/changes");
const { saveResume, endResume } = await import("@utopia/device/resume");
const { surfaces } = await import("@utopia/runtime/package");
const { removeApp } = await import("@utopia/device/undo");
const { useApp } = await import("../src/shell/useApp");
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));
const open = async (id: string) => { const r = renderHook(() => useApp(id)); await settle(); return r.result; };

beforeEach(() => { disk.clear(); SHIPPED.forEach((p) => library.install(p)); library.grant("notes"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const write = (a: { runtime: AppRuntime | null }, path: string, v: unknown) => act(async () => a.runtime!.write(path, v));
const newer = () => ({ ...structuredClone(SHIPPED[0]!), description: "a newer one" });

it("another device's data comes into the open app: same screen, what is typed stays", async () => {
  const app = await open("notes"), { gen, runtime } = app.current;
  await write(app.current, "/draft", { title: "half a tho" });
  await act(async () => void library.change("notes", () => ({ probe: "theirs" }) as never));
  await settle();
  expect(app.current).toMatchObject({ gen, runtime });
  expect(runtime!.data).toMatchObject({ probe: "theirs", draft: { title: "half a tho" } });
  await write(app.current, "/draft/title", "half a thought");
  expect(library.data("notes")).toMatchObject({ probe: "theirs", draft: { title: "half a thought" } });
});
it("a change told (starters landed, an Undo) does not start the open app again, and shows the data as it is now", async () => {
  const app = await open("notes"), { gen, runtime } = app.current;
  await write(app.current, "/draft", { title: "half" });
  library.save("notes", { ...library.data("notes")!, probe: 2 });
  await act(async () => tell());
  expect(app.current).toMatchObject({ gen, runtime });
  expect(runtime!.data).toMatchObject({ probe: 2, draft: { title: "half" } });
});
it("a new version waits until nobody is writing or in a field, then opens with the draft", async () => {
  const app = await open("notes"), { gen } = app.current, now = Date.now();
  await write(app.current, "/draft", { title: "half" });
  await act(async () => { library.install(newer()); tell(); });
  await settle();
  expect(app.current.gen).toBe(gen);
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now + 120_000), field = document.body.appendChild(document.createElement("input"));
  field.focus();
  const later = () => act(async () => void (await new Promise((r) => setTimeout(r, 1300))));
  await later();
  expect(app.current.gen).toBe(gen); // idle, but still in the field
  field.remove();
  await later();
  expect(app.current.gen).not.toBe(gen);
  expect(app.current.pkg!.description).toBe("a newer one");
  expect(app.current.runtime!.data).toMatchObject({ draft: { title: "half" } });
  clock.mockRestore();
});
it("data that arrives in the middle of an action waits for its end; both are there then", async () => {
  const app = await open("notes"), rt = app.current.runtime!;
  let go!: (v: unknown) => void;
  (rt as unknown as { host: object }).host = { ...(rt as unknown as { host: object }).host, native: () => new Promise((r) => (go = r)) };
  const done = rt.run([{ set: "/mine", to: 1 }, { native: "battery" }] as never, {});
  await vi.waitFor(() => expect([typeof go, rt.failures]).toEqual(["function", []]));
  await act(async () => void library.change("notes", () => ({ probe: "theirs" }) as never));
  expect(rt.data).toMatchObject({ mine: 1 });
  await act(async () => { go(1); await done; });
  await settle();
  expect(app.current.runtime).toBe(rt);
  expect(rt.data).toMatchObject({ probe: "theirs", mine: 1 });
  expect(library.data("notes")).toMatchObject({ probe: "theirs", mine: 1 });
});
it("a removed app leaves its screen and stores nothing more; Undo brings it back there", async () => {
  const app = await open("notes"), rt = app.current.runtime!;
  await write(app.current, "/probe", "mine");
  let undo!: () => void;
  await act(async () => { undo = removeApp("notes"); });
  await settle();
  expect(app.current).toMatchObject({ runtime: null, gate: "removed" });
  expect(() => rt.write("/probe", "after")).toThrow(/no longer on this device/); // an action that was still going is told so
  await settle();
  expect([disk.get("utopia:data:notes"), library.get("notes")]).toEqual([undefined, null]);
  await act(async () => undo());
  await settle();
  expect(app.current.runtime!.data).toMatchObject({ probe: "mine" });
});
it("the link of a removed app installs nothing over what Recently removed keeps", async () => {
  library.save("notes", { ...library.data("notes"), probe: "mine" });
  removeApp("notes");
  const app = await open("notes");
  expect([app.current.gate, library.get("notes")]).toEqual(["removed", null]);
  await act(async () => { library.untrash(library.trash()[0]!.at); });
  await settle();
  expect(app.current.runtime!.data).toMatchObject({ probe: "mine" });
});
it("Start over on an app picked up where it was left: its first screen, no note, the data as it was", async () => {
  const [first, second] = surfaces(SHIPPED[0]!);
  library.save("notes", { ...library.data("notes"), probe: "mine" });
  saveResume("notes", [first!, second!], "later");
  const app = await open("notes");
  expect([app.current.runtime!.stack, app.current.pick]).toEqual([[first, second], { picked: "1", note: "later" }]);
  await act(async () => { endResume("notes"); tell(); });
  expect([app.current.runtime!.stack, app.current.pick]).toEqual([[first], {}]);
  expect(library.data("notes")).toMatchObject({ probe: "mine" });
});
it("a rule about what the app may read (a workplace begins to manage an app here) reaches the open screen at once", async () => {
  const { rulesChanged } = await import("@utopia/net/rules"), app = await open("notes"), relink = vi.spyOn(app.current.runtime!, "relink");
  await act(async () => rulesChanged()); expect(relink).toHaveBeenCalledTimes(1);
});
