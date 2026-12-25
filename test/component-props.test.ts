import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { utopiaCatalogSpec } from "@utopia/runtime/package";
import props from "@utopia/spec/component-props.json";
import { generate } from "../scripts/component-props.mjs";

describe("the typo check knows every component (UI-N6)", () => {
  it("has a key list for each one", () => {
    expect([...utopiaCatalogSpec.components].filter((n) => !(n in props))).toEqual([]);
  });
  it("is what the renderers read now", () => {
    expect(generate()).toEqual(JSON.parse(readFileSync("packages/spec/component-props.json", "utf8")));
  }, 60_000);
});
