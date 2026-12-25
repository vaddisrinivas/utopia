// @vitest-environment jsdom
// One change event (ADR 0162): a save announces itself, so an app that is open shows it, whoever saved.
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";


for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { useApp } = await import("../src/shell/useApp");


const ID = "group-expenses", row = (id: string, what: string) => ({ id, what, amount: 10, payer: "me" });
const wait = () => new Promise((r) => setTimeout(r, 100));
const shown = (h: Awaited<ReturnType<typeof opened>>) => (h.result.current.runtime!.data.expenses as { what: string }[]).map((e) => e.what);
async function opened() {
  disk.clear();
  library.install(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))));
  library.grant(ID);
  library.save(ID, { members: [{ label: "Me", value: "me" }], expenses: [row("x1", "Cabin")] } as never);
  const h = renderHook(() => useApp(ID));
  await act(async () => void (await wait()));
  expect(shown(h)).toEqual(["Cabin"]);
  return h;
}

describe("an open app", () => {
  it("shows what another part of Utopia saved (the watch, the assistant, a quick add)", async () => {
    const h = await opened();
    await act(async () => { library.save(ID, { ...library.data(ID)!, expenses: [row("x1", "Cabin"), row("x2", "Gas")] } as never); await wait(); });
    expect(shown(h)).toEqual(["Cabin", "Gas"]);
  });
  it("shows a version brought back from History", async () => {
    const h = await opened();
    library.keep(ID, "Before a change");
    await act(async () => { library.save(ID, { ...library.data(ID)!, expenses: [] } as never); await wait(); });
    expect(shown(h)).toEqual([]);
    await act(async () => { library.restore(ID, library.history(ID)[0].at); await wait(); });
    expect(shown(h)).toEqual(["Cabin"]);
  });
  it("doesn't start again from its own save, so what is typed stays", async () => {
    const h = await opened(), rt = h.result.current.runtime;
    await act(async () => { rt!.write("/draft/what", "Half a w"); await wait(); });
    expect(library.data(ID)!.draft).toMatchObject({ what: "Half a w" });
    expect(h.result.current.runtime).toBe(rt);
  });
});

it("each kind of change is told once, with what it was", () => {
  disk.clear();
  const seen: unknown[] = [], off = library.onChange((c) => seen.push(c.why === "sync" ? [c.why] : [c.why, c.id]));
  const pkg = parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8")));
  library.install(pkg);
  library.save(ID, { expenses: [] } as never);
  library.save(ID, { expenses: [] } as never); // nothing changed
  library.remove(ID);
  off();
  library.install(pkg);
  expect(seen).toEqual([["list", ID], ["save", ID], ["list", ID]]);
});
