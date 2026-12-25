// One note's database on two devices: rows added on both while text is typed above it, and the note deleted on one. Nothing is lost and nothing lands in another note.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fromSlash, make } from "@utopia/blocks/editor";
import type { Block } from "@utopia/blocks/notion";
import * as crdt from "@utopia/runtime/session/crdt";

type Note = { id: string; title: string; trashed?: boolean; children: Block[] };
type Db = { child_database: { database: { rows: { id: string }[] } } };
type Lib = { data: { notes: { pages: Note[] } } };
const rows = (n: Note | undefined) => (n?.children.find((b) => (b.type as string) === "child_database") as unknown as Db | undefined)?.child_database.database.rows ?? [];
const row = (id: string) => ({ object: "page", id, properties: {} }), names = (n: Note | undefined) => rows(n).map((r) => r.id).sort();
const other: Note = { id: "y", title: "Other", children: [make("paragraph", "other")] };
const start = (...ids: string[]): Lib => { const db = fromSlash("database", (s) => s); (db as unknown as Db).child_database.database.rows = ids.map(row); return { data: { notes: { pages: [{ id: "z", title: "Trip", children: [make("paragraph", "above"), db, make("paragraph", "below")] }, other] } } }; };
const pages = (s: ReturnType<typeof crdt.load>) => (crdt.snapshot(s) as unknown as Lib).data.notes.pages;
/** Two devices that start alike, change apart, then hear of each other. */
function meet(base: Lib, onA: (n: Note, l: Lib) => void, onB: (n: Note, l: Lib) => void) {
  const first = (crdt.wire(crdt.seed(base)) as { crdt: unknown }).crdt;
  const [A, B] = [onA, onB].map((change) => { vi.advanceTimersByTime(1000); const s = crdt.load(first as never), mine = structuredClone(base); change(mine.data.notes.pages[0], mine); crdt.edit(s, base, mine); return s; });
  for (let i = 0; i < 2; i++) { crdt.take(A, crdt.wire(B)); crdt.take(B, crdt.wire(A)); }
  expect(pages(A)).toEqual(pages(B));
  expect(pages(A).find((n) => n.id === "y")).toEqual(other);
  return { note: pages(A).find((n) => n.id === "z"), open: crdt.open(A) };
}
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_790_000_000_000 }));
afterEach(() => void vi.useRealTimers());
const typeAnd = (id: string) => (n: Note) => { n.children.unshift(make("paragraph", "typed")); rows(n).push(row(id) as never); };

it.each([[[]], [["r0"]]])("both add a row (the database holds %j), one types above it", (had: string[]) => {
  const { note, open } = meet(start(...had), (n) => void rows(n).push(row("a") as never), typeAnd("b"));
  expect(names(note)).toEqual([...had, "a", "b"].sort());
  expect(note?.children.map((b) => b.type)).toEqual(["paragraph", "paragraph", "child_database", "paragraph"]);
  if (had.length) expect(open).toEqual([]);
});
it("one moves the note to the Trash while the other adds a row: the row is in it when it comes back", () => {
  const { note } = meet(start("r0"), typeAnd("a"), (n) => void (n.trashed = true));
  expect(note?.trashed).toBe(true); expect(names(note)).toEqual(["a", "r0"]);
});
it("one deletes the note for good while the other adds a row: the row comes back with what was in it", () => {
  const { note } = meet(start("r0"), typeAnd("a"), (_n, l) => void l.data.notes.pages.shift());
  expect(names(note)).toEqual(["a", "r0"]);
});
