// Confirm-before-build and follow-up edits: spec only; data paths stay stable.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { specFirst, type Spec } from "@utopia/ai/specfirst";
import { addField, applyPatch, build, patchSpec, plan, planLine, removeField, renameApp, setFamily, suggested } from "@utopia/ai/specedit";
import { generate } from "@utopia/ai/ai";
import type { AI } from "@utopia/ai/ai";

const real = JSON.parse(readFileSync("catalog/variants/money/allowance-tracker.json", "utf8"));
const spec: Spec = {
  family: real.family, id: real.id, name: real.name, icon: real.icon, color: real.color, desc: real.desc, item: real.item, items: real.items, category: real.category ?? "", kind: real.kind ?? "log",
  fields: real.fields.map((f: Spec["fields"][number]) => ({ ...f, options: f.options ?? [], unit: f.unit ?? "", min: f.min ?? null, max: f.max ?? null })),
  seed: real.seed.map((r: Record<string, unknown>) => real.fields.map((f: { key: string }) => String(r[f.key] ?? ""))),
};
const keysOf = (p: ReturnType<typeof build>["pkg"]) => JSON.stringify(Object.keys(p.utopia.lists ?? {}));

describe("a patch that removes and adds", () => {
  const f = (key: string, type: "text" | "number" = "text") => ({ key, label: key, type, options: [], unit: "" });
  it("removes before adding, so a full spec takes the swap", () => {
    let full = spec;
    for (let i = 0; full.fields.length < 10; i++) full = addField(full, { ...f(`x${i}`), min: null, max: null });
    const keys = applyPatch(full, { add: [f("photo")], remove: [full.fields[1].key], name: "" }).fields.map((g) => g.key);
    expect(keys).toContain("photo");
    expect(keys).not.toContain(full.fields[1].key);
  });
  it("replaces a field that is removed and added under the same key", () => {
    const key = spec.fields[1].key, out = applyPatch(spec, { add: [f(key)], remove: [key], name: "" });
    expect(out.fields.find((g) => g.key === key)?.label).toBe(key);
    expect(out.fields.length).toBe(spec.fields.length);
  });
});

describe("confirm screen", () => {
  it("plan names the fields, screens and actions", () => {
    const l = planLine(plan(spec));
    expect(l.startsWith(`I'll make: ${spec.name} — fields `)).toBe(true);
    for (const f of spec.fields) expect(l).toContain(f.label);
    expect(l).toContain("screens");
    expect(l).toContain("actions");
  });
  it("edits change the spec only, seeds stay aligned", () => {
    const k = spec.fields[spec.fields.length - 1].key, r = removeField(spec, k);
    expect(r.fields.length).toBe(spec.fields.length - 1);
    expect(r.seed.every((row) => row.length === r.fields.length)).toBe(true);
    const sg = suggested(r)[0], a = addField(r, sg);
    expect(a.fields.at(-1)?.key).toBe(sg.key);
    expect(a.seed.every((row) => row.length === a.fields.length)).toBe(true);
    expect(renameApp(spec, " Pocket ").name).toBe("Pocket");
    expect(setFamily(spec, "nope")).toBe(spec);
    expect(removeField({ ...spec, fields: [spec.fields[0]], seed: [] }, spec.fields[0].key).fields.length).toBe(1);
    expect(build(a).pkg.utopia.id).toBe(spec.id);
  });
  it("confirm gets the model's spec; its edit is what is built; null stops", async () => {
    const ai: AI = { name: "m", reply: async () => JSON.stringify(spec) };
    const seen: string[] = [];
    const r = await specFirst(ai, "allowance", undefined, { confirm: async (s) => (seen.push(s.name), renameApp(s, "Renamed")) });
    expect(seen).toEqual([spec.name]);
    expect("pkg" in r && r.pkg.name).toBe("Renamed");
    expect(await specFirst(ai, "allowance", undefined, { confirm: async () => null })).toEqual({ none: true });
  });
});

describe("follow-up edits", () => {
  const patch = { add: [{ key: "photo", label: "Photo", type: "text" as const, options: [], unit: "" }], remove: [], name: "" };
  it("a patch adds a field; old keys are untouched", () => {
    const s2 = applyPatch(spec, patch);
    expect(s2.fields.map((f) => f.key)).toEqual([...spec.fields.map((f) => f.key), "photo"]);
  });
  it("generate with a base + spec patches and recompiles; list and field paths stay", async () => {
    const base = build(spec).pkg;
    let got: Spec | undefined;
    const ai: AI = { name: "m", reply: async () => JSON.stringify(patch) };
    const out = await generate(ai, "add a photo field", base, undefined, { spec, onSpec: (s) => (got = s) });
    expect(keysOf({ utopia: { lists: out.utopia.lists } } as never)).toBe(keysOf(base));
    expect(out.utopia.id).toBe(base.utopia.id);
    const fieldsOf = (p: typeof base) => Object.values(p.utopia.lists ?? {}).flatMap((l) => Object.keys((l as { schema?: Record<string, unknown> }).schema ?? {}));
    for (const k of fieldsOf(base)) expect(fieldsOf(out)).toContain(k);
    expect(got?.fields.some((f) => f.key === "photo")).toBe(true);
  });
  it("a bad patch twice is an error from patchSpec", async () => {
    await expect(patchSpec({ name: "m", reply: async () => "{}" }, spec, "x")).rejects.toThrow();
  });
});
