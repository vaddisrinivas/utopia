import { describe, expect, it } from "vitest";
import { forge, variantsOf, type Spec } from "../packages/forge/forge";
import { type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";
import { expand, type Preset } from "../packages/runtime/presets";

// A spec's `variants` compile to the one preset format (the patch files in apps/presets), never to a second copy of the app.
const spec: Spec = {
  id: "plant-water", name: "Plant Water", icon: "🪴", color: "#16a34a", category: "Home", desc: "When each plant was last watered.", item: "plant", items: "plants",
  fields: [{ key: "name", label: "Plant", type: "text" }, { key: "watered", label: "Watered", type: "date" }, { key: "indoor", label: "Indoor", type: "bool" }],
  seed: [{ name: "Fern", watered: "2026-12-01", indoor: true }],
  variants: [{ id: "herb-water", name: "Herb Water", icon: "🌿", color: "#15803d", desc: "Water the kitchen herbs." }],
};
const base = forge({ ...spec, variants: undefined }) as unknown as UtopiaPackage;

describe("forge variants", () => {
  it("compile to presets that expand to the app forged from the changed spec", () => {
    const made = variantsOf(spec);
    expect(Object.keys(made)).toEqual(["herb-water"]);
    const got = expand(base, made["herb-water"]);
    expect(got.utopia.id).toBe("herb-water");
    expect(check(got)).toEqual([]);
    expect(JSON.stringify(got)).toBe(JSON.stringify(forge({ ...spec, ...spec.variants![0], variants: undefined })));
    expect(made["herb-water"].extends).toBe("plant-water");
  });
  it("give the same result as a hand-written patch of the same change", () => {
    const hand: Preset = { extends: "plant-water", swap: [["plant-water", "herb-water"], ["Plant Water", "Herb Water"], ["When each plant was last watered.", "Water the kitchen herbs."], ["🪴", "🌿"]], patch: [{ op: "replace", path: "/utopia/color", value: "#15803d" }] };
    const forged = variantsOf(spec)["herb-water"];
    expect(JSON.stringify(expand(base, hand))).toBe(JSON.stringify(expand(base, forged)));
  });
  it("leave a spec without variants alone", () => {
    expect(variantsOf({ ...spec, variants: undefined })).toEqual({});
  });
});
