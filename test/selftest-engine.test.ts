// Engine faults the self-test found.
import { describe, expect, it, vi } from "vitest";
import { icsLeftOut, writeIcs } from "@utopia/blocks/calendar";

let undo: (() => void) | undefined, saved: Record<string, unknown>;
let data: Record<string, unknown>;
vi.mock("@utopia/util/toast", () => ({ toast: (_: string, f: () => void) => void (undo = f) }));
vi.mock("@utopia/device/device", () => ({ library: { data: () => data, save: (_: string, d: Record<string, unknown>) => void (saved = d) } }));
const { offerUndo } = await import("@utopia/device/rowUndo");

describe("found by the self-test", () => {
  it("offers Undo when the removed row's id is also used in another list (sample rows of fitness, split-bills)", () => {
    const before = { routines: [{ id: "r4" }, { id: "r5", n: "Legs" }, { id: "r6" }], runs: [{ id: "r5", n: "Monday" }] };
    data = { routines: [{ id: "r4" }, { id: "r6" }], runs: [{ id: "r5", n: "Monday" }] };
    offerUndo("fitness", before as never, data as never);
    undo!();
    expect(saved).toEqual(before);
  });
  it("offers no Undo for a row that moved to another list", () => {
    undo = undefined;
    offerUndo("x", { todo: [{ id: "a" }], done: [] } as never, { todo: [], done: [{ id: "a" }] } as never);
    expect(undo).toBeUndefined();
  });
  it("writes no NaN date for an event with no date", () => {
    const ics = writeIcs([{ title: "x", date: "" }, { title: "y", date: "2026-03-01", except: [""] }], {});
    expect(ics).not.toContain("NaN");
    expect(ics).toContain("SUMMARY:y");
    expect(icsLeftOut(ics)).toEqual(["x"]);
  });
});
