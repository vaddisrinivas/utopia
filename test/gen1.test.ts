import { describe, expect, it } from "vitest";
import { guideFor, unmet } from "@utopia/ai/guide";
import { SYSTEM } from "@utopia/ai/prompt";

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

describe("GEN2: schedule, sharing and money requests leave the list-only path and get exact repair messages", () => {
  it("routes them to full-file generation", () => {
    for (const r of ["remind me every week to water plants", "steps I tick off every Sunday", "a grocery list shared with my family", "chores for the whole family", "track what each trip costs", "rent for 3 flats, who is late"]) expect(guideFor(r), r).toContain("Data model");
  });
  it("a plain log stays on the cheap path: a daily count, a weekly average, a distance total and a birthday list are not schedules, money or sharing", () => {
    for (const r of ["count glasses of water I drink each day with a daily goal", "hours I slept, with a weekly average", "running log with the total distance shown", "birthdays of friends and family", "a daily mood journal", "time spent practising"]) expect(guideFor(r), r).toBe("");
  });
  it("unmet names what is missing, and is quiet once the app has it", () => {
    const has = (r: string, utopia: object) => unmet(r, { utopia });
    expect(has("remind me on Monday", {})).toEqual([expect.stringMatching(/missing schedule/)]);
    expect(has("remind me on Monday", { schedule: [{ run: "digest" }] })).toEqual([]);
    expect(has("remind me on Monday", { actions: { add: [{ native: "notify" }] } })).toEqual([]);
    expect(has("shared with my sisters", {})).toEqual([expect.stringMatching(/missing sharing/)]);
    expect(has("shared with my sisters", { shares: ["visits"] })).toEqual([]);
    expect(has("what each trip costs", {})).toEqual([expect.stringMatching(/missing money/)]);
    expect(has("what each trip costs", { computed: { total: { "@call": "moneySum" } } })).toEqual([]);
  });
});
