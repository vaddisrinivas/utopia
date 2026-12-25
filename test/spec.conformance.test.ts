// @no-shell
// L22 (ADR 0068): spec conformance. Each spec/v3 schema compiles, accepts its valid document (spec/conformance/<name>.valid.json)
// and refuses every document derived from it by breaking one rule: a required key dropped, an unknown key on a closed object, a wrong type.
import { readdirSync, readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
// @ts-expect-error tsx-only script path
const { build } = await import("../scripts/spec-docs.mts");

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = (p: string): J => JSON.parse(readFileSync(p, "utf8"));
const names = readdirSync("spec/v3").filter((f) => f.endsWith(".schema.json")).map((f) => f.replace(".schema.json", "")).sort();
const check = (name: string) => new Ajv2020({ allErrors: true, strict: false }).compile(read(`spec/v3/${name}.schema.json`));

/** Documents one rule away from valid, from the schema's own top level. */
const breaks = (name: string, doc: J): [string, unknown][] => {
  const s = read(`spec/v3/${name}.schema.json`), out: [string, unknown][] = [];
  for (const k of s.required ?? []) { const d = { ...doc }; delete d[k]; out.push([`without ${k}`, d]); }
  if (s.additionalProperties === false) out.push(["with an unknown key", { ...doc, zzUnknown: 1 }]);
  out.push(["as a list", [doc]], ["as text", "x"]);
  return out;
};

describe("spec/v3 conformance", () => {
  it("every schema has a valid document, and the set is the one the docs index lists", () => {
    expect(readdirSync("spec/conformance").filter((f) => f.endsWith(".valid.json")).map((f) => f.replace(".valid.json", "")).sort()).toEqual(names);
  });
  it.each(names)("%s: the valid document passes", (n) => expect(check(n)(read(`spec/conformance/${n}.valid.json`))).toBe(true));
  it.each(names)("%s: one broken rule is refused", (n) => {
    const ok = check(n), doc = read(`spec/conformance/${n}.valid.json`);
    for (const [why, bad] of breaks(n, doc)) expect(ok(bad), `${n} ${why}`).toBe(false);
  });
  it("migration and package schemas also refuse a wrong value inside", () => {
    expect(check("migration")({ "2": [{ do: "explode" }] })).toBe(false);
    expect(check("migration")({ two: [] })).toBe(false);
    const p = read("spec/conformance/package.valid.json");
    for (const bad of [{ id: "Bad Id" }, { kind: "virus" }, { version: "1" }, { pluginApi: 0 }, { files: [] }, { files: [{ path: "a", sha256: "xyz", size: 1 }] }]) expect(check("package")({ ...p, ...bad }), JSON.stringify(bad)).toBe(false);
  });
  it("the first 20 shipped apps parse under the runtime reader", () => {
    const apps = readdirSync("apps").filter((f) => f.endsWith(".utopia.json"));
    expect(apps.length).toBeGreaterThan(0);
    for (const f of apps.slice(0, 20)) expect(() => parsePackage(read(`apps/${f}`)), f).not.toThrow();
  });
  it("docs/spec/index.md is current (npx tsx scripts/spec-docs.mts)", () => expect(readFileSync("docs/spec/index.md", "utf8")).toBe(build()));
});
