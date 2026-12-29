// A new device opened an app before it joined: the starting lists nobody touched there (My Day's projects, Grocery's staples) must not stand beside the person's own.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { fresh } from "./env";
import { startData } from "@utopia/runtime/demoData";
import { initialData, parsePackage } from "@utopia/runtime/package";
import * as crdt from "@utopia/runtime/session/crdt";

const { library } = await import("@utopia/device/device");
const { unfinished } = await import("@utopia/sync/applock");
library.syncSoon = (() => undefined) as never;
type Row = Record<string, unknown>;
const app = (id: string) => { const p = parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))); (p.utopia as unknown as Row)["x-utopia-real"] = [LIST[id]]; p.utopia.sample = (p.utopia.sample ?? []).filter((x) => x !== LIST[id]); return p; };
const LIST: Record<string, string> = { "my-day": "projects", "grocery-run": "staples" };
const start = (id: string) => initialData(app(id))[LIST[id]] as Row[], here = (id: string) => library.data(id)![LIST[id]] as Row[];
/** The person's other devices: their library as a store of its own. */
const others = (data: Record<string, unknown>) => { const id = localStorage.getItem("utopia:deviceId"); crdt.identify("the-other-one", "Phone"); const s = crdt.seed({ data: {} }); crdt.edit(s, { data: { x: { a: 1 } } }, { data: { x: { a: 1 }, ...data } }, () => Date.now() - 5000); const w = JSON.parse(JSON.stringify(crdt.wire(s))); if (id) crdt.identify(id, "New"); return w; };
beforeEach(() => { fresh(); vi.restoreAllMocks(); for (const id of Object.keys(LIST)) { library.install(app(id)); library.save(id, startData(app(id))); } });

it.each(Object.keys(LIST))("%s: the person's own rows stay as they are, with no starting ones beside them", (id) => {
  const mine = [{ ...start(id)[0], id: "own1", name: "Work", aisle: "Bakery" }];
  const sent = library.nearWire(); // what this device sends first has none either: the others would get them
  const s = crdt.load(); crdt.take(s, sent);
  expect((crdt.snapshot(s) as { data: Record<string, Row> }).data[id][LIST[id]]).toBeUndefined();
  library.nearTake(others({ [id]: { ...startData(app(id)), [LIST[id]]: mine } }));
  expect(here(id)).toEqual(mine);
});
it("the person changed one that has the same id: theirs is kept", () => {
  const mine = start("grocery-run").map((r, i) => (i ? r : { ...r, name: "Oat milk" }));
  library.nearTake(others({ "grocery-run": { ...startData(app("grocery-run")), staples: mine } }));
  expect(here("grocery-run")).toEqual(mine);
  expect(library.conflicts()).toEqual([]);
});
it("nobody has the app yet: the starting lists are still here, also after the next rounds, and go to the others", () => {
  library.nearTake(others({}));
  expect(here("my-day")).toEqual(start("my-day"));
  const s = crdt.load(); crdt.take(s, library.nearWire());
  expect((crdt.snapshot(s) as { data: Record<string, Row> }).data["my-day"].projects).toEqual(start("my-day"));
  library.nearTake(others({}));
  expect(here("my-day")).toEqual(start("my-day"));
});
it("a list somebody here added to goes along whole", () => {
  const more = [...start("my-day"), { ...start("my-day")[0], id: "n1", name: "Garden" }];
  library.save("my-day", { ...startData(app("my-day")), projects: more as never });
  library.nearTake(others({ "my-day": { ...startData(app("my-day")), projects: [{ ...start("my-day")[0], id: "own1", name: "Boat" }] } }));
  expect(here("my-day").map((r) => r.id)).toEqual(expect.arrayContaining(["own1", "n1"]));
});
it("a starting row changed while the first round was out is kept whole", () => {
  library.nearWire();
  library.save("my-day", { ...startData(app("my-day")), projects: start("my-day").map((r, i) => (i ? r : { ...r, name: "Job" })) as never });
  library.nearTake(others({}));
  expect(here("my-day")[0]).toEqual({ ...start("my-day")[0], name: "Job" });
  expect(here("my-day")).toHaveLength(start("my-day").length);
});
// Every phone that started before the starting lists came has them empty: an entry made here must keep the list it is in.
it.each([["my-day", "tasks", { id: "mine", title: "Pay rent", list: "Work" }, "projects", "name", "Work"], ["planner-event-calendar", "events", { id: "mine", title: "Dentist", date: "2026-12-29", kind: "1" }, "calendars", "value", "1"]])("%s: an entry made here before joining keeps the list it is in, also when the others have none", (id, list, row, of, key, want) => {
  const p = parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))), s = startData(p) as Record<string, unknown>;
  library.install(p);
  library.save(id, { ...s, [list]: [row] } as never);
  library.nearTake(others({ [id]: { ...s, [of]: [] } }));
  const d = library.data(id) as Record<string, Row[]>;
  expect(d[list]).toMatchObject([row]);
  expect(d[of].map((r) => r[key])).toContain(want);
});
const cutLock = () => {
  library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));
  library.save("habits", { habits: [{ id: "a", name: "Secret" }] } as never);
  localStorage.setItem("utopia:locks", JSON.stringify({ habits: { id: "gone", at: Date.now(), wrap: "x", salt: "x" } }));
  expect(unfinished("habits")).toBe(true);
};
// An app whose lock was cut off makes the first round keep its store before any answer: the next tries are still first rounds.
it.each([[1], [2], [3]])("beside an app whose lock was cut off, asked %i times before the first answer: no starting rows go out, and what nobody has stays", (times) => {
  cutLock();
  for (let i = 1; i < times; i++) library.nearWire(); // no answer came
  const s = crdt.load(); crdt.take(s, library.nearWire());
  expect.soft((crdt.snapshot(s) as { data: Record<string, Row> }).data["grocery-run"]?.staples).toBeUndefined();
  const mine = [{ ...start("grocery-run")[0], name: "Oat milk" }, { ...start("grocery-run")[0], id: "own1", name: "Mine" }];
  library.nearTake(others({ "grocery-run": { ...startData(app("grocery-run")), staples: mine } }));
  expect.soft(here("grocery-run")).toEqual(mine);
  expect(here("my-day")).toEqual(start("my-day"));
  expect(localStorage.getItem("utopia:data:habits")).toContain("Secret"); // read past the lock: its own text is still on this device
});
it("beside such an app, a starting row taken away, sent without an answer and put back is still here", () => {
  cutLock();
  const as = (projects: Row[]) => library.save("my-day", { ...startData(app("my-day")), projects: projects as never });
  as(start("my-day").slice(1)); library.nearWire();
  as(start("my-day")); library.nearWire();
  library.nearTake(others({}));
  expect(here("my-day").map((r) => r.id).sort()).toEqual(start("my-day").map((r) => r.id).sort());
});
