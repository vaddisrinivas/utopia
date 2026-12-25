import { describe, expect, it } from "vitest";
import { FAMILIES, OTHER, byFamily, familyById, familyOf, waysOf } from "@utopia/device/families";
import { catalogApps, presetFiles } from "../scripts/lib/catalog";

const app = (id: string, name = id, category?: string) => ({ name, utopia: { id, category } });

describe("families", () => {
  it("finds a family from the words in an app's id and name, then its category", () => {
    expect(familyOf(app("todo-daily-focus", "Daily Three")).id).toBe("tasks");
    expect(familyOf(app("journal-one-line")).id).toBe("notes");
    expect(familyOf(app("budget-buckets")).id).toBe("money");
    expect(familyOf(app("crm-contact-book")).id).toBe("people");
    expect(familyOf(app("zzz", "Zzz", "Money")).id).toBe("money"); // nothing in the words: the category
    expect(familyOf(app("zzz", "Zzz")).id).toBe(OTHER.id);
    for (const id of ["shop-till", "shop-orders", "pre-orders"]) expect(familyOf(app(id)).id).toBe("shop"); // "work" had these words first, so Shop was empty
  });
  it("puts every catalog app in one of the families, and none is left in 'More apps'", () => {
    const groups = byFamily(catalogApps());
    expect(groups.reduce((n, g) => n + g.apps.length, 0)).toBe(catalogApps().length);
    expect(groups.find((g) => g.family === OTHER)?.apps.map((a) => a.utopia.id) ?? []).toEqual([]);
    expect(groups.map((g) => g.family.id)).toEqual(FAMILIES.map((f) => f.id).filter((id) => id !== "3d" || catalogApps().some((a) => a.utopia.category === "3D & AR"))); // 3D & AR shows once an app is filed there
    expect(familyOf({ name: "Cube", utopia: { id: "cube", category: "3D & AR" } }).id).toBe("3d");
    expect(familyById("money")?.icon).toBeTruthy();
  });
  it("lists the other ways to use an app: its base and its presets, the base first, never itself", () => {
    const ps = Object.fromEntries(presetFiles().map((p) => [p.id, p.preset.extends]));
    const all = catalogApps();
    const base = "hearth-birthday-party";
    const ways = (id: string) => waysOf(id, all, ps).map((a) => a.utopia.id);
    expect(ways(base).sort()).toEqual(Object.keys(ps).filter((k) => ps[k] === base).sort());
    expect(ways("year-end-tax")[0]).toBe(base);
    expect(ways("year-end-tax")).not.toContain("year-end-tax");
    expect(ways("habits")).toEqual([]); // an app with no presets has none
  });
});
