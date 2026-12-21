// Shared data types: a registry of common shapes (task, event, contact, note, place) a list names, so any producer and
// consumer of a type interoperate without a private agreement.
import { describe, expect, it } from "vitest";
import { acceptsOf, lint, shapeOf, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check } from "./support/v1";
import { TYPES, TYPE_IDS, sharedOfType, typeAccepts, typeOfList, typeShape } from "@utopia/blocks/types";

type Row = Record<string, unknown>;
const make = (dataModel: Row, utopia: Row = {}): UtopiaPackage =>
  ({ name: "F", description: "", utopia: { v: 1, id: "f", ...utopia }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as unknown as UtopiaPackage;

describe("the type registry (data, not code)", () => {
  it("ships the five shapes with field maps and share roles", () => {
    expect(TYPE_IDS.sort()).toEqual(["contact", "event", "note", "place", "task"]);
    expect(typeShape("task")).toEqual({ title: "text", notes: "longtext", done: "bool", due: "date", priority: "choice" });
    expect(typeAccepts("task")).toEqual({ text: "title", date: "due" });
    expect(TYPES.event.fields.start).toBe("date");
    expect([typeShape("nope"), typeShape(undefined), typeAccepts("note" + "x")]).toEqual([undefined, undefined, undefined]);
    // every shape's accepts names real fields of that shape, using only the four roles
    for (const t of Object.values(TYPES)) for (const [r, f] of Object.entries(t.accepts ?? {})) {
      expect(["text", "url", "file", "date"]).toContain(r);
      expect(Object.keys(t.fields)).toContain(f);
    }
  });
});

describe("a list declares a type", () => {
  it("shapeOf fills the shape from the type, with lists fields laid over it", () => {
    expect(shapeOf(make({ items: [] }, { types: { items: "task" } }), "items")).toEqual(typeShape("task"));
    // an app may extend and override: adds `tags`, retypes `priority`
    expect(shapeOf(make({ items: [] }, { types: { items: "task" }, lists: { items: { tags: "choice", priority: "number" } } }), "items"))
      .toEqual({ title: "text", notes: "longtext", done: "bool", due: "date", priority: "number", tags: "choice" });
    // no type: unchanged (declared lists, else inferred from the first item)
    expect(shapeOf(make({ items: [] }, { lists: { items: { a: "text" } } }), "items")).toEqual({ a: "text" });
    expect(shapeOf(make({ items: [{ id: "1", name: "x", n: 2 }] }), "items")).toEqual({ name: "text", n: "number" });
  });

  it("acceptsOf inherits the type's roles, and the list's own roles override them", () => {
    expect(acceptsOf(make({ items: [] }, { types: { items: "task" } }), "items")).toEqual({ text: "title", date: "due" });
    expect(acceptsOf(make({ evts: [] }, { types: { evts: "event" } }), "evts")).toEqual({ text: "title", date: "start" });
    expect(acceptsOf(make({ items: [] }, { types: { items: "task" }, accepts: { items: { text: "notes" } } }), "items")).toEqual({ text: "notes" });
    expect(acceptsOf(make({ items: [] }, {}), "items")).toBeUndefined();
  });

  it("typeOfList reads a known type only; sharedOfType finds every producer without naming it", () => {
    const todo = make({ items: [] }, { id: "todo", shares: ["items"], types: { items: "task" } });
    const planner = make({ todos: [] }, { id: "planner", shares: ["todos"], types: { todos: "task" } });
    const cal = make({ evts: [] }, { id: "cal", shares: ["evts"], types: { evts: "event" } });
    const privateTasks = make({ items: [] }, { id: "secret", types: { items: "task" } }); // typed but not shared
    expect(typeOfList(todo, "items")).toBe("task");
    expect(typeOfList(make({ items: [] }, { types: { items: "whatever" } }), "items")).toBeUndefined();
    expect(sharedOfType([todo, planner, cal, privateTasks], "task")).toEqual([{ app: "todo", key: "items" }, { app: "planner", key: "todos" }]);
    expect(sharedOfType([todo, cal], "event")).toEqual([{ app: "cal", key: "evts" }]);
  });
});

describe("validation", () => {
  it("lints clean for a known type on a real list; warns otherwise, never an install error", () => {
    expect(lint(make({ items: [{ id: "1", title: "a", done: false }] }, { types: { items: "task" }, sample: ["items"] }))).toEqual([]);
    const bad = make({ items: [] }, { types: { items: "tsk", itemz: "task" } });
    expect(lint(bad)).toEqual([
      'types items: unknown type "tsk"; did you mean task?',
      'types itemz: no list "itemz" in lists or the starting data; did you mean items?',
    ]);
    expect(check(bad)).toEqual([]); // unknown/misplaced type never blocks install
    expect(lint(make({ items: [] }, { types: ["task"] }))).toEqual(['types: must look like {"<list key>": "<type name>"}']);
  });
});
