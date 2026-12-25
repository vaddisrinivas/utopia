// @no-shell
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
// @ts-expect-error tsx-only script path
import { cases, main as genTest, sample } from "../scripts/gen-test.mts";
// @ts-expect-error tsx-only script path
import { plan } from "../scripts/gen-family.mts";
// @ts-expect-error tsx-only script path
import { applyDrafts, fill, missing, run, serialize, translateAll } from "../scripts/gen-words.mts";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "gen-test-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("gen:test", () => {
  const schema = z.object({ id: z.string().regex(/^[a-z]+$/), n: z.number().min(1), tag: z.string().optional() });
  const json = z.toJSONSchema(schema, { target: "draft-7", io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  it("never emits a case the schema disagrees with, and turns the unbuildable into todo", () => {
    const c = cases(json, (v) => schema.safeParse(v).success);
    expect(c.valid).toEqual([]); // a pattern: no sample the generator can promise
    expect(c.todo.length).toBe(1);
    const plain = z.object({ a: z.string(), b: z.number().min(2), c: z.boolean().optional() });
    const p = cases(z.toJSONSchema(plain, { target: "draft-7", io: "input" }) as never, (v) => plain.safeParse(v).success);
    expect(p.valid[0].value).toEqual({ a: "x", b: 2 });
    for (const x of p.invalid) expect(plain.safeParse(x.value).success).toBe(false);
    expect(p.invalid.map((x) => x.name)).toContain('rejects a value without "a"');
  });
  it("samples enums, consts and nested required objects", () => {
    expect(sample({ enum: ["r", "w"] })).toBe("r");
    expect(sample({ type: "object", required: ["k"], properties: { k: { const: 3 }, o: { type: "string" } } })).toEqual({ k: 3 });
  });
  it("writes a test file for a real contract export that vitest can import", async () => {
    const root = tmp(); mkdirSync(join(root, "contracts"));
    writeFileSync(join(root, "contracts/schemas.ts"), `import { z } from "zod";\nexport const thing = z.object({ a: z.string() });\n`);
    expect(await genTest(["thing", "--out", "out.test.ts"], root)).toBe("wrote out.test.ts");
    const text = readFileSync(join(root, "out.test.ts"), "utf8");
    expect(text).toContain('import { thing } from "../contracts/schemas";');
    expect(text).toContain('thing.safeParse({"a":"x"}).success).toBe(true)');
    await expect(genTest(["nope"], root)).rejects.toThrow(/no Zod export "nope"/);
  });
});

describe("gen:family", () => {
  it("routes a family variant to families.mts and a spec to forge.mts", () => {
    expect(plan("catalog/variants/events/booking-calendar.json", "")).toEqual({ script: "families.mts", args: ["--generate", "--only=booking-calendar"] });
    expect(plan("specs/x.jsonl", "").script).toBe("forge.mts");
    const p = plan("my.json", '{ "id": "a" }\n');
    expect(p.script).toBe("forge.mts");
    expect(p.wrap).toBe('{"id":"a"}');
    expect(() => plan("my.json", "[1]")).toThrow(/one JSON object/);
  });
});

describe("gen:words", () => {
  const en = ["One", "Two", "Three"];
  it("adds only missing words, English copy, keeping existing order and values", () => {
    const lang = { Two: "Zwei", Extra: "Zusatz" };
    expect(missing(en, lang)).toEqual(["One", "Three"]);
    const { next, added } = fill(en, lang);
    expect(Object.entries(next)).toEqual([["Two", "Zwei"], ["Extra", "Zusatz"], ["One", "One"], ["Three", "Three"]]);
    expect(added).toEqual(["One", "Three"]);
    expect(fill(en, next).added).toEqual([]);
  });
  it("applies drafts only over the English copy and only with the same placeholders", () => {
    const lang = { Hi: "Hi", "Save {n}": "Save {n}", Done: "Fertig", Same: "Same" };
    const { next, applied } = applyDrafts(lang, { Hi: "Hallo", "Save {n}": "Speichern", Done: "Erledigt", Same: "Same" });
    expect(applied).toEqual(["Hi"]);
    expect(next).toEqual({ ...lang, Hi: "Hallo" });
  });
  const setup = () => {
    const d = tmp();
    writeFileSync(join(d, "en.json"), JSON.stringify(en)); writeFileSync(join(d, "more.json"), '["Only more"]');
    writeFileSync(join(d, "de.json"), serialize({ One: "Eins" })); writeFileSync(join(d, "fr.json"), serialize({ One: "Un", Two: "Deux", Three: "Trois" }));
    return d;
  };
  it("--check changes nothing; a run fills every lang file, leaves complete ones alone and lists untranslated words in the sidecar", async () => {
    const d = setup(), side = join(tmp(), "side.json"), before = readFileSync(join(d, "fr.json"), "utf8");
    expect((await run(d, side, { check: true })).added).toEqual({ de: 2, fr: 0 });
    expect(JSON.parse(readFileSync(join(d, "de.json"), "utf8"))).toEqual({ One: "Eins" });
    const r = await run(d, side);
    expect(r.untranslated).toEqual({ de: ["Two", "Three"] });
    expect(JSON.parse(readFileSync(join(d, "de.json"), "utf8"))).toEqual({ One: "Eins", Two: "Two", Three: "Three" });
    expect(readFileSync(join(d, "fr.json"), "utf8")).toBe(before);
    expect(JSON.parse(readFileSync(side, "utf8"))).toEqual({ de: ["Two", "Three"] });
    expect((await run(d, side)).untranslated).toEqual({ de: ["Two", "Three"] }); // idempotent
  });
  it("--translate: one batched call, answers used, bad answers stay English", async () => {
    const d = setup(); let calls = 0;
    const ai = { name: "fake", reply: async () => { calls++; return `here: {"de": {"Two": "Zwei", "Three": ""}}`; } };
    const r = await run(d, join(tmp(), "side.json"), { ai: ai as never });
    expect(calls).toBe(1);
    expect(JSON.parse(readFileSync(join(d, "de.json"), "utf8"))).toEqual({ One: "Eins", Two: "Zwei", Three: "Three" });
    expect(r.untranslated).toEqual({ de: ["Three"] });
    expect(await translateAll(ai as never, { de: [] })).toEqual({});
    expect(calls).toBe(1);
  });
});
