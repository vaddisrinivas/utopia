import { describe, expect, it } from "vitest";
import { check } from "@utopia/runtime/package";
import { compileIntent, intentJsonSchema, intentProblems, intentSchema, type Intent } from "@utopia/ai/intent";
import { coverage, generateFromIntent, INTENT_SYSTEM } from "@utopia/ai/intentgen";
import type { AI } from "@utopia/ai/ai";
import examples from "@utopia/ai/intent.examples.json";

const [relState, schedShare] = examples as Intent[];
const clone = (i: Intent): Intent => JSON.parse(JSON.stringify(i));

describe("GEN3: intent -> app", () => {
  it("both verified examples fit the schema and the schema is a root object", () => {
    for (const e of examples) expect(intentSchema.safeParse(e).success).toBe(true);
    expect((intentJsonSchema() as { type: string }).type).toBe("object");
  });
  it("relation + rule + state builds a valid app with each structure", () => {
    const p = compileIntent(relState), m = (p.utopia as any).model;
    expect(check(p, false, true)).toEqual([]);
    expect(m.jobs.relations.client.onDelete).toBe("block");
    expect(m.jobs.states.moves.quote.booked).toEqual(["day"]);
    expect(m.jobs.checks).toHaveLength(2);
    expect(m.clients.unique).toEqual([{ fields: ["email"] }]);
    expect((p.utopia as any).lists.jobs.client).toBe("id");
  });
  it("Next moves one step on from every state of a long process", () => {
    const i = clone(relState), st = i.states[0], names = ["quote", "booked", "done", "paid"];
    st.start = "quote"; st.moves = names.slice(1).map((to, n) => ({ from: names[n], to, needs: [] })) as never;
    const ops = (compileIntent(i).utopia as any).actions[`next_${st.entity}`];
    const run = (list: any[], state: string): string[] => list.flatMap((o) => (o.if ? run(o.if.args.b === state ? o.then : o.else, state) : [o.with[st.field]]));
    expect(names.slice(0, 3).map((s) => run(ops, s))).toEqual([["booked"], ["done"], ["paid"]]);
  });
  it("schedule + share + calc builds a valid app", () => {
    const p = compileIntent(schedShare), u = p.utopia as any;
    expect(check(p, false, true)).toEqual([]);
    expect(u.schedule).toHaveLength(1);
    expect(u.permissions).toContain("notify");
    expect(u.shares).toEqual(["bills"]);
    expect(JSON.stringify(u.computed)).toContain("moneySum");
  });
  it("a bad link or rule is reported with a code, not built", () => {
    const i = clone(relState); i.relations[0].to = "nobody"; i.rules[0].other = "zzz";
    expect(intentProblems(i).join(" ")).toMatch(/I-rel:.*I-rule:/);
    expect(() => compileIntent(i)).toThrow(/I-rel/);
    expect(() => check(compileIntent(i), false, true)).toThrow(/I-rel/);
  });
  it("every entity, even with no extras, passes check()", () => {
    const i = clone(schedShare); i.schedules = []; i.shares = []; i.calcs = [];
    expect(check(compileIntent(i), false, true)).toEqual([]);
  });

  const fake = (replies: unknown[]): AI & { n: number } => { const a = { name: "fake", n: 0, reply: async () => JSON.stringify(replies[Math.min(a.n++, replies.length - 1)]) }; return a; };
  const flat = (): Intent => { const i = clone(relState); i.relations = []; i.entities = i.entities.slice(1); i.states = []; i.rules = []; return i; };
  it("coverage comes from the request words, not from any checklist", () => {
    expect(coverage("tasks belong to a project", flat())[0]).toMatch(/C-relation|C-entities/);
    expect(coverage("a plain list of books", flat())).toEqual([]);
    expect(coverage("send a reminder for due dates", flat()).join()).toMatch(/C-schedule/);
  });
  it("the repair loop adds the missing relation in round 2 and stops", async () => {
    const ai = fake([{ intent: schedShare }, { intent: relState }]);
    const req = "clients and jobs; each job belongs to a client";
    let t: unknown;
    const pkg = await generateFromIntent(ai, req, { onTrace: (x) => (t = x) });
    expect(ai.n).toBe(2);
    expect((pkg.utopia as any).model.jobs.relations.client.to).toBe("clients");
    expect(t).toMatchObject({ rounds: 1, path: "intent" });
  });
  it("round limit: a valid app with open coverage is still returned; rounds 0 = one call", async () => {
    const ai = fake([{ intent: schedShare }]);
    const pkg = await generateFromIntent(ai, "tasks belong to a project", { rounds: 0 });
    expect(ai.n).toBe(1);
    expect(check(pkg, false, true)).toEqual([]);
  });
  it("a game intent or a garbage reply goes to the fallback", async () => {
    const g = clone(schedShare); g.game.kind = "chess";
    let used = 0; const fb = async () => { used++; return compileIntent(schedShare); };
    await generateFromIntent(fake([{ intent: g }]), "a memory game", { fallback: fb });
    await generateFromIntent(fake([{ nonsense: 1 }]), "a list", { rounds: 1, fallback: fb });
    expect(used).toBe(2);
    await expect(generateFromIntent(fake([{ nonsense: 1 }]), "a list", { rounds: 0 })).rejects.toThrow(/No buildable intent/);
  });
  it("pairs and echo compile to one Game with the GAME2 preset; other kinds are unsupported", () => {
    const g = clone(schedShare); g.entities = []; g.relations = []; g.shares = []; g.calcs = []; g.schedules = [];
    g.game = { kind: "pairs", symbols: ["A", "B", "C"], cols: 3, rounds: 0 };
    const p = compileIntent(g);
    expect(check(p, false, true)).toEqual([]);
    expect(JSON.stringify(p)).toContain('"preset":"pairs"');
    g.game = { kind: "echo", symbols: ["A", "B"], cols: 0, rounds: 5 };
    expect(check(compileIntent(g), false, true)).toEqual([]);
    g.game = { kind: "tap", symbols: ["🐹"], cols: 0, rounds: 5 };
    expect(check(compileIntent(g), false, true)).toEqual([]);
    expect(JSON.stringify(compileIntent(g))).toContain('"preset":"tap"');
    g.game.kind = "chess";
    expect(intentProblems(g)[0]).toMatch(/I-game/);
  });
  it("the prompt carries both verified examples", () => { expect(INTENT_SYSTEM).toContain("repair-jobs"); expect(INTENT_SYSTEM).toContain("house-bills"); });
});

