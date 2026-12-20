// KIT1: the spec is made valid by construction: components from field types, required fields, derived actions, one vocabulary, plain-words errors.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import vocab from "../packages/spec/vocabulary.json";
import schema from "../packages/spec/app-spec.schema.json";
import { check } from "../packages/runtime/package";
import { complete, compose, families, loadTemplate, missingOps, type Variant } from "../packages/ai/family";
import { specSchemaFor, toVariant, type Spec } from "../packages/ai/specfirst";
import { explainSpec } from "../packages/ai/specmsg";
import { sameField } from "../eval/reference/score";

const variants: Variant[] = readdirSync("catalog/variants").flatMap((f) => readdirSync(`catalog/variants/${f}`).filter((x) => x.endsWith(".json")).map((x) => JSON.parse(readFileSync(`catalog/variants/${f}/${x}`, "utf8"))));
import { randomSpec, rng } from "./support/kitSpecs";
describe("KIT1 vocabulary", () => {
  it("the published schema has a stable id, one branch per family plus none, and every field type", () => {
    expect(schema.$id).toBe("https://utopia.dev/spec/v1/app-spec.schema.json");
    expect(schema.oneOf.map((b) => b.title)).toEqual(["none", ...families()]);
    for (const b of schema.oneOf) expect(b.properties.fields.items.properties.type.enum).toEqual(vocab.fieldTypes);
    expect(schema.oneOf.find((b) => b.title === "money")!.properties.fields.items.description).toContain("amount (number)");
  });
  it("every catalog variant already has its family's required fields (completing changes nothing)", () => {
    for (const v of variants) expect(complete(v), `${v.family}/${v.id}`).toBe(v);
  });
  it("a spec missing the required fields gets them, seed included, and still composes", () => {
    const v = complete({ family: "money", id: "x", name: "X", icon: "star", color: "#336699", desc: "d", item: "cost", items: "costs", fields: [{ key: "what", label: "What", type: "text" }], seed: [{ what: "a" }] });
    expect(v.fields.map((f) => f.key)).toContain("amount");
    expect(v.seed[0]).toMatchObject({ what: "a", amount: 0 });
    expect(check(compose(v), false, true)).toEqual([]);
  });
  it("one vocabulary: the scorer meets synonyms from it", () => {
    for (const g of vocab.names) for (const w of g.synonyms) expect(sameField(g.name, undefined, w, undefined)).toBe(true);
  });
  it("model key names become the canonical names", () => {
    const s = randomSpec(rng(1)); s.fields = [{ key: "name", label: "Name", type: "text", options: [], unit: "", min: null, max: null }, { key: "minutes", label: "Min", type: "number", options: [], unit: "", min: null, max: null }]; s.seed = [["a", "3"]];
    expect(toVariant(s).fields.map((f) => f.key)).toEqual(["title", "mins"]);
  });
});

describe("KIT1 structured-output size", () => {
  // Limits as recalled from provider docs, NOT fetched (unverified): OpenAI strict structured outputs allow 5000 properties, 10 nesting levels, 1000 enum values, 120000 chars of names and enum strings.
  const LIMITS = { properties: 5000, depth: 10, enums: 1000, chars: 120000 };
  const stats = (o: unknown, d = 1): { props: number; depth: number; enums: number } => {
    if (Array.isArray(o)) return o.map((x) => stats(x, d)).reduce((a, b) => ({ props: a.props + b.props, depth: Math.max(a.depth, b.depth), enums: a.enums + b.enums }), { props: 0, depth: d, enums: 0 });
    if (o && typeof o === "object") { const x = o as Record<string, unknown>; const own = x.properties ? Object.keys(x.properties).length : 0, en = Array.isArray(x.enum) ? x.enum.length : 0; const kids = Object.values(x).map((c) => stats(c, d + (x.properties || x.items ? 1 : 0))); return kids.reduce((a, b) => ({ props: a.props + b.props, depth: Math.max(a.depth, b.depth), enums: a.enums + b.enums }), { props: own, depth: d, enums: en }); }
    return { props: 0, depth: d, enums: 0 };
  };
  it("the shortlisted request schema (3 families + none) and even the whole one stay under the limits", () => {
    for (const fams of [families().slice(0, 3), families()]) {
      const s = specSchemaFor(fams), t = stats(s), chars = JSON.stringify(s).length;
      expect(t.props).toBeLessThan(LIMITS.properties); expect(t.depth).toBeLessThanOrEqual(LIMITS.depth); expect(t.enums).toBeLessThan(LIMITS.enums); expect(chars).toBeLessThan(LIMITS.chars);
    }
    expect((specSchemaFor(["money"]) as { properties: { spec: { anyOf: unknown[] } } }).properties.spec.anyOf).toHaveLength(2);
  });
});

describe("KIT1 plain-words errors", () => {
  const ok = randomSpec(rng(7));
  it("a good spec has none", () => expect(explainSpec(ok)).toEqual([]));
  it("each problem says what and the fix", () => {
    expect(explainSpec({ ...ok, fields: [] })[0]).toMatch(/no fields.*Add/);
    expect(explainSpec({ ...ok, fields: [{ key: "a", type: "number" }] }).join()).toMatch(/no title field.*Add a text field/);
    expect(explainSpec({ ...ok, fields: [{ key: "a", type: "text" }, { key: "a", type: "text" }] }).join()).toMatch(/both called "a"/);
    expect(explainSpec({ ...ok, fields: [{ key: "a", type: "text" }, { key: "c", type: "choice", options: [] }] }).join()).toMatch(/lists no options/);
    expect(explainSpec({ ...ok, family: "nope" })[0]).toMatch(/Use one of/);
    expect(explainSpec({ family: "none" })).toEqual([]);
  });
});

describe("KIT1 valid by construction", () => {
  it("500 seeded random specs compose into apps that pass check(), keep every kind's actions, and wire every button", () => {
    const r = rng(2026);
    for (let i = 0; i < 500; i++) {
      const s = randomSpec(r), v = toVariant(s), pkg = compose(v), tag = `#${i} ${s.family}/${s.kind}`;
      expect(check(pkg, false, true), tag).toEqual([]);
      expect(missingOps(pkg, s.kind), tag).toEqual([]);
      const actions = Object.keys((pkg.utopia as { actions: object }).actions), msgs = JSON.stringify(pkg.messages);
      for (const m of msgs.matchAll(/"event":\{"name":"([a-z_]+)"/g)) expect([...actions, "save", "cancel", "remove"], `${tag} ${m[1]}`).toContain(m[1]);
      expect(pkg.messages.map((m) => (m as { createSurface: { surfaceId: string } }).createSurface.surfaceId)).toEqual(["home", "add", "edit"]);
      expect(loadTemplate(s.family)).toBeTruthy();
    }
  }, 120_000);
});
