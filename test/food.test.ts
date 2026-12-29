// Food, the flagship (ADR 0027 row 8): the old Food's data opens in it, and the key flows (scale, convert, plan, shop, cook, log) work on the real file.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { initialData, parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");

const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const food = (): UtopiaPackage => parsePackage(read("apps/food.utopia.json"));
const oldFood = (): UtopiaPackage => parsePackage(read("test/fixtures/food-v1.utopia.json")); // Food as it shipped before the flagship
type Row = Record<string, unknown>;
let failed: string[], toasts: string[], natives: [string, unknown][];
const open = (pkg = food(), linked?: () => Record<string, unknown>) => new AppRuntime(library.get("food") ?? pkg, library.data("food"), {
  save: (d) => library.save("food", d), failed: (_, m) => void failed.push(m), toast: (m) => void toasts.push(m), linked: linked as never,
  native: async (kind, args) => (natives.push([kind, args]), kind === "scan" ? "5000000000000" : undefined),
});
const rows = (rt: AppRuntime, path: string) => (rt.read(path) ?? []) as Row[];

beforeEach(() => {
  store.clear();
  failed = [];
  toasts = [];
  natives = [];
});

describe("Food: older data opens", () => {
  it("the old Food's recipes, week of meals, shopping and pantry carry over, in the new shapes", async () => {
    const before = oldFood();
    library.install(before);
    const old = initialData(before) as Record<string, unknown>;
    library.save("food", { ...old, meals: [{ id: "m1", day: "Mon", meal: "Chickpea curry" }, { id: "m2", day: "Tonight", meal: "Leftovers" }] });
    library.install(food());
    const rt = open();
    expect(failed).toEqual([]);
    expect(rt.failures).toEqual([]);
    expect(rt.data.$version).toBe(2);
    const was = old.recipes as Row[], now = rows(rt, "/recipes");
    expect(now.map((r) => r.name)).toEqual(was.map((r) => r.name)); // every recipe is still there
    expect(now[0]).toMatchObject({ name: was[0].name, minutes: was[0].minutes, servings: was[0].servings, kcal: was[0].kcal, ingredients: was[0].ingredients, fav: false, tags: [], hasPhoto: false });
    expect(now[0].steps).toEqual([{ n: 1, text: was[0].steps, mins: 0 }]); // the old text method is one step you can split in the editor
    const meals = rows(rt, "/meals");
    expect(meals.map((m) => m.name)).toEqual(["Chickpea curry", "Leftovers"]);
    expect(meals[0]).toMatchObject({ slot: "Dinner", recipe: was.find((r) => r.name === "Chickpea curry")?.id, servings: 1 }); // linked to its recipe
    expect(String(meals[0].date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(meals[1].date).toBe(rt.read("/view/ld")); // "Tonight" is today
    expect(rows(rt, "/shopping")).toHaveLength((old.shopping as Row[]).length);
    expect(rows(rt, "/shopping")[0]).toMatchObject({ name: (old.shopping as Row[])[0].name, done: false, qty: 0 });
    expect(rows(rt, "/pantry")).toEqual(old.pantry); // untouched
    expect(rows(rt, "/log")).toEqual([]); // upgrading never adds sample diary rows
    expect(library.history("food").length).toBeGreaterThan(0); // History keeps the data as it was
  });

  it("recipes, plans and diary from the older apps it replaces are brought in through the cross-app read, once", async () => {
    library.install(food());
    const apps = {
      "nutri-recipe-box": { recipes: [{ id: "a", name: "Quinoa bowl", kcal: 480, mins: 25, type: "Lunch" }] },
      "healthy-recipes": { recipes: [{ id: "b", name: "Lentil soup", type: "Dinner", minutes: 40, servings: 4, kcal: 310, protein: 18, photo: "", steps: "Simmer." }],
        ingredients: [{ id: "i1", recipe: "b", qty: 250, unit: "g", name: "Red lentils" }, { id: "i2", recipe: "z", qty: 1, unit: "", name: "Nope" }] },
      "nutri-meal-plan-week": { meals: [{ id: "c", name: "Oats", date: "2026-12-14", slot: "Breakfast", kcal: 340, protein: 14, carbs: 52, fat: 9 }] },
      "planner-week-meals": { meals: [{ id: "d", title: "Pasta night", day: "Fri", type: "Dinner" }] },
      "calorie-log": { foods: [{ id: "e", food: "Toast", date: "2026-12-12", kcal: 120, meal: "Breakfast", protein: 3, carbs: 14, fat: 6 }] },
    };
    const rt = open(undefined, () => apps);
    const had = rows(rt, "/recipes").length;
    expect(rt.read("/view/oldOffer")).toBe(true);
    await rt.call("bring_old");
    expect(rt.failures).toEqual([]);
    expect(rows(rt, "/recipes").length).toBe(had + 2);
    const soup = rows(rt, "/recipes").find((r) => r.name === "Lentil soup")!;
    expect(soup).toMatchObject({ minutes: 40, servings: 4, kcal: 310, protein: 18 });
    expect((soup.ingredients as Row[]).map((i) => i.name)).toEqual(["Red lentils"]); // only its own ingredients
    expect(rows(rt, "/meals").some((m) => m.name === "Pasta night" && m.slot === "Dinner" && /^\d{4}-\d{2}-\d{2}$/.test(String(m.date)))).toBe(true);
    expect(rows(rt, "/log").some((l) => l.name === "Toast" && l.kcal === 120)).toBe(true);
    expect(rt.read("/imported")).toBe(true);
    expect(rt.read("/view/oldOffer")).toBe(false); // the offer goes away: nothing is brought in twice
  });
});

it("Recipe Box's own recipes come in with their ingredients, two of one name each with its own", async () => {
  library.install(food());
  const box = structuredClone(initialData(parsePackage(JSON.parse(readFileSync("apps/healthy-recipes.utopia.json", "utf8"))))) as Record<string, Row[]>, first = box.recipes[0];
  box.recipes.push({ ...first, id: "twin" });
  box.ingredients.push({ id: "t1", recipe: "twin", qty: 1, unit: "", name: "Only in the twin" });
  const rt = open(undefined, () => ({ "healthy-recipes": box }));
  await rt.call("bring_old");
  const came = rows(rt, "/recipes").filter((r) => r.name === first.name).map((r) => (r.ingredients as Row[]).map((i) => i.name));
  expect(came).toContainEqual(["Only in the twin"]);
  expect(came).toContainEqual(box.ingredients.filter((i) => i.recipe === first.id).map((i) => i.name));
});

describe("Food: key flows", () => {
  const start = () => (library.install(food()), open());
  const names = (rt: AppRuntime, p: string) => rows(rt, p).map((r) => r.name);

  it("scales servings and converts units for the ingredients", async () => {
    const rt = start();
    await rt.call("open_recipe", { id: "r3" }); // chickpea curry, serves 4
    expect(rt.read("/ui/serves")).toBe(4);
    await rt.call("serves_more");
    await rt.call("serves_more");
    await rt.call("serves_more");
    await rt.call("serves_more"); // 8 servings
    expect(rt.read("/view/scale")).toBe(2);
    // amt(), the app's own function, through a computed made for the test
    const pkg = food();
    pkg.utopia.computed = { ...pkg.utopia.computed, "/view/t1": { "@call": "amt", args: { qty: 300, unit: "g", f: 2, sys: "us" } }, "/view/t2": { "@call": "amt", args: { qty: 300, unit: "g", f: 2, sys: "metric" } },
      "/view/t3": { "@call": "amt", args: { qty: 1, unit: "cup", f: 1, sys: "metric" } }, "/view/t4": { "@call": "amt", args: { qty: 0, unit: "", f: 1, sys: "us" } }, "/view/t5": { "@call": "amt", args: { qty: 2, unit: "", f: 1.5, sys: "us" } },
      "/view/t6": { "@call": "amt", args: { qty: 500, unit: "ml", f: 1, sys: "us" } } };
    library.install(pkg);
    await loadTypes(pkg); // the app page does this when it opens
    const rt2 = open(pkg);
    expect(rt2.read("/view/t1")).toBe("21.2 oz"); // 600 g
    expect(rt2.read("/view/t2")).toBe("600 g");
    expect(rt2.read("/view/t3")).toBe("237 ml");
    expect(String(rt2.read("/view/t4")).trim()).toBe("");
    expect(String(rt2.read("/view/t5")).trim()).toBe("3");
    expect(rt2.read("/view/t6")).toBe("2.11 cup");
  });

  it("adds a recipe's ingredients to the shopping list, scaled, and adds up the repeats", async () => {
    const rt = start();
    const before = rows(rt, "/shopping").length;
    await rt.call("open_recipe", { id: "r3" });
    await rt.call("serves_more"); // 5 servings of a 4-serving recipe: x1.25
    await rt.call("recipe_to_shop");
    const rice = () => rows(rt, "/view/moved_shopping").find((r) => r.name === "Basmati rice")!;
    expect(rice().qty).toBe(375);
    expect(rows(rt, "/shopping").length).toBe(before + 9); // nine ingredients, none there yet
    await rt.call("recipe_to_shop");
    expect(rice().qty).toBe(750); // the same row, not a second one
    expect(rows(rt, "/shopping").length).toBe(before + 9);
    expect(rt.failures).toEqual([]);
  });

  it("plans a week, fills empty dinners, builds the shopping list from it and copies the week", async () => {
    const rt = start();
    for (let i = 0; i < 3; i++) await rt.call("wk_next"); // a week with nothing in it, whatever today is
    expect(rt.read("/view/nWeek")).toBe(0);
    await rt.call("plan_fill");
    expect(rt.read("/view/nWeek")).toBe(7); // one dinner a day
    expect(rows(rt, "/view/weekMeals").every((m) => m.slot === "Dinner" && m.recipe)).toBe(true);
    await rt.call("plan_fill");
    expect(rt.read("/view/nWeek")).toBe(7); // only the empty ones are filled
    await rt.call("plan_open", { date: rt.read("/view/d2") });
    await rt.call("plan_pick", { id: "r6" });
    await rt.call("plan_save");
    expect(rt.read("/view/nWeek")).toBe(8);
    expect(rows(rt, "/view/day2").map((m) => m.slot)).toContain("Dinner"); // the new meal sits on that day
    expect(rows(rt, "/meals").at(-1)).toMatchObject({ name: "Greek yogurt bowl", recipe: "r6", slot: "Dinner", kcal: 280 * 2 }); // 2 servings by default (settings.servings)
    const shop = rows(rt, "/shopping").length;
    await rt.call("plan_to_shop");
    expect(rows(rt, "/shopping").length).toBeGreaterThan(shop);
    await rt.call("wk_next"); // the next week is empty: copy this one into it
    expect(rt.read("/view/nWeek")).toBe(0);
    await rt.call("plan_copy");
    expect(rt.read("/view/nWeek")).toBe(8);
    expect(rows(rt, "/view/weekMeals").map((m) => m.date).every((d) => String(d) >= String(rt.read("/view/d0")))).toBe(true);
    await rt.call("plan_clear");
    expect(rt.read("/view/nWeek")).toBe(0);
    await rt.call("wk_prev");
    expect(rt.read("/view/nWeek")).toBe(8); // clearing a week leaves the others
    expect(rt.failures).toEqual([]);
  });

  it("cook mode steps through the method and starts timers", async () => {
    const rt = start();
    await rt.call("open_recipe", { id: "r1" }); // spinach omelette: 4 steps
    await rt.call("cook_start");
    expect(natives.some(([k]) => k === "awake")).toBe(true);
    expect(rt.read("/view/nSteps")).toBe(4);
    expect((rt.read("/view/cur") as Row).n).toBe(1);
    await rt.call("cook_next");
    expect((rt.read("/view/cur") as Row).n).toBe(2);
    expect(rows(rt, "/view/curTimer")).toHaveLength(1); // step 2 has a 1 minute timer
    await rt.call("timer_start", { mins: 1, label: "Step 2" });
    expect(rows(rt, "/ui/timers")).toHaveLength(1);
    expect(natives.some(([k]) => k === "notify")).toBe(true);
    await rt.call("timer_stop", { id: rows(rt, "/ui/timers")[0].id });
    expect(rows(rt, "/ui/timers")).toHaveLength(0);
    await rt.call("cook_next");
    await rt.call("cook_next");
    expect(rt.read("/view/lastStep")).toBe(true);
    const cooked = (rows(rt, "/recipes").find((r) => r.id === "r1") as Row).cooked as number;
    await rt.call("cook_finish");
    expect((rows(rt, "/recipes").find((r) => r.id === "r1") as Row).cooked).toBe(cooked + 1);
    expect(natives.filter(([k, a]) => k === "awake" && a === false)).toHaveLength(1);
    expect(rt.failures).toEqual([]);
  });

  it("logs food and totals the day against the goals in settings", async () => {
    const rt = start();
    const today = String(rt.read("/view/ld")), had = rt.read("/view/eatenToday") as number;
    await rt.call("log_food", { name: "Banana", kcal: 105, protein: 1, carbs: 27, fat: 0 });
    await rt.call("open_recipe", { id: "r5" }); // lemon herb salmon: 560 kcal a serving, serves 2
    await rt.call("recipe_log");
    expect(rows(rt, "/log").filter((l) => l.date === today).map((l) => l.name).slice(-2)).toEqual(["Banana", "Lemon herb salmon"]);
    expect(rt.read("/view/eatenToday")).toBe(had + 105 + 560); // the button says "Log a serving": one, not the whole pot
    expect(rt.read("/view/leftToday")).toBe(2000 - had - 105 - 560); // settings.kcal
    expect(rt.read("/view/eaten")).toBe(rt.read("/view/eatenToday")); // the diary shows today
    await rt.call("lo_prev");
    expect(rt.read("/view/ldLabel")).toBe("Yesterday");
    await rt.call("lo_next");
    await rt.call("lo_next"); // never past today
    expect(rt.read("/ui/lo")).toBe(0);
    await rt.call("log_open");
    await rt.call("log_save");
    expect(toasts.at(-1)).toBe("What did you eat?");
    rt.write("/draft/log/name", "Soup");
    rt.write("/draft/log/kcal", 200);
    rt.write("/draft/log/save", true);
    await rt.call("log_save");
    expect(rows(rt, "/foods").at(-1)).toMatchObject({ name: "Soup", kcal: 200 }); // kept in My foods
    expect(rt.failures).toEqual([]);
  });

  it("edits a recipe: ingredients, numbered steps, save, and delete", async () => {
    const rt = start();
    await rt.call("new_recipe");
    await rt.call("save_recipe");
    expect(toasts.at(-1)).toBe("Name the recipe");
    rt.write("/draft/recipe/name", "Test soup");
    rt.write("/draft/ing/name", "Leeks");
    await rt.call("add_ing");
    rt.write("/draft/step/text", "Chop");
    await rt.call("add_step");
    rt.write("/draft/step/text", "Simmer");
    rt.write("/draft/step/mins", 20);
    await rt.call("add_step");
    rt.write("/draft/step/text", "Serve");
    await rt.call("add_step");
    const steps = () => rows(rt, "/draft/recipe/steps");
    expect(steps().map((s) => s.n)).toEqual([1, 2, 3]);
    await rt.call("drop_step", { id: steps()[0].id });
    expect(steps().map((s) => [s.n, s.text])).toEqual([[1, "Simmer"], [2, "Serve"]]); // renumbered
    await rt.call("save_recipe");
    const saved = rows(rt, "/recipes")[0];
    expect(saved).toMatchObject({ name: "Test soup", type: "Dinner", fav: false, hasPhoto: false });
    expect((saved.ingredients as Row[])[0]).toMatchObject({ name: "Leeks", qty: 1 });
    await rt.call("open_recipe", { id: saved.id });
    await rt.call("fav_sel");
    expect(rows(rt, "/recipes")[0].fav).toBe(true);
    await rt.call("rate", { n: 4 });
    expect(rows(rt, "/recipes")[0].rating).toBe(4);
    await rt.call("delete_recipe");
    expect(names(rt, "/recipes")).not.toContain("Test soup");
    await rt.call("undo_delete"); // delete is never final
    expect(names(rt, "/recipes")).toContain("Test soup");
    expect(rt.failures).toEqual([]);
  });

  it("filters the recipe box by meal, favourite, tag and search (ingredients too)", async () => {
    const rt = start();
    expect(names(rt, "/view/recipes")).toHaveLength(8);
    rt.write("/ui/rtype", ["Dinner"]);
    expect(names(rt, "/view/recipes")).toEqual(["Bean tacos", "Chickpea curry", "Lemon herb salmon"]);
    rt.write("/ui/rtype", ["fav"]);
    expect(names(rt, "/view/recipes")).toEqual(["Chickpea curry", "Lemon herb salmon", "Spinach omelette"]);
    rt.write("/ui/rtype", [""]);
    rt.write("/ui/rtag", ["Vegan"]);
    expect(names(rt, "/view/recipes")).toEqual(["Banana oat cookies", "Chickpea curry", "Veggie stir-fry"]);
    rt.write("/ui/rtag", [""]);
    rt.write("/ui/q", "feta");
    expect(names(rt, "/view/recipes")).toEqual(["Spinach omelette"]); // an ingredient
    expect(rt.failures).toEqual([]);
  });

  it("every setting has a default under settings.*", () => {
    const rt = start();
    expect(rt.read("/settings")).toEqual({ units: "metric", kcal: 2000, protein: 120, carbs: 230, fat: 65, servings: 2, screenOn: true, timerNotify: true, showNutrition: true, dinnerNudge: false });
  });
});
