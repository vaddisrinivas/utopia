// KIT2: the shortlisted schema reaches every provider in the shape it accepts; random specs are played (add, edit, run), not only checked.
import { describe, expect, it } from "vitest";
import { client, type AI } from "../packages/ai/ai";
import { families } from "../packages/ai/family";
import { specFirst, specSchemaFor, toVariant, unwrapSpec } from "../packages/ai/specfirst";
import { compose } from "../packages/ai/family";
import { explainSpec, closest } from "../packages/ai/specmsg";
import { staticScore } from "../packages/ai/appEval";
import { loadTypes } from "../packages/runtime/typefns";
import { fakeDevice } from "./fakeDevice";
import { randomSpec, rng } from "./support/kitSpecs";

const strictOk = (o: unknown, path = "$"): string[] => {
  if (Array.isArray(o)) return o.flatMap((x, i) => strictOk(x, `${path}[${i}]`));
  if (!o || typeof o !== "object") return [];
  const x = o as Record<string, unknown>, bad: string[] = [];
  if ("oneOf" in x || "$schema" in x || "$id" in x) bad.push(`${path}: oneOf/$schema/$id not allowed`);
  if (x.type === "object" && x.properties) { if (x.additionalProperties !== false) bad.push(`${path}: additionalProperties must be false`); if (JSON.stringify(x.required) !== JSON.stringify(Object.keys(x.properties))) bad.push(`${path}: every property must be required`); }
  return [...bad, ...Object.entries(x).flatMap(([k, v]) => strictOk(v, `${path}.${k}`))];
};

describe("KIT2 request schema per provider", () => {
  const schema = specSchemaFor(["money", "tasks", "events"]);
  it("is strict-mode shaped: object root, anyOf only, every object closed with all keys required", () => { expect(schema.type).toBe("object"); expect(strictOk(schema)).toEqual([]); });
  it("only the shortlisted families and none are offered", () => {
    const t = (schema as { properties: { spec: { anyOf: { title: string }[] } } }).properties.spec.anyOf.map((b) => b.title);
    expect(t).toEqual(["none", "events", "money", "tasks"].sort((a, b) => (a === "none" ? -1 : b === "none" ? 1 : a < b ? -1 : 1)));
  });
  it("the shipped providers put it where they read it (OpenAI response_format, Anthropic tool input_schema)", async () => {
    const seen: { url: string; body: Record<string, unknown> }[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: { body: string }) => { seen.push({ url: String(url), body: JSON.parse(init.body) }); return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }], content: [{ type: "tool_use", input: {} }] }), { status: 200 }); }) as never;
    try {
      await client("k", "m", "https://x.test/v1")!.reply([{ role: "user", content: "a" }], "low", "s", schema).catch(() => 0);
      await client("sk-ant-x", "m")!.reply([{ role: "user", content: "a" }], "low", "s", schema).catch(() => 0);
    } finally { globalThis.fetch = orig; }
    const o = seen.find((s) => "response_format" in s.body)?.body.response_format as { json_schema: { schema: unknown } } | undefined, a = seen.find((s) => "tools" in s.body)?.body.tools as { input_schema: unknown }[] | undefined;
    expect(o?.json_schema.schema).toEqual(schema); expect(a?.[0].input_schema).toEqual(schema);
  });
  it("specFirst sends the shortlist's schema and reads a wrapped reply", async () => {
    const sent: object[] = [];
    const spec = { ...randomSpec(rng(3)), family: "money" };
    const ai: AI = { name: "m", reply: async (_m, _e, _s, sc) => { if (sc) sent.push(sc); return JSON.stringify({ spec }); } };
    const r = await specFirst(ai, "track what I spend", families());
    expect("pkg" in r).toBe(true);
    expect(sent.length).toBeGreaterThan(0);
    expect(JSON.stringify(sent[0])).not.toContain("oneOf");
    expect(unwrapSpec({ spec: 1 })).toBe(1); expect(unwrapSpec({ family: "x" })).toEqual({ family: "x" });
  });
});

describe("KIT2 family hints", () => {
  it("a wrong family lists the valid ones and the closest", () => {
    const m = explainSpec({ ...randomSpec(rng(1)), family: "finance" })[0];
    expect(m).toContain(families().join(", ")); expect(m).toMatch(/Closest: "\w+"/);
    expect(closest("monay", families())).toBe("money");
  });
});

describe("KIT2 random specs are played", () => {
  const N = process.env.KIT_FULL ? 500 : 100;
  it(`${N} seeded random specs pass the add / edit / run probe`, async () => {
    await loadTypes();
    const r = rng(2026), t0 = Date.now(), fails: string[] = [];
    for (let i = 0; i < N; i++) {
      const s = randomSpec(r), st = await staticScore(compose(toVariant(s)), fakeDevice([], [], {}, []));
      if (!st.valid || st.add === "fail" || st.edit === "fail" || st.runs !== "pass") fails.push(`#${i} ${s.family}/${s.kind}: valid=${st.valid} add=${st.add} edit=${st.edit} run=${st.runs} ${st.problems?.[0] ?? ""}`);
    }
    console.log(`played ${N} specs in ${Date.now() - t0} ms`);
    expect(fails).toEqual([]);
  }, 600_000);
});
