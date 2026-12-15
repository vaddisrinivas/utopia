// catalog/families: each family's feature matrix against its rivals (docs: catalog/families/README.md).
// Every file must fit the schema, number its features, name a gap that exists, and cite only parts that exist in the spec.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import { FAMILIES } from "../packages/device/families";

const DIR = "catalog/families";
const json = <T = any>(p: string): T => JSON.parse(readFileSync(p, "utf8"));
const schema = json(`${DIR}/features.schema.json`);
const gaps: { id: string; fill: { size: string; how: string } }[] = json(`${DIR}/gaps.json`);
const ids = FAMILIES.filter((f) => f.id !== "3d").map((f) => f.id);
const files = readdirSync(DIR).filter((f) => f.endsWith(".features.json")).sort();
const matrices = files.map((f) => ({ file: f, m: json(`${DIR}/${f}`) }));

// What a citation can name, read from the spec files and the generated reference.
const spec = (f: string) => json(`packages/spec/v2/${f}`);
const actions = spec("actions.schema.json").$defs.step.$defs;
const known: Record<string, Set<string>> = {
  component: new Set(Object.values(spec("ui.catalog.json")["x-utopia-components"]).flatMap((c) => (Array.isArray(c) ? c : Object.keys(c as object))) as string[]),
  function: new Set(Object.keys(spec("functions.catalog.json").functions)),
  native: new Set<string>(actions.native.properties.name.enum),
  permission: new Set<string>(spec("permissions.schema.json").properties.grants.items.enum),
  step: new Set(Object.keys(actions)),
  trigger: new Set([...readFileSync("docs/reference/triggers.md", "utf8").matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1])),
  op: new Set<string>(spec("capabilities.json").ops.map((o: { name: string }) => o.name)),
};
const cited = (c: string) => { const i = c.indexOf(":"), kind = c.slice(0, i), name = c.slice(i + 1); return kind === "doc" ? existsSync(name) : !!known[kind]?.has(name); };

describe("family feature matrices", () => {
  it("has a file for every family but 3d, and no other", () => {
    expect(matrices.map((x) => x.m.family).sort()).toEqual([...ids].sort());
    for (const { file, m } of matrices) expect(file).toBe(`${m.family}.features.json`);
  });

  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  const validateGaps = ajv.compile({ $ref: `${schema.$id}#/$defs/gaps` });

  it("gaps.json fits the schema and its ids are unique", () => {
    expect(validateGaps(gaps), JSON.stringify(validateGaps.errors)).toBe(true);
    expect(new Set(gaps.map((g) => g.id)).size).toBe(gaps.length);
  });

  describe.each(matrices)("$file", ({ m }) => {
    it("fits the schema", () => expect(validate(m), JSON.stringify(validate.errors)).toBe(true));
    it("numbers features 1..n with no repeated name", () => {
      expect(m.features.map((f: { n: number }) => f.n)).toEqual(m.features.map((_: unknown, i: number) => i + 1));
      const names = m.features.map((f: { name: string }) => f.name.toLowerCase());
      expect(names.length).toBe(new Set(names).size);
    });
    it("names only gaps that exist", () => {
      for (const f of m.features) if (f.status === "gap") expect(gaps.map((g) => g.id), `${f.n} ${f.name}`).toContain(f.gap);
    });
    it("cites only parts that exist (components, functions, natives, permissions, steps, triggers, ops, docs)", () => {
      const bad = m.features.flatMap((f: { n: number; uses?: string[] }) => (f.uses ?? []).filter((c) => !cited(c)).map((c) => `${f.n}: ${c}`));
      expect(bad).toEqual([]);
    });
    it("studied apps exist in the catalog", () => {
      for (const id of m.studied) expect(["apps", "games", "apps/presets", "games/presets"].some((d) => existsSync(`${d}/${id}.utopia.json`) || existsSync(`${d}/${id}.preset.json`)), id).toBe(true);
    });
  });

  it("every gap is used by a feature, and the README ranks them by the families each unblocks", () => {
    const use = new Map<string, { fams: Set<string>; n: number }>();
    for (const { m } of matrices) for (const f of m.features) if (f.status === "gap") { const u = use.get(f.gap) ?? { fams: new Set(), n: 0 }; u.fams.add(m.family); u.n++; use.set(f.gap, u); }
    expect([...use.keys()].sort()).toEqual(gaps.map((g) => g.id).sort());
    const rows = [...readFileSync(`${DIR}/README.md`, "utf8").matchAll(/^\| (\d+) \| `([a-z-]+)` \| (\d+) \| (\d+) \| ([SML]) \|/gm)].map((r) => ({ rank: +r[1], id: r[2], fams: +r[3], n: +r[4], size: r[5] }));
    expect(rows.map((r) => r.id).sort()).toEqual(gaps.map((g) => g.id).sort());
    for (const r of rows) {
      expect(r.fams, r.id).toBe(use.get(r.id)!.fams.size);
      expect(r.n, r.id).toBe(use.get(r.id)!.n);
      expect(r.size, r.id).toBe(gaps.find((g) => g.id === r.id)!.fill.size);
    }
    const order = [...rows].sort((a, b) => a.rank - b.rank);
    expect(order.map((r) => r.fams)).toEqual([...order.map((r) => r.fams)].sort((a, b) => b - a));
  });
});
