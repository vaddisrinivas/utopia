// The parts of the Home, Tasks and Notes families, used as a person would: what is due, whose turn it is, who we wait for, a look back at the week.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { check } from "@utopia/runtime/package";
import { loadPart } from "@utopia/ai/family";
import { readFileSync } from "node:fs";
import { useCatalog, type Variant } from "../scripts/lib/familygen.mjs";
import { make, open, shipped } from "./support/families";

const J = (f: string) => JSON.parse(readFileSync(f, "utf8"));
useCatalog({ part: (id) => J(`catalog/parts/${id}.json`), template: (f) => J(`catalog/families/${f}.template.json`) });
beforeEach(() => void vi.useFakeTimers({ now: new Date("2026-12-23T10:00"), toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

const app = (family: string, more: Partial<Variant> = {}): Variant => ({
  family, id: "t-app", name: "Test", icon: "home", color: "#446688", desc: "For a test.", item: "job", items: "jobs", seed: [],
  fields: [{ key: "name", label: "Name", type: "text" }, { key: "who", label: "Who", type: "text" }, { key: "due", label: "Due", type: "date" }, { key: "repeat", label: "Repeat", type: "choice", options: ["Never", "Daily", "Weekly", "Monthly"] }, { key: "done", label: "Done", type: "bool" }], ...more });
const job = (id: string, due: string, more: object = {}) => ({ id, name: id, who: "", due, repeat: "Never", done: false, ...more });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

it("every part these families add makes a valid app", () => {
  for (const family of ["home", "tasks"]) expect(check(make(app(family, { with: ["rota", "headsup", "waiting"] })), false, true), family).toEqual([]);
  expect(check(make(app("notes")), false, true)).toEqual([]);
});

it("today: late and due now, the week ahead and what has no date; finished ones are nowhere, not in the countdown either", () => {
  const a = open(make(app("home")), { jobs: [job("over", "2026-12-23", { done: true }), job("late", "2026-12-20"), job("now", "2026-12-23"), job("soon", "2026-12-30"), job("far", "2027-02-01"), job("blank", ""), job("early", "2026-12-24", { done: true })] });
  expect([ids(a.rows("view/due")), ids(a.rows("view/ahead")), ids(a.rows("view/undated"))]).toEqual([["late", "now"], ["soon"], ["blank"]]);
  expect([a.at("view/s/due"), a.at("view/s/late")]).toEqual([2, 1]);
  expect(ids(a.rows("view/next"))).toEqual(["now"]);
  expect(a.rt.failures).toEqual([]);
});

it("turns: a ticked repeating job goes to the next person, round and round; a name that left is passed over", async () => {
  const a = open(make(app("tasks", { with: ["rota"] })), { jobs: [job("bins", "2026-12-23", { who: "Ada", repeat: "Weekly" }), job("once", "2026-12-23", { who: "Ada" })], people: [] });
  for (const n of ["Ada", "Bo", "Cy"]) { await a.set("/ui/person", n); await a.act("person_add"); vi.advanceTimersByTime(1000); }
  const turns = [];
  for (let i = 0; i < 4; i++) { const at = a.rows("jobs").find((r) => r.name === "bins" && !r.done)!; turns.push([at.who, at.due]); await a.act("toggle", { id: at.id, v: false }); }
  expect(turns).toEqual([["Ada", "2026-12-23"], ["Bo", "2026-12-30"], ["Cy", "2027-01-06"], ["Ada", "2027-01-13"]]);
  expect(a.said.at(-1)).toBe("Next: Bo, Wed, Jan 20");
  await a.act("person_del", { id: a.rows("view/people")[1].id });
  await a.act("toggle", { id: a.rows("jobs")[0].id, v: false });
  expect(a.rows("jobs")[0]).toMatchObject({ who: "Ada", due: "2027-01-27" }); // Bo left: from the start again
  await a.act("toggle", { id: "once", v: false });
  expect(a.rows("jobs").filter((r) => r.name === "once")).toMatchObject([{ who: "Ada", done: true }]);
  expect(a.rt.failures).toEqual([]);
});

it("two people tick the same job at the same time: one next job on both, not two", async () => {
  const pkg = make(app("tasks", { with: ["rota"] })), start = { jobs: [job("bins", "2026-12-23", { who: "Ada", repeat: "Weekly" }), job("mop", "2026-12-23", { who: "Bo", repeat: "Daily" })], people: [{ id: "a", name: "Ada", turn: "1" }, { id: "b", name: "Bo", turn: "2" }] };
  const base = { data: { t: start } }, stores = [crdt.load(), crdt.load()];
  crdt.edit(stores[0], {}, base); crdt.take(stores[1], crdt.own(stores[0]) as never);
  for (const [i, s] of stores.entries()) {
    const a = open(pkg, structuredClone(start));
    await a.act("toggle", { id: "bins", v: false });
    if (i) await a.act("toggle", { id: "mop", v: false });
    crdt.edit(s, base, { data: { t: { jobs: a.rows("jobs"), people: a.rows("people") } } } as never);
  }
  const [one, two] = stores.map((s) => crdt.own(s));
  crdt.take(stores[0], two as never); crdt.take(stores[1], one as never);
  for (const s of stores) {
    const rows = (crdt.snapshot(s) as { data: { t: { jobs: Record<string, unknown>[] } } }).data.t.jobs;
    expect(rows.map((r) => [r.name, r.who, r.due, r.done]).sort()).toEqual([["bins", "Ada", "2026-12-23", true], ["bins", "Bo", "2026-12-30", false], ["mop", "Ada", "2026-12-24", false], ["mop", "Bo", "2026-12-23", true]]);
  }
});

it("a next job that was deleted comes back when the job is ticked again", async () => {
  const pkg = make(app("tasks")), s = crdt.load(), a = open(pkg, { jobs: [job("bins", "2026-12-23", { repeat: "Weekly" })] });
  let was = {};
  const keep = () => { const now = { data: { t: { jobs: structuredClone(a.rows("jobs")) } } }; crdt.edit(s, was as never, now as never); was = now; };
  keep(); await a.act("toggle", { id: "bins", v: false }); keep();
  await a.act("delete_row", { id: a.rows("jobs")[0].id }); keep();
  await a.act("toggle", { id: "bins", v: true }); keep(); await a.act("toggle", { id: "bins", v: false }); keep();
  expect((crdt.snapshot(s) as typeof was & { data: { t: { jobs: { due: string }[] } } }).data.t.jobs.map((r) => r.due).sort()).toEqual(["2026-12-23", "2026-12-30"]);
});

it("keeps the day a job was finished, also when it is ticked in the form, and lets it go when it is opened again", async () => {
  const a = open(make(app("home")), { jobs: [job("a", "2026-12-23", { repeat: "Weekly" }), job("b", "2026-12-23")] });
  await a.act("toggle", { id: "a", v: false });
  expect(a.rows("jobs").map((r) => [r.name, r.done, r.done_at ?? ""])).toEqual([["a", false, ""], ["a", true, "2026-12-23"], ["b", false, ""]]);
  await a.act("edit", { id: "b" }); await a.set("/draft/done", true); await a.act("save");
  expect(ids(a.rows("view/finished"))).toEqual(["a", "b"]);
  await a.act("toggle", { id: "b", v: true });
  expect(a.rows("jobs").find((r) => r.id === "b")).toMatchObject({ done: false, done_at: "" });
  expect(a.rt.failures).toEqual([]);
});

it("waiting for someone: who and since when, asked again with one tap", async () => {
  const a = open(make(app("tasks", { with: ["waiting"] })), { jobs: [job("x", "2026-12-23", { waiting: "Bo", asked: "2026-12-10" }), job("y", "")] });
  await a.act("new"); await a.set("/draft/name", "Contract"); await a.set("/draft/waiting", "Cy"); await a.act("save");
  expect(a.rows("view/waiting").map((r) => [r.name, r.waiting, r.asked])).toEqual([["x", "Bo", "2026-12-10"], ["Contract", "Cy", "2026-12-23"]]);
  await a.act("ask_again", { id: "x", what: "x", who: "Bo" });
  expect(a.native).toContainEqual(["share", "Hi Bo, how is this going: x?"]);
  expect(a.rows("jobs").find((r) => r.id === "x")!.asked).toBe("2026-12-23");
  await a.act("toggle", { id: "x", v: false });
  expect(a.rows("view/waiting").map((r) => r.name)).toEqual(["Contract"]);
});

it("a look back at the week: done in seven days, late, without a date, and the day of the last look", async () => {
  const a = open(make(app("tasks")), { jobs: [job("old", "2026-12-01", { done: true, done_at: "2026-12-10" }), job("new", "2026-12-20", { done: true, done_at: "2026-12-21" }), job("before", "2026-12-20", { done: true }), job("late", "2026-12-01"), job("blank", "")] });
  expect([ids(a.rows("view/week_done")), ids(a.rows("view/late")), a.at("view/s/undated")]).toEqual([["new"], ["late"], 1]);
  await a.act("week_ok");
  expect(a.at("reviewed")).toBe("2026-12-23");
});

it("a warranty reminds two weeks before its last day, not when that is over", async () => {
  const a = open(make(app("home", { with: ["headsup"] })), { jobs: [] });
  for (const [name, due] of [["Fridge", "2027-02-20"], ["Kettle", "2026-12-28"]]) { await a.act("new"); await a.set("/draft/name", name); await a.set("/draft/due", due); await a.set("/draft/early", true); await a.act("save"); }
  expect(a.native.filter(([k]) => k === "notify").map(([, x]) => x)).toEqual([{ id: "t-app-early-Fridge", title: "Test: Fridge", body: "Due: Sat, Feb 20", at: "2027-02-06" }]);
  expect(a.rows("jobs").map((r) => r.early)).toEqual([true, true]);
});

it("a note kept at the top stays there and in its place in the list", () => {
  const a = open(make(app("notes", { fields: [{ key: "title", label: "Title", type: "text" }, { key: "body", label: "Text", type: "longtext" }] })), { jobs: [{ id: "a", title: "A", body: "" }, { id: "b", title: "B", body: "", pinned: true }] });
  expect([ids(a.rows("view/pinned")), ids(a.rows("view/list"))]).toEqual([["b"], ["a", "b"]]);
  expect(loadPart("pin").top).toHaveLength(1);
});

it("a reminder goes when the job is done, comes back when it is opened again, and moves along to the next one", async () => {
  const a = open(make(app("home")), { jobs: [job("filter", "2027-01-31", { repeat: "Monthly", remind: true }), job("call", "2027-01-05", { remind: true }), job("quiet", "2027-01-05")] });
  const rang = () => a.native.filter(([k]) => k === "notify").map(([, x]) => x as { id?: string; at?: string; cancel?: string }).map((x) => x.cancel ?? `${x.id} ${x.at}`);
  for (const id of ["call", "quiet"]) await a.act("toggle", { id, v: false });
  await a.act("toggle", { id: "call", v: true });
  await a.act("toggle", { id: "filter", v: false });
  expect(rang()).toEqual(["t-app-call", "t-app-call 2027-01-05", "t-app-filter 2027-02-28"]);
  expect(a.rows("jobs")[0]).toMatchObject({ name: "filter", due: "2027-02-28", remind: true, done: false });
  expect(a.rt.failures).toEqual([]);
});

it("in the shipped apps: servicing comes round every N months with one reminder at a time, and the cleaning goes to the next person", async () => {
  const log = open(shipped("maintenance-log"), { tasks: [] }), rang = () => log.native.filter(([k]) => k === "notify").map(([, x]) => x as { id?: string; at?: string; cancel?: string }).map((x) => x.cancel ?? `${x.id} ${x.at}`);
  await log.act("new");
  for (const [k, v] of Object.entries({ task: "Boiler", every: 6, next: "2027-01-31", remind: true })) await log.set(`/draft/${k}`, v);
  await log.act("save");
  for (let i = 0; i < 2; i++) { vi.advanceTimersByTime(1000); await log.act("toggle", { id: log.rows("tasks").find((r) => !r.done)!.id, v: false }); }
  expect(log.rows("tasks").map((r) => [r.next, r.done, r.remind])).toEqual([["2028-01-31", false, true], ["2027-07-31", true, true], ["2027-01-31", true, true]]);
  expect(rang()).toEqual(["2027-01-31", "2027-07-31", "2028-01-31"].map((d) => `maintenance-log-Boiler ${d}`)); // one name: each takes the place of the one before
  const rota = open(shipped("cleaning-rota"), { chores: [{ id: "a", chore: "Mop", freq: "Weekly", who: "Ada", date: "2026-12-23", done: false }], people: [{ id: "p", name: "Ada", turn: "1" }, { id: "q", name: "Bo", turn: "2" }] });
  await rota.act("toggle", { id: "a", v: false });
  expect(rota.rows("chores").map((r) => [r.who, r.date, r.done])).toEqual([["Bo", "2026-12-30", false], ["Ada", "2026-12-23", true]]);
  expect([...log.rt.failures, ...rota.rt.failures]).toEqual([]);
});
