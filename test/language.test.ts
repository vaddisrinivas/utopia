// The language is defined once (packages/spec/language.yaml); what is generated from it is current, and the code and docs agree with it.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { LANGUAGE } from "../scripts/language.mjs";
import { DATA_OPS, KEYS, KIT_COMPONENTS, OPS, UTOPIA_COMPONENTS } from "../packages/spec/src/format";
import { utopiaCatalogSpec } from "../packages/runtime/package";

describe("language.yaml", () => {
  it.skipIf(!!process.env.LANE_CHECK)("the generated files are current (run npx tsx scripts/language.mts)", () => {
    expect(() => execFileSync("npx", ["tsx", "scripts/language.mjs", "--check"], { stdio: "pipe" })).not.toThrow();
  }, 60000);
  it("the code's ops, data ops, keys and components are the definition's", () => {
    expect([...OPS]).toEqual(Object.keys(LANGUAGE.ops));
    expect(DATA_OPS).toEqual(Object.entries(LANGUAGE.ops).filter(([, o]) => o.data).map(([k]) => k));
    for (const [k, o] of Object.entries(LANGUAGE.ops)) expect(KEYS[k as keyof typeof KEYS], k).toEqual(Object.keys(o.props ?? {}));
    expect([...UTOPIA_COMPONENTS, ...KIT_COMPONENTS].sort()).toEqual(Object.keys(LANGUAGE.components).sort());
    for (const c of [...UTOPIA_COMPONENTS, ...KIT_COMPONENTS]) expect(utopiaCatalogSpec.components.has(c), c).toBe(true);
  });
  it("every op and component has text for the docs and the editor hover", () => {
    for (const [k, o] of [...Object.entries(LANGUAGE.ops), ...Object.entries(LANGUAGE.components)]) expect(o.doc.length, k).toBeGreaterThan(8);
  });
});
