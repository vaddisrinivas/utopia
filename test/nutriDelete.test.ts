// Delete in the meal planner takes its rows from the saved entry being edited, never from what is typed in the form.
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
/** The app with two recipes that each have an ingredient of their own. */
const two = async () => {
  const rt = open();
  for (const name of ["Test soup", "Test stew"]) {
    await rt.call("rcp_new");
    rt.write("/rcp/name", name);
    rt.write("/ing/item", `${name} salt`);
    await rt.call("ing_add");
    await rt.call("rcp_save");
  }
  const id = (name: string) => rows(rt, "/recipes").find((r) => r.name === name)!.id;
  return { rt, soup: id("Test soup"), all: rows(rt, "/ingredients").length };
};

beforeEach(() => {
  store.clear();
  toasts = [];
});

describe("deleting a recipe", () => {
  it("does nothing on a new, unsaved recipe", async () => {
    const { rt, all } = await two(), recipes = rows(rt, "/recipes").length;
    await rt.call("rcp_new");
    toasts = [];
    await rt.call("rcp_rm");
    expect(rows(rt, "/ingredients")).toHaveLength(all);
    expect(rows(rt, "/recipes")).toHaveLength(recipes);
    expect(toasts).toEqual([]);
  });
  it.each([["cleared", ""], ["changed to another recipe's", "Test stew"]])("takes only its own ingredients when the typed name is %s", async (_, typed) => {
    const { rt, soup, all } = await two();
    await rt.call("rcp_edit", { id: soup, slot: "Dinner" });
    rt.write("/rcp/name", typed);
    await rt.call("rcp_rm");
    expect(of(rt, "Test soup")).toEqual([]);
    expect(of(rt, "Test stew")).toHaveLength(1);
    expect(rows(rt, "/ingredients")).toHaveLength(all - 1);
  });
  it("takes the recipe and its own ingredients", async () => {
    const { rt, soup, all } = await two();
    await rt.call("rcp_edit", { id: soup, slot: "Dinner" });
    await rt.call("rcp_rm");
    expect(rows(rt, "/recipes").some((r) => r.id === soup)).toBe(false);
    expect(rows(rt, "/ingredients")).toHaveLength(all - 1);
    expect(rt.failures).toEqual([]);
  });
});

describe("removing a planned meal", () => {
  /** Both recipes planned on the same day, so each has a shopping row. */
  const planned = async () => {
    const { rt, soup } = await two();
    for (const name of ["Test soup", "Test stew"]) await rt.call("plan_recipe", { id: rows(rt, "/recipes").find((r) => r.name === name)!.id, name, slot: "Dinner", prep: 1, kcal: 1, protein: 1, carbs: 1, fat: 1 });
    const meal = rows(rt, "/meals").find((m) => m.name === "Test soup")!;
    const shop = (n: string) => rows(rt, "/shop").filter((s) => s.recipe === n);
    expect([shop("Test soup").length, shop("Test stew").length]).toEqual([1, 1]);
    return { rt, soup, meal, shop };
  };
  it("does nothing on a new meal", async () => {
    const { rt } = await planned(), shop = rows(rt, "/shop").length, meals = rows(rt, "/meals").length;
    await rt.call("plan_new", { slot: "Lunch" });
    await rt.call("plan_rm");
    expect([rows(rt, "/shop").length, rows(rt, "/meals").length]).toEqual([shop, meals]);
  });
  it.each([["as saved", undefined], ["cleared", ""], ["another meal's", "Test stew"]])("takes only its own shopping rows with the typed name %s", async (_, typed) => {
    const { rt, meal, shop } = await planned();
    await rt.call("plan_edit", { id: meal.id, slot: "Dinner" });
    if (typed !== undefined) { rt.write("/draft/name", typed); rt.write("/draft/date", ""); }
    await rt.call("plan_rm");
    expect(rows(rt, "/meals").some((m) => m.id === meal.id)).toBe(false);
    expect(shop("Test soup")).toEqual([]);
    expect(shop("Test stew")).toHaveLength(1);
  });
});

/** The person's own rows and values as stored: everything but what is on the screen. */
const stored = () => Object.fromEntries(Object.entries(library.data(ID)!).filter(([k]) => !["view", "ui", "draft", "rcp", "ing"].includes(k)));

describe("Undo in the shell", () => {
  it("puts back a deleted recipe and exactly its ingredients", async () => {
    const { rt, soup } = await two();
    await rt.call("rcp_edit", { id: soup, slot: "Dinner" });
    const before = stored();
    toasts = [];
    await rt.call("rcp_rm");
    expect(toasts).toEqual(["Removed", "Recipe deleted"]); // the app's note is the one that stays; it keeps the Undo (test/undo-note.test.tsx)
    expect(stored()).not.toEqual(before);
    offered!();
    expect(stored()).toEqual(before);
  });
  it("puts back a removed meal and its shopping rows", async () => {
    const { rt } = await two();
    for (const name of ["Test soup", "Test stew"]) await rt.call("plan_recipe", { id: rows(rt, "/recipes").find((r) => r.name === name)!.id, name, slot: "Dinner", prep: 1, kcal: 1, protein: 1, carbs: 1, fat: 1 });
    await rt.call("plan_edit", { id: rows(rt, "/meals").find((m) => m.name === "Test soup")!.id, slot: "Dinner" });
    const before = stored();
    toasts = [];
    await rt.call("plan_rm");
    expect(toasts).toEqual(["Removed", "Meal removed"]); // the app's note is the one that stays; it keeps the Undo (test/undo-note.test.tsx)
    expect((stored().shop as Row[]).length).toBe((before.shop as Row[]).length - 1);
    offered!();
    expect(stored()).toEqual(before);
  });
});
