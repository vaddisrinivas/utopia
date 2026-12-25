// A question listed by its path alone, with only the version that lost: answering it brings that version back, and one that says what is there is none.
import { expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";

const entry = { id: "e1", name: "Walk", goal: 3 };
const habits = (rows: object[]) => ({ data: { habits: { habits: rows } } });
/** A store whose entry e1 was deleted, with one question per field, listed by path only. */
const deleted = () => {
  const s = crdt.seed(habits([entry, { id: "e2", name: "Read", goal: 1 }]));
  crdt.edit(s, habits([entry, { id: "e2", name: "Read", goal: 1 }]), habits([{ id: "e2", name: "Read", goal: 1 }]));
  for (const [k, v] of Object.entries(entry)) s.setRow("k", `q-${k}`, { a: "habits", p: `habits/habits/e1/${k}`, o: JSON.stringify(v), t: 1_800_000_000_000 });
  return s;
};
const rowsIn = (s: ReturnType<typeof deleted>) => (crdt.snapshot(s) as ReturnType<typeof habits>).data.habits.habits;

it("the fields of one deleted entry are one question, and keeping the other version brings the entry back", () => {
  const s = deleted(), open = crdt.open(s);
  expect(new Set(open.map((c) => c.row)).size).toBe(1);
  crdt.resolve(s, open.find((c) => c.cell === "name")!.id!, "other");
  expect(rowsIn(s)).toContainEqual(entry);
  expect(crdt.open(s)).toEqual([]);
});

it("keeping what is here answers all of them and leaves the entry deleted", () => {
  const s = deleted();
  crdt.resolve(s, "q-name", "keep");
  expect(rowsIn(s).map((r) => (r as { id: string }).id)).toEqual(["e2"]);
  expect(crdt.open(s)).toEqual([]);
});

it("once the entry is there again with those values, nothing is asked", () => {
  const s = deleted();
  crdt.edit(s, habits([{ id: "e2", name: "Read", goal: 1 }]), habits([entry, { id: "e2", name: "Read", goal: 1 }]));
  expect(crdt.open(s)).toEqual([]);
});

it("a part that is no longer stored leaves the question open, and nothing comes back half", () => {
  const s = deleted();
  s.delRow("k", "q-goal");
  // what the questions do hold stays readable, and the answer that would bring half an entry isn't offered
  expect(crdt.open(s).map((c) => [c.entry, c.other]).sort()).toEqual([["part", "Walk"], ["part", "e1"]]);
  expect(() => crdt.resolve(s, "q-name", "other")).toThrow(/whole/);
  expect(rowsIn(s).map((r) => (r as { id: string }).id)).toEqual(["e2"]);
  expect(crdt.open(s)).toHaveLength(2);
});

it("the answer holds on the second device and after it sends its own back, with the text still on the answered question", () => {
  const s = deleted(), other = crdt.load(s.getMergeableContent() as crdt.Content);
  expect(new Set(crdt.open(s).map((c) => c.entry))).toEqual(new Set(["whole"]));
  crdt.resolve(s, "q-name", "other");
  const send = (from: typeof s, to: typeof s) => crdt.take(to, JSON.parse(JSON.stringify({ crdt: from.getMergeableContent() })));
  send(s, other);
  send(other, s);
  for (const at of [s, other]) {
    expect(rowsIn(at)).toContainEqual(entry);
    expect(crdt.open(at)).toEqual([]);
  }
  expect(crdt.conflicts(other).find((c) => c.id === "q-name")!.other).toBe("Walk");
});