import { appToIntent, nearest } from "@utopia/ai/intentbase";
import { readFileSync } from "node:fs";
import { v2to1 } from "@utopia/spec/src/v1to2";
import { keptFiles } from "../scripts/lib/catalog";
describe("GEN3 config B: nearest verified app as the starting intent", () => {
  const catalog = ["client-jobs", "household-os", "field-notebook"].map((id) => v2to1(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))) as never);
  it("routes by words and the base is a valid intent that compiles", () => {
    const app = nearest("clients with jobs, a job moves from quote to booked to paid", catalog)!;
    expect(app.utopia.id).toBe("client-jobs");
    const i = appToIntent(app)!;
    expect(intentSchema.safeParse(i).success).toBe(true);
    expect(i.relations[0]).toMatchObject({ from: "jobs", to: "clients" });
    expect(i.states[0].moves.length).toBeGreaterThan(1);
    expect(nearest("zzzz qqqq", catalog)).toBeNull();
  });
  it("the whole catalog turns into intents without throwing", () => {
    const names = keptFiles().slice(0, 120);
    for (const f of names) { const i = appToIntent(v2to1(JSON.parse(readFileSync(`apps/${f}`, "utf8"))) as never); if (!i) continue; const r = intentSchema.safeParse(i); expect(r.success ? "" : f + JSON.stringify(r.error.issues.slice(0, 2))).toBe(""); }
  });
});
it("a link to another list is picked by name and kept as that row's id", () => {
  const p = compileIntent(relState) as any, add = p.utopia.actions.add_jobs[0].then[0];
  expect(add.item.client).toEqual({ "@call": "first", args: { value: { "@path": "/draft/jobs/client" } } });
  expect(JSON.stringify(p)).toContain('"options":{"@call":"options","args":{"list":{"@path":"/clients"},"label":"name","value":"id"}}');
});
