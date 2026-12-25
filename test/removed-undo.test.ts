// Removing a row offers Undo, in one place for every app: the row goes back where it was and later changes stay.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JsonObject } from "@utopia/a2ui";

let data: JsonObject = {};
const toasts: { m: string; undo?: () => void }[] = [];
vi.mock("@utopia/util/toast", () => ({ toast: (m: string, undo?: () => void) => void toasts.push({ m, undo }) }));
vi.mock("@utopia/device/device", () => ({ library: { data: () => data, save: (_: string, d: JsonObject) => void (data = d) } }));
const { offerUndo } = await import("@utopia/device/rowUndo");
const ids = (k: string) => (data[k] as { id: string }[]).map((r) => r.id);
beforeEach(() => void toasts.splice(0));

describe("undo a removed row", () => {
  const before = { books: [{ id: "a" }, { id: "b" }, { id: "c" }], notes: [{ id: "n", book: "b" }] };
  const after = { books: [{ id: "a" }, { id: "c" }], notes: [{ id: "n", book: null }] };
  it("puts the row and what went with it back, keeping what was added since", () => {
    offerUndo("x", before, after);
    data = { ...after, books: [...after.books, { id: "d" }] };
    toasts[0].undo!();
    expect(ids("books")).toEqual(["a", "b", "c", "d"]);
    expect(data.notes).toEqual(before.notes);
  });
  it("says nothing for an add, an edit, a move between lists or screen state", () => {
    offerUndo("x", before, { ...before, books: [...before.books, { id: "d" }] });
    offerUndo("x", { todo: [{ id: "a" }], done: [] }, { todo: [], done: [{ id: "a" }] });
    offerUndo("x", { view: [{ id: "a" }] }, { view: [] });
    offerUndo("x", undefined, after);
    offerUndo("x", { hand: [{ id: "a" }] }, { hand: [{ id: "z" }] }); // a list dealt afresh
    expect(toasts).toEqual([]);
  });
});
