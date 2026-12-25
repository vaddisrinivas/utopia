// An ingredient belongs to its recipe by id: renaming keeps it, and data saved by name is linked on open.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
// the shell's own toast: what offerUndo raises its Undo on
vi.mock("@utopia/util/toast", async (orig) => ({ ...(await orig<typeof import("@utopia/util/toast")>()), toast: (m: string, undo?: () => void) => void (toasts.push(m), (offered = undo)) }));
const { library } = await import("@utopia/device/device");
const { offerUndo } = await import("@utopia/device/rowUndo");

const ID = "nutri-meal-plan-week";
type Row = Record<string, unknown>;
let toasts: string[], offered: (() => void) | undefined;
const open = () => {
  const pkg = parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8")));
  library.install(pkg);
  return new AppRuntime(pkg, library.data(ID), { // as src/shell/useApp.ts's put does: save, then offer Undo for what the save took out
    save: (d) => { const was = library.data(ID); library.save(ID, d); offerUndo(ID, was, library.data(ID)); }, toast: (m) => void toasts.push(m), native: async () => undefined });
};
const rows = (rt: AppRuntime, path: string) => (rt.read(path) ?? []) as Row[];
const of = (rt: AppRuntime, name: unknown) => rows(rt, "/ingredients").filter((i) => i.recipe === name);
const add = async (rt: AppRuntime, name: string) => {
  await rt.call("rcp_new");
  rt.write("/rcp/name", name);
  rt.write("/ing/item", `${name} salt`);
  await rt.call("ing_add");
  await rt.call("rcp_save");
  return rows(rt, "/recipes").find((r) => r.name === name)!.id as string;
};
const mine = (rt: AppRuntime, id: string) => rows(rt, "/ingredients").filter((i) => i.recipeId === id);
const plan = (rt: AppRuntime, id: string, name: string) => rt.call("plan_recipe", { id, name, slot: "Dinner", prep: 1, kcal: 1, protein: 1, carbs: 1, fat: 1 });

beforeEach(() => {
  store.clear();
  toasts = [];
});

describe("ingredients and their recipe", () => {
  it("stay linked through a rename, under the new name too", async () => {
    const rt = open(), soup = await add(rt, "Test soup");
    expect(mine(rt, soup)).toHaveLength(1);
    await rt.call("rcp_edit", { id: soup, slot: "Dinner" });
    rt.write("/rcp/name", "Test broth");
    expect(rows(rt, "/view/ings")).toHaveLength(1);
    await rt.call("rcp_save");
    expect(mine(rt, soup).map((i) => i.recipe)).toEqual(["Test broth"]); // what an older build matches by
    await plan(rt, soup, "Test broth");
    expect(rows(rt, "/shop").filter((s) => s.recipe === "Test broth").map((s) => s.item)).toEqual(["Test soup salt"]);
  });

  it("are linked from data saved by name, and an unmatched one stays as it was", () => {
    const rt = open(), pkg = rt.pkg;
    const saved = { $version: 1, recipes: [{ id: "r1", name: "Soup" }], ingredients: [{ id: "i1", recipe: "Soup", item: "salt", qty: "" }, { id: "i2", recipe: "Gone dish", item: "leek", qty: "1" }, { id: "i3", recipe: "", item: "oil", qty: "" }], meals: [], shop: [] };
    library.save(ID, saved);
    const after = new AppRuntime(pkg, library.data(ID), { save: () => {}, toast: () => {}, native: async () => undefined });
    expect(rows(after, "/ingredients").map((i) => [i.id, i.recipe, i.recipeId ?? ""])).toEqual([["i1", "Soup", "r1"], ["i2", "Gone dish", ""], ["i3", "", ""]]);
  });

  it("added by an older build after the upgrade are picked up when the recipe is used", async () => {
    const rt = open(), soup = await add(rt, "Test soup");
    rt.write("/ingredients", [...rows(rt, "/ingredients"), { id: "old", recipe: "Test soup", item: "leek", qty: "1" }]);
    await plan(rt, soup, "Test soup");
    expect(rows(rt, "/shop").filter((s) => s.recipe === "Test soup").map((s) => s.item).sort()).toEqual(["Test soup salt", "leek"]);
    await rt.call("rcp_edit", { id: soup, slot: "Dinner" });
    await rt.call("rcp_rm");
    expect(rows(rt, "/ingredients").filter((i) => i.recipe === "Test soup")).toEqual([]);
  });

  it("stay with both of two recipes saved under one name", async () => {
    const rt = open(), pkg = rt.pkg;
    library.save(ID, { $version: 1, recipes: [{ id: "r1", name: "Soup" }, { id: "r2", name: "Soup" }], ingredients: [{ id: "i1", recipe: "Soup", item: "salt", qty: "" }, { id: "i2", recipe: "Soup", item: "leek", qty: "1" }], meals: [], shop: [] });
    const two = new AppRuntime(pkg, library.data(ID), { save: () => {}, toast: () => {}, native: async () => undefined });
    for (const id of ["r1", "r2"]) {
      await plan(two, id, "Soup");
      await two.call("rcp_edit", { id, slot: "Dinner" });
      expect(rows(two, "/view/ings").map((i) => i.item).sort()).toEqual(["leek", "salt"]);
    }
    expect(rows(two, "/shop")).toHaveLength(4);
    await two.call("rcp_rm"); // the second one: the first keeps its own
    await two.call("rcp_edit", { id: "r1", slot: "Dinner" });
    expect(rows(two, "/view/ings").map((i) => i.item).sort()).toEqual(["leek", "salt"]);
  });
});
