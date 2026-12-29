// @vitest-environment jsdom
// What a person sees after Delete: one note, in the app's words, with an Undo that puts back exactly what went. The screen's own bridge (useApp) and the note itself, no stand-ins.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const shut = { id: "" }; // the app a test locks
vi.doMock("@utopia/runtime/shut", async (orig) => { const m = await orig<typeof import("@utopia/runtime/shut")>(); return { ...m, isShut: (id: string) => id === shut.id || m.isShut(id) }; });
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const { tell } = await import("@utopia/util/changes");
const { useApp } = await import("../src/shell/useApp");
const { loadStarters } = await import("@utopia/runtime/startersLoad");
const { loadTypes } = await import("@utopia/runtime/typefns");
const { toast } = await import("@utopia/util/toast");
const { Toasts } = await import("@utopia/core/ui");

type Row = Record<string, unknown> & { id: string };
const HL = "readlater-highlight-notes", NUTRI = "nutri-meal-plan-week";
const three = [{ id: "a", quote: "One" }, { id: "b", quote: "Two" }, { id: "c", quote: "Three" }];
/** The app on the screen with `data`, and the notes over it. */
async function open(id: string, data: Record<string, unknown>) {
  const pkg = parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  library.install(pkg); library.grant(id); library.save(id, data as never);
  const { result } = renderHook(() => useApp(id));
  await act(async () => void (await Promise.all([loadStarters().catch(() => undefined), loadTypes(library.get(id)!)])));
  render(<Toasts />);
  const rt = () => result.current.runtime!;
  return {
    rt, rows: (list: string) => (library.data(id)?.[list] ?? []) as Row[],
    tap: (name: string, context: object = {}) => act(async () => void (await rt().onAction({ action: { name, context } } as never))),
  };
}
const note = () => screen.queryByRole("alert")?.textContent ?? "";
const undo = () => screen.queryByRole("button", { name: "Undo" });
const press = () => act(async () => void fireEvent.click(undo()!));

beforeEach(() => { toast(""); vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline")); }); // the catalog is not asked for here
afterEach(() => { cleanup(); vi.restoreAllMocks(); disk.clear(); });

describe("the note after Delete", () => {
  it("is the app's own, with Undo; Undo puts the entry back in its place and the note goes", async () => {
    const a = await open(HL, { highlights: three });
    await a.tap("delete_row", { id: "b" });
    expect(a.rows("highlights").map((r) => r.id)).toEqual(["a", "c"]);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(note()).toBe("Highlight deletedUndo");
    await press();
    expect(a.rows("highlights").map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect([note(), undo()]).toEqual(["", null]);
  });
  it("a recipe comes back with exactly its ingredients", async () => {
    const recipes = [{ id: "r1", name: "Soup" }, { id: "r2", name: "Stew" }], ingredients = [{ id: "i1", item: "Salt", recipe: "Soup", recipeId: "r1" }, { id: "i2", item: "Leek", recipe: "Soup", recipeId: "r1" }, { id: "i3", item: "Beef", recipe: "Stew", recipeId: "r2" }];
    const a = await open(NUTRI, { recipes, ingredients }), ids = (l: string) => a.rows(l).map((r) => r.id);
    await a.tap("rcp_edit", { id: "r1", slot: "Dinner" });
    const before = [ids("recipes"), ids("ingredients")];
    await a.tap("rcp_rm");
    expect([ids("recipes").includes("r1"), ids("ingredients").filter((x) => x.startsWith("i"))]).toEqual([false, ["i3"]]);
    expect(note()).toBe("Recipe deletedUndo");
    await press();
    expect([ids("recipes"), ids("ingredients")]).toEqual(before);
  });
  it("after two deletes Undo belongs to the last one", async () => {
    const a = await open(HL, { highlights: three });
    await a.tap("delete_row", { id: "a" });
    await a.tap("delete_row", { id: "c" });
    await press();
    expect(a.rows("highlights").map((r) => r.id)).toEqual(["b", "c"]);
    expect(undo()).toBeNull();
  });
  it("a save the device refuses: the entry stays, no Undo, and nobody says deleted", async () => {
    const a = await open(HL, { highlights: three }), set = localStorage.setItem.bind(localStorage);
    vi.spyOn(localStorage, "setItem").mockImplementation((k: string, v: string) => { if (k.startsWith("utopia:data:")) throw new DOMException("full", "QuotaExceededError"); set(k, v); });
    await a.tap("delete_row", { id: "b" });
    expect(a.rows("highlights").map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect([note().includes("deleted"), undo()]).toEqual([false, null]);
  });
  it.each([["may only be read by now", "shareOf", "You can read"], ["was locked meanwhile", "lock", "is locked: unlock it first"]])("Undo in an app that %s says why, instead of nothing", async (_, how, why) => {
    const a = await open(HL, { highlights: three });
    await a.tap("delete_row", { id: "b" });
    if (how === "lock") shut.id = HL;
    else {
      vi.spyOn(library, "shareOf").mockImplementation((id) => (id === HL ? { relay: "https://r.example", code: "c", app: HL, owner: "ann", role: "viewer", me: "ben", key: "01".repeat(32) } : null) as never);
      vi.spyOn(library, "sharedBase").mockReturnValue({ members: { ben: { role: "viewer", key: "k" } } } as never);
    }
    try { await press(); } finally { shut.id = ""; }
    expect(note()).toContain(why);
    expect(a.rows("highlights").map((r) => r.id)).toEqual(["a", "c"]);
  });
  it("an entry another device deleted raises no note and no Undo here", async () => {
    const a = await open(HL, { highlights: three });
    await act(async () => { library.save(HL, { ...library.data(HL), highlights: three.slice(1) } as never); changed.forEach((f) => f()); tell(); await new Promise((r) => setTimeout(r, 150)); });
    expect(a.rows("highlights")).toHaveLength(2);
    expect([note(), undo()]).toEqual(["", null]);
  });
  it("an action that deletes nothing has no Undo, also right after a delete", async () => {
    const a = await open(HL, { highlights: three });
    await a.tap("dup", { ...three[0] });
    expect([note(), undo()]).toEqual(["Highlight copied", null]);
    await a.tap("delete_row", { id: "b" });
    await a.tap("dup", { ...three[0] });
    expect([note(), undo()]).toEqual(["Highlight copied", null]);
  });
});
