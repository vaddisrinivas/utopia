// People who are new get an app's own content (`x-utopia-real`: Grocery's staples and aisles, a quiz's questions, a menu), never an example's people, money or entries; people who have the app keep exactly what they have.
import { expect, it } from "vitest";
import { lint } from "@utopia/runtime/package";
import { prepare, startData, TAGGED } from "@utopia/runtime/demoData";
import * as crdt from "@utopia/runtime/session/crdt";
import { open, shipped, type Row } from "./support/families";

const REAL: Record<string, Record<string, number>> = {
  notes: { templates: 22 }, "my-day": { projects: 4 }, food: { foods: 6 }, "split-bills": { cats: 10 }, "planner-event-calendar": { calendars: 6 }, "daily-journal": { prompts: 8 },
  "grocery-run": { staples: 47 }, fitness: { exercises: 24, routines: 9, programs: 4, circuits: 8, moves: 19, hiit_programs: 3, flows: 5, poses: 16 },
  "learning-lab": { templates: 5 }, travel: { tpl: 90 }, "household-os": { rooms: 8 }, "studio-os": { menu: 10, rates: 5 }, "field-notebook": { menu: 8, templates: 3, questions: 14 },
  "party-game": { prompts: 12 }, "party-caption-battle": { prompts: 8 }, "story-branching": { scenes: 5, choices: 7 }, "quest-museum": { clues: 4 }, "quiz-streak": { questions: 20 }, "pair-up": { boards: 24, board: 16 },
};
const fresh = (id: string) => { const p = shipped(id); return open(p, prepare(p, undefined) ?? startData(p)); };
it.each(Object.keys(REAL))("%s: a fresh start has its own lists, and none of the example's", (id) => {
  const a = fresh(id), p = shipped(id);
  for (const [list, n] of Object.entries(REAL[id])) expect([list, a.rows(list).length]).toEqual([list, n]);
  for (const list of p.utopia.sample ?? []) expect([list, a.rows(list)]).toEqual([list, []]);
  expect(lint(p)).toEqual([]);
});
it("a list the person emptied, or kept one row of, stays so after the update", () => {
  for (const [id, lists] of Object.entries(REAL)) for (const list of Object.keys(lists)) for (const kept of [[], [{ id: "mine", name: "Mine" }]]) {
    const p = shipped(id), a = open(p, prepare(p, { [list]: kept, [TAGGED]: true, $version: p.utopia.dataVersion ?? 0 } as never));
    expect([id, list, a.rows(list).map((r) => r.id)]).toEqual([id, list, kept.map((r) => r.id)]);
  }
});
it("a new device's fresh lists bring back nothing another device deleted", () => {
  const start = startData(shipped("grocery-run")) as { staples: Row[] }, of = (d: object) => ({ data: { "grocery-run": d } });
  crdt.identify("a", "A"); const a = crdt.load(); crdt.edit(a, {}, of(start) as never);
  crdt.edit(a, of(start) as never, of({ ...start, staples: start.staples.slice(1) }) as never);
  crdt.identify("b", "B"); const b = crdt.load(); crdt.edit(b, {}, of(start) as never); // opened before it joined
  crdt.take(b, structuredClone(crdt.wire(a)) as never); crdt.take(a, structuredClone(crdt.wire(b)) as never);
  for (const s of [a, b]) expect((crdt.snapshot(s) as { data: Record<string, { staples: Row[] }> }).data["grocery-run"].staples.map((r) => r.id)).not.toContain(start.staples[0].id);
});
it("Grocery Run: the first thing typed goes to its aisle", async () => {
  const a = fresh("grocery-run");
  a.set("/draft/name", "Bananas"); await a.act("quick", {});
  expect(a.rows("items")).toMatchObject([{ name: "Bananas", aisle: "Produce" }]);
});
it("Fitness: the library names no weight, best or count as yours", () => {
  const a = fresh("fitness");
  for (const l of Object.keys(REAL.fitness)) for (const r of a.rows(l)) expect([r.kg, r.pr, r.e1rm, r.prdate, r.runs, r.last, r.fav].filter(Boolean)).toEqual([]);
  expect((a.rt.data.view as { prs: Row[]; wk: Row[] }).prs).toEqual([]);
});
it("Studio: a first deal counts in the pipeline", async () => {
  const a = fresh("studio-os");
  a.set("/clients", [{ id: "c", name: "Fern", currency: "USD" }]); a.set("/draft/deal/client", "c"); a.set("/draft/deal/title", "Logo"); a.set("/draft/deal/value", 500);
  await a.act("save_deal", {});
  expect((a.rt.data.view as { s: { pipe: number } }).s.pipe).toBe(500);
});
it.each([["studio-os", "menu"], ["field-notebook", "menu"], ["quiz-streak", "questions"], ["pair-up", "boards"]])("%s: who started with it empty gets %s back: nobody could add or delete a row there", (id, list) => {
  const p = shipped(id), old = { studio: 1, nav: [], qs: [], layouts: [], [TAGGED]: true };
  expect(open(p, prepare(p, old as never)).rows(list).length).toBe(REAL[id][list]);
});
