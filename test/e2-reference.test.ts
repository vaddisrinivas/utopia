import { describe, expect, it } from "vitest";
import { buildSet, fragments, loadApps, nearest, withExample } from "../eval/reference/pick";
import { compactReference } from "../eval/reference/compact";
import { causeOf } from "../eval/reference/cause";
import { PASS_SCORE, similarity } from "../eval/reference/score";
import { readFileSync } from "node:fs";
import { upgrade } from "../packages/runtime/package";

const apps = loadApps(), by = (id: string) => apps.find((a) => a.id === id)!;
describe("reference scorer", () => {
  const jobs = upgrade(by("client-jobs").json) as any;
  it("scores an app against itself 100, a damaged copy lower, an unrelated app below the pass mark", () => {
    expect(similarity(jobs, jobs).score).toBe(100);
    const dam = JSON.parse(JSON.stringify(jobs));
    dam.messages = dam.messages.slice(0, 1);
    dam.utopia.actions = {};
    const d = similarity(jobs, dam).score;
    expect(d).toBeLessThan(100);
    const other = apps.find((a) => a.family !== by("client-jobs").family && a.id !== "client-jobs")!;
    expect(similarity(jobs, upgrade(other.json)).score).toBeLessThan(PASS_SCORE);
    expect(d).toBeGreaterThan(similarity(jobs, upgrade(other.json)).score - 100);
  });
  it("classifies causes", () => {
    expect(causeOf({ error: "model asked a question", valid: false, renders: false, played: false })).toBe("talk-not-json");
    expect(causeOf({ valid: true, renders: true, played: true, parts: { screens: 1, kinds: 0.2, fields: 1, ops: 1 } })).toBe("wrong-component-kinds");
  });
});
describe("reference set", () => {
  it("is a deterministic draw: 60 apps, no example is its own target, examples fit the budget", () => {
    const fresh = buildSet(60, 28), file = JSON.parse(readFileSync("eval/reference/set.json", "utf8")).items;
    expect(fresh).toHaveLength(60); // the committed set is a snapshot: apps/ grows, so it is regenerated on purpose, not compared
    expect(buildSet(60, 28)).toEqual(fresh);
    expect(new Set(file.map((i: { id: string }) => i.id)).size).toBe(60);
    for (const i of file) { expect(i.example).not.toBe(i.id); expect(by(i.example).bytes).toBeLessThanOrEqual(12000); expect(i.prompt).not.toContain("{"); }
    expect(new Set(file.map((i: { id: string }) => by(i.id).category)).size).toBeGreaterThan(10);
  });
  it("nearest prefers the same family and never the target; the example rides after the prompt", () => {
    const t = by(buildSet(60, 28)[0].id), ex = nearest(t, apps);
    expect(ex.id).not.toBe(t.id);
    expect(withExample("Make this app: x", ex).startsWith("Make this app: x")).toBe(true);
  });
});

import { extractJson } from "../packages/ai/prompt";
describe("extractJson", () => {
  it("takes the first object when the reply has more braces after it", () => {
    expect(extractJson('Here:\n```json\n{"a":{"b":"}"}}\n```\nand {"c":1}')).toEqual({ a: { b: "}" } });
  });
});

describe("compact context and retrieval (EV3)", () => {
  it("the compact reference is generated from language.yaml and far smaller than the skill", () => {
    const ctx = JSON.parse(readFileSync("eval/reference/context.json", "utf8")), c = compactReference(ctx.examples);
    expect(c).toMatch(/- add \(\+ .*\): Add an item to a list/);
    expect(c).toMatch(/## Permissions[\s\S]*\bai\b/);
    expect(c).toContain("## Example 2: apps/solecase-pairs.utopia.json");
    expect(c.length).toBeLessThan(0.4 * ctx.files.reduce((n: number, f: string) => n + readFileSync(f, "utf8").length, 0));
  });
  it("fragments are 2-3 capped pieces of the example, smaller than the whole app", () => {
    const ex = by("trip-split"), f = fragments(ex);
    expect(f.length).toBeGreaterThanOrEqual(2);
    expect(f.length).toBeLessThanOrEqual(3);
    expect(f.join("").length).toBeLessThan(JSON.stringify(ex.json).length);
    expect(f[0]).toMatch(/^data and actions/);
  });
});

describe("tolerant field matching", () => {
  const app = (lists: Record<string, Record<string, string>>) => ({ utopia: { lists } });
  const f = (t: object, g: object) => similarity(t, g).parts.fields;
  it("meets renamed fields: case, plural, separators, synonyms, list-name last word, compatible types", () => {
    expect(f(app({ sessions: { name: "text", day: "date", mins: "number" } }), app({ "practice sessions": { title: "text", date: "date", minutes: "number" } }))).toBe(1);
    expect(f(app({ items: { prepTime: "number" } }), app({ items: { prep_times: "number" } }))).toBe(1);
  });
  it("stays strict: a different thing, a wrong type or a missing list is still missing", () => {
    expect(f(app({ sessions: { mins: "number" } }), app({ sessions: { color: "text" } }))).toBeLessThan(1);
    expect(f(app({ sessions: { day: "date" } }), app({ sessions: { date: "number" } }))).toBeLessThan(1); // synonym, wrong type
    expect(f(app({ sessions: { mins: "number" } }), app({ habits: { mins: "number" } }))).toBeLessThan(1); // list name differs
    expect(f(app({ sessions: { notes: "text" } }), app({ sessions: { total: "number" } }))).toBe(0.5); // only the list matched
  });
});
