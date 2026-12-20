import { describe, expect, it } from "vitest";
import { guideFor, unmet } from "../packages/ai/guide";
import { SYSTEM } from "../packages/ai/prompt";

describe("GEN1: relations, rules and games reach the model as data", () => {
  it("a relation or stage request gets the Data model section, and so leaves the list-only spec path", () => {
    expect(guideFor("projects with tasks that belong to a project and can't be deleted while open")).toContain("onDelete");
    expect(guideFor("requests: submitted, scheduled, done; the landlord approves")).toContain("states");
    expect(guideFor("a plain shopping list")).toBe("");
  });
  it("unmet names the missing relation, rule or Game", () => {
    expect(unmet("tasks belong to a project", { utopia: {} })[0]).toMatch(/missing relation/);
    expect(unmet("tasks belong to a project", { utopia: { model: { t: { relations: { p: {} } } } } })).toEqual([]);
    expect(unmet("a stage workflow", {})[0]).toMatch(/states/);
    expect(unmet("a memory game", { a: 1 })[0]).toMatch(/Game component/);
    expect(unmet("a memory game", { c: '"component":"Game"' })).toHaveLength(1);
    expect(unmet("a memory game", JSON.parse('{"c":{"component":"Game"}}'))).toEqual([]);
  });
  it("the system prompt teaches relations and states in a second example", () => {
    expect(SYSTEM).toContain("Example data model");
    expect(SYSTEM).toContain('"onDelete":"block"');
  });
});
