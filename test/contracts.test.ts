// @no-shell
import { describe, expect, it } from "vitest";
import { breaksFor, lint, readsOf, sharedChanges, type UtopiaPackage } from "@utopia/runtime/package";

const pkg = (id: string, meta: object, dataModel: object, components: object[] = [{ id: "root", component: "Text", text: "x" }], name = id): UtopiaPackage =>
  ({ name, description: "", utopia: { v: 1, id, ...meta }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel, components } }] }) as unknown as UtopiaPackage;
const meals = (fields: object) => pkg("food", { shares: ["meals"] }, { meals: [{ id: "m1", ...fields }] });
const list = { id: "root", component: "List", children: { componentId: "row", path: "/$apps/food/meals" } };
const reader = (extra: Record<string, unknown> = {}) => pkg("planner", { uses: ["food/meals"], computed: { "/view/hot": { "@call": "filter", args: { list: { "@path": "/$apps/food/meals" }, below: { calories: 300 } } }, ...extra } }, {},
  [list, { id: "row", component: "Text", text: { "@call": "formatString", args: { value: "${day}: ${dish}" } } }], "Planner");
const v1 = meals({ day: "Mon", dish: "Soup", calories: 200 }), lookup = (a: UtopiaPackage[]) => (id: string) => a.find((p) => p.utopia.id === id);

describe("shared-data contracts", () => {
  it("reads the fields a consumer names: row template, calls, computed chains, row paths", () => {
    expect([...readsOf(reader(), "food", "meals")].sort()).toEqual(["calories", "day", "dish"]);
    const chain = reader({ "/view/names": { "@call": "pluck", args: { list: { "@call": "sort", args: { list: { "@path": "/view/hot" }, by: "dish" } }, field: "note" } } });
    expect([...readsOf(chain, "food", "meals")].sort()).toEqual(["calories", "day", "dish", "note"]); // pluck of a sort of a filter still reads rows
    expect([...readsOf(pkg("x", {}, {}, [{ id: "root", component: "Text", text: { "@path": "/$apps/food/meals/0/fat" } }]), "food", "meals")]).toEqual(["fat"]);
  });

  it("warns on a field the provider's list doesn't have, and stays quiet when it does or the provider is unknown", () => {
    expect(lint(reader(), lookup([v1]))).toEqual([]);
    const renamed = meals({ day: "Mon", name: "Soup", calories: 200 });
    expect(lint(reader(), lookup([renamed]))).toEqual(['uses food/meals: reads "dish", which food\'s meals doesn\'t have; use day, name, calories']);
    expect(lint(reader(), lookup([]))).toEqual([]);
    expect(lint(reader())).toEqual([]);
    expect(lint(reader(), lookup([pkg("food", {}, {})]))).toEqual(["uses food/meals: food doesn't share \"meals\""]);
  });

  it("an update that renames a shared field names the installed apps that read it", () => {
    const v2 = meals({ day: "Mon", name: "Soup", calories: 200 }), other = pkg("diary", { uses: ["food/meals"] }, {}, [list, { id: "row", component: "Text", text: { "@path": "day" } }], "Diary");
    expect(sharedChanges(v1, v2)).toEqual([{ key: "meals", fields: ["dish"], gone: false }]);
    expect(breaksFor(v1, v2, [v1, reader(), other])).toEqual([{ key: "meals", fields: ["dish"], gone: false, apps: ["Planner"] }]); // Diary reads only day
    expect(breaksFor(v1, meals({ day: "Mon", dish: 5, calories: 200 }), [reader()])).toMatchObject([{ fields: ["dish"] }]); // a type change counts
    expect(breaksFor(v1, pkg("food", {}, { meals: [] }), [reader(), other]).map((b) => [b.gone, b.apps])).toEqual([[true, ["Planner", "Diary"]]]);
  });

  it("a clean update says nothing", () => {
    const v2 = meals({ day: "Mon", dish: "Soup", calories: 210, fat: 3 }); // a changed value and a new field
    expect([sharedChanges(v1, v2), breaksFor(v1, v2, [reader()]), breaksFor(v1, v1, [reader()])]).toEqual([[], [], []]);
  });
});
