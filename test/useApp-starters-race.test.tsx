// @vitest-environment jsdom
// BUG288: first visit straight to a starter's page. The layout installs the bundled (unsigned) starters when their chunk lands; the
// app route installs the signed catalog copy. Signed first, then unsigned, threw "isn't from the publisher you installed it from".
import { act, cleanup, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { keygen, sign } from "@utopia/spec/sign";

const copy = () => parsePackage(JSON.parse(readFileSync("apps/business-card.utopia.json", "utf8")));
const key = keygen().secret, signed = sign(copy(), key);

let late = 0; // ms the catalog takes; twice as long each time
let land!: () => void; // the starters chunk arrives when the test says so
const chunk = new Promise<ReturnType<typeof copy>[]>((done) => (land = () => done([copy()])));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.doMock("@utopia/runtime/startersLoad", async (orig) => ({ ...(await orig<object>()), loadStarters: () => chunk }));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => { const ms = late; late *= 2; await new Promise((r) => setTimeout(r, ms)); return [structuredClone(signed)]; } }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { loadStarters } = await import("@utopia/runtime/startersLoad");
const { tell } = await import("@utopia/util/changes");
const { useApp } = await import("../src/shell/useApp");
afterEach(cleanup);
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 200))));

describe("first visit straight to a starter's page", () => {
  it("the bundled starter goes in first, then the signed catalog copy over it, even when the catalog answers before the starters", async () => {
    let failed: unknown;
    // what the layout's start() does, registered before any screen renders
    const first = loadStarters().then((all) => all.forEach((p) => library.install(p))).catch((e) => (failed = e));
    renderHook(() => useApp("business-card"));
    await settle(); // the catalog has answered; the starters have not
    await act(async () => { land(); await first; });
    await settle();
    expect(failed).toBeUndefined();
    expect(library.signer("business-card")).toBeTruthy();
  });
  // A change told while the app was still on its way asked for it twice: the second copy made a second runtime under the view of the first,
  // so a database page kept writing to the first and the next sync redrew it from the start, dropping the field that was being typed in.
  it("asked for twice while it loads, it still opens once; a new runtime always comes with a new view", async () => {
    const seen: { gen: number; runtime: unknown }[] = [];
    disk.clear();
    late = 120;
    library.grant("business-card");
    const { result, rerender } = renderHook(({ screen }: { screen?: string }) => { const a = useApp("business-card", undefined, screen); seen.push({ gen: a.gen, runtime: a.runtime }); return a; }, { initialProps: {} });
    act(() => tell());
    await act(async () => { land(); await chunk; });
    await settle(); // the first copy
    await settle(); // the second
    expect(new Set(seen.map((s) => s.runtime).filter(Boolean)).size).toBe(1);
    const first = result.current.runtime!;
    act(() => { library.install(sign({ ...copy(), description: "newer" }, key)); tell(); });
    expect(result.current.runtime).not.toBe(first); // another version: it does start over
    const again = result.current.runtime;
    await act(async () => rerender({ screen: "home" }));
    expect(result.current.runtime).not.toBe(again); // another address: starts over too
    // A sync stores the same data with its keys in another order. Taken again it was saved again, which asked for the next sync: a round every 3 s.
    const rt = result.current.runtime!, take = vi.spyOn(rt, "take"), stored = "utopia:data:business-card";
    library.save("business-card", { ...library.data("business-card"), me: { name: "Ana", title: "Vet" }, cards: [] } as never);
    await settle(); take.mockClear();
    const turned = (v: unknown): unknown => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v), before = disk.get(stored)!;
    disk.set(stored, JSON.stringify(turned(JSON.parse(before)))); expect(disk.get(stored)).not.toBe(before);
    await act(async () => tell()); await settle();
    expect(take).not.toHaveBeenCalled();
    const views = new Map<number, unknown>();
    for (const { gen, runtime } of seen) if (runtime) expect(views.get(gen) ?? runtime).toBe((views.set(gen, runtime), runtime));
  });
});
