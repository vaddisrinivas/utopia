// @vitest-environment jsdom
// An open app at rest with sync on: a finished round must not ask for the next one. The store gives the fields of an app's data in its own order; the open app saved them back in the one it had, and that counted as a change: round after round, a core at 100%.
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useEffect } from "react";
import { View } from "react-native";
import { afterEach, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
const file = (id: string) => parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
const IDS = ["notes", "habits"];
const SHIPPED = IDS.map(file);
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: (f: () => void) => useEffect(f, [f]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("@utopia/runtime/startersLoad", async (orig) => ({ ...(await orig<object>()), loadStarters: async () => SHIPPED, startersNow: () => SHIPPED }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => SHIPPED }));
const files = new Map<string, string>();
/** Runs at each step a round takes in the folder. */
let step: () => void = () => undefined; const at = <T,>(v: T) => (step(), v);
vi.doMock("@utopia/sync/store", async (orig) => ({ ...(await orig<object>()), openFolder: async () => ({ name: "mem", list: async () => at([...files.keys()]), read: async (n: string) => at(files.get(n) ?? null), write: async (n: string, t: string) => at(void files.set(n, t)), readBytes: async () => null, writeBytes: async () => undefined, remove: async (n: string) => void files.delete(n), url: async () => "" }) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { useApp } = await import("../src/shell/useApp");
const settle = (ms = 200) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
afterEach(cleanup);
it.each(IDS)("%s: after a change is synced, rounds end without another one, a save or a kept version", async (id) => {
  disk.clear(); files.clear(); SHIPPED.forEach((p) => library.install(p)); library.grant(id);
  library.setSync({ relay: "folder-only", code: `quiet ${id} river stone` } as never);
  let asked = 0, saves = 0; library.syncSoon = (() => void asked++) as never; const off = library.onSave((s) => void (s === id && saves++));
  const app = renderHook(() => useApp(id)); await settle(600);
  await act(async () => app.result.current.runtime!.write("/probe", "typed")); await settle();
  expect(asked).toBeGreaterThan(0); // a real change does ask
  const kept = library.history(id).length, round = async () => { asked = saves = 0; await act(async () => void (await library.sync())); await settle(); return { asked, saves, kept: library.history(id).length - kept }; };
  for (let i = 0; i < 3; i++) expect(await round(), `round ${i + 1}`).toEqual({ asked: 0, saves: 0, kept: 0 });
  await act(async () => app.result.current.runtime!.write("/probe", "again")); await settle();
  expect([asked > 0, library.data(id)!.probe]).toEqual([true, "again"]); off();
}, 60_000);
// An edit is never taken for "nothing changed": not at any moment of a round, nor where the text only gets another letter for one, so that both texts are of one length.
it("what is typed in the open app at any moment of a round is saved and sent, also with a text of the same length", async () => {
  const id = "notes", code = "quiet moment river stone", texts: string[] = [];
  disk.clear(); files.clear(); SHIPPED.forEach((p) => library.install(p)); library.grant(id); library.setSync({ relay: "folder-only", code } as never);
  let asked = 0, type: (() => void) | undefined; library.syncSoon = (() => void asked++) as never;
  const now = () => { const f = type; type = undefined; f?.(); }, landed = library.onSynced(() => when === "told" && now()); // before the app hears of it
  let when: string | number = "";
  const app = renderHook(() => useApp(id)); await settle(600);
  const after = library.onSynced(() => when === "heard" && now()); // and right after
  await act(async () => app.result.current.runtime!.write("/probe", "text 00")); await settle(); await act(async () => void (await library.sync())); await settle();
  let steps = 0; step = () => void steps++; await act(async () => void (await library.sync())); const all = steps; expect(all).toBeGreaterThan(1);
  for (const [i, m] of ["told", "heard", ...Array.from({ length: all }, (_, k) => k)].entries()) {
    const text = `text ${String(i + 1).padStart(2, "0")}`; let k = 0, done = false; when = m; asked = 0;
    type = () => { done = true; app.result.current.runtime!.write("/probe", text); }; step = () => void (k++ === m && now());
    await act(async () => app.result.current.runtime!.write("/other", i)); // something for the round to send
    asked = 0; await act(async () => void (await library.sync())); await settle(50);
    expect([m, done, library.data(id)!.probe, app.result.current.runtime!.data.probe, asked > 0]).toEqual([m, true, text, text, true]);
    step = () => undefined; await act(async () => void (await library.sync())); await settle(50); // the round it asked for
    expect(library.data(id)!.probe).toBe(text); texts.push(text);
    const mine = new Map(disk), shared = new Map(files); // a new device of the same person takes in what is in the folder
    disk.clear(); vi.resetModules(); const { library: other } = await import("@utopia/device/device"); other.syncSoon = (() => undefined) as never; other.setSync({ relay: "folder-only", code } as never);
    await other.sync(); expect([m, other.data(id)?.probe]).toEqual([m, text]);
    disk.clear(); mine.forEach((v, x) => disk.set(x, v)); files.clear(); shared.forEach((v, x) => files.set(x, v));
  }
  landed(); after(); expect(texts.length).toBe(all + 2);
}, 120_000);
