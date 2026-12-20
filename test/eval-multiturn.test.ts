import { describe, expect, it } from "vitest";
import turns from "../eval/multiturn/turns.json";
import { passes, regressions, summary, type Check, type Row } from "../eval/multiturn";
import tier7 from "../eval/apps/tier7.json";

const ok: Check = { valid: true, renders: true, add: "pass", edit: "pass", run: "pass", met: ["lists", "rel"], unmet: [] };
describe("multi-turn fix eval", () => {
  it("the data names real tier-7 apps, up to 3 natural turns each, never checklist ids", () => {
    const ids = new Set(tier7.prompts.map((p) => p.id)), feats = new Set(tier7.prompts.flatMap((p) => p.features.map((f) => f.id)));
    for (const [id, msgs] of Object.entries(turns.fix)) { expect(ids.has(id)).toBe(true); expect(msgs.length).toBeGreaterThan(0); expect(msgs.length).toBeLessThanOrEqual(3); for (const m of msgs) expect(feats.has(m.trim())).toBe(false); }
    for (const id of Object.keys(turns.edit)) expect(ids.has(id)).toBe(true);
    expect(Object.keys(turns.edit).length).toBe(10);
  });
  it("pass needs valid, renders, no failed play step and nothing unmet", () => {
    expect(passes(ok)).toBe(true);
    expect(passes({ ...ok, unmet: ["rule"] })).toBe(false);
    expect(passes({ ...ok, add: "fail" })).toBe(false);
    expect(passes({ ...ok, renders: false })).toBe(false);
    expect(passes({ ...ok, valid: false })).toBe(false);
  });
  it("a regression is something that passed before and fails now", () => {
    expect(regressions(ok, { ...ok, met: ["lists"], unmet: ["rel"], add: "fail" }).sort()).toEqual(["add", "rel"]);
    expect(regressions({ ...ok, met: [], unmet: ["rel"] }, { ...ok, met: [], unmet: ["rel"] })).toEqual([]);
  });
  it("fix rate by turn is cumulative and counts regressions", () => {
    const rows: Row[] = [
      { id: "a", kind: "fix", start: false, fixedAt: 1, regressions: 0, usd: 0.1, ms: 1 },
      { id: "b", kind: "fix", start: false, fixedAt: 3, regressions: 2, usd: 0.2, ms: 1 },
      { id: "c", kind: "fix", start: false, fixedAt: null, regressions: 1, usd: 0.3, ms: 1 },
      { id: "d", kind: "edit", start: true, fixedAt: 1, regressions: 0, usd: 0.1, ms: 1 },
    ];
    const s = summary(rows);
    expect(s.fix).toMatchObject({ n: 3, byTurn: [1, 1, 2], regressions: 3 });
    expect(s.edit).toMatchObject({ n: 1, byTurn: [1, 1, 1] });
    expect(s.usd).toBeCloseTo(0.7);
  });
});
