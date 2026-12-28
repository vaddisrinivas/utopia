// Spec-first: the zod schema is the model's contract; a real family variant, written as a spec, expands through familygen into an app that passes check().
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check } from "@utopia/runtime/package";
import { families, pickBest, specFirst, specJsonSchema, toVariant, type Cand, type Spec } from "../eval/specfirst";
import type { AI } from "@utopia/ai/ai";

const real = JSON.parse(readFileSync("catalog/variants/money/allowance-tracker.json", "utf8"));
const asSpec = (v: typeof real): Spec => ({
  family: v.family, id: v.id, name: v.name, icon: v.icon, color: v.color, desc: v.desc, item: v.item, items: v.items, category: v.category ?? "", kind: v.kind ?? "log",
  fields: v.fields.map((f: Spec["fields"][number]) => ({ ...{ options: [], unit: "", min: null, max: null }, ...f })),
  seed: v.seed.map((r: Record<string, unknown>) => v.fields.map((f: { key: string }) => String(r[f.key] ?? ""))),
});

describe("spec-first", () => {
  it("the JSON Schema is strict (no extra keys) and lists every family plus none", () => {
    const s = specJsonSchema() as { additionalProperties: boolean; properties: { family: { enum: string[] } } };
    expect(s.additionalProperties).toBe(false);
    expect(s.properties.family.enum).toEqual(["none", ...families()]);
    expect(families().length).toBeGreaterThan(10);
  });
  it("a real variant as a spec expands to a valid app of the same shape", async () => {
    const ai: AI = { name: "m", reply: async () => JSON.stringify(asSpec(real)) };
    const r = await specFirst(ai, "allowance tracker");
    expect("pkg" in r).toBe(true);
    if (!("pkg" in r)) return;
    expect(check(r.pkg, false, true)).toEqual([]);
    expect(Object.keys(r.pkg.utopia.lists ?? {})).toContain(real.items);
    expect(toVariant(asSpec(real)).seed[0]).toMatchObject({ what: real.seed[0].what });
  });
  it("a no on the confirm screen is a cancel, not a missing family", async () => {
    expect(await specFirst({ name: "m", reply: async () => JSON.stringify(asSpec(real)) }, "allowance tracker", undefined, { confirm: async () => null })).toEqual({ cancelled: true });
  });
  it("none and a bad spec both fall back (no app returned)", async () => {
    expect(await specFirst({ name: "m", reply: async () => JSON.stringify({ ...asSpec(real), family: "none" }) }, "a game")).toEqual({ none: true });
    let n = 0;
    const r = await specFirst({ name: "m", reply: async () => (n++, "{}") }, "x");
    expect(r).toHaveProperty("error");
    expect(n).toBe(2);
  });
});

describe("best-of-N", () => {
  const cand = (o: Partial<Cand>, pad = ""): Cand => ({ pkg: { utopia: { id: "x" + pad } } as never, fixes: [], renders: true, played: true, ms: 1, ...o });
  it("picks by renders, then plays, then fewest fixes, then shortest", () => {
    const a = cand({ fixes: ["a"] }), b = cand({ played: false }), c = cand({ renders: false });
    expect(pickBest([c, b, a])).toBe(a);
    expect(pickBest([cand({ fixes: ["a", "b"] }), cand({ fixes: ["a"] }, "zz"), cand({}, "zzzz")])).toMatchObject({ fixes: [] });
    const t1 = cand({}, ""), t2 = cand({}, "");
    expect(pickBest([t1, t2])).toBe(t1);
  });
  it("specFirst with n=3 makes 3 calls and keeps the one whose probe passes", async () => {
    const good = JSON.stringify(asSpec(real));
    let n = 0;
    const ai: AI = { name: "m", reply: async () => (++n, good) };
    let k = 0;
    const r = await specFirst(ai, "allowance", undefined, { n: 3, probe: async () => (k++ === 1 ? [] : ["add failed"]) });
    expect(n).toBe(3);
    expect("pkg" in r && r.cands?.map((c) => c.played)).toEqual([false, true, false]);
  });
  it("all candidates saying none gives none", async () => {
    const ai: AI = { name: "m", reply: async () => JSON.stringify({ ...asSpec(real), family: "none" }) };
    expect(await specFirst(ai, "a game", undefined, { n: 2 })).toEqual({ none: true });
  });
});

describe("diverse candidates", () => {
  it("the N requests differ (hint) and only 2..N carry a temperature", async () => {
    const seen: { c: string; t?: number }[] = [];
    const ai: AI = { name: "m", reply: async (m, _e, _s, _sc, t) => (seen.push({ c: m[0].content, t }), JSON.stringify(asSpec(real))) };
    await specFirst(ai, "allowance", undefined, { n: 4 });
    expect(new Set(seen.map((x) => x.c)).size).toBe(4);
    expect(seen.map((x) => x.t)).toEqual([undefined, 0.7, 0.7, 0.7]);
  });
});
