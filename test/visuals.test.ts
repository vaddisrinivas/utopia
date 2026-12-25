// @no-shell
// No app loses a chart, picture, map or board again (PROOF-N1). After adding one: npx tsx scripts/visuals.mts --write.
// An app that drops one on purpose gets an entry in test/visuals.except.json: "<id>": "<why the new screen is better>".
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { lost, still, visuals } from "../scripts/visuals.mts";

describe("what apps show", () => {
  it("every app still shows the data it showed", () => expect(lost()).toEqual([]));
  it("one more filter chip or an amount instead of a count is no loss; another list, field or a chart without its amount is", () => {
    expect(still("games+ui/f/0+ui/q+ui/sort", "games+ui/f/0+ui/open/0+ui/q")).toBe(true); expect(still("tasks:date:", "tasks:date:hours")).toBe(true); expect(still("by+entries::hours", "by+entries::hours+id::hours")).toBe(true);
    expect(still("books+ui/q", "games+ui/q")).toBe(false); expect(still("tasks:date:", "tasks::tank")).toBe(false); expect(still("tasks:date:hours", "tasks:date:")).toBe(false); expect(still("tasks:date:", "tasks")).toBe(false);
  });
  it("counts only what a screen draws", () => {
    const app = { messages: [{ createSurface: { surfaceId: "home", components: [{ id: "root", component: "Column", children: ["a"] }, { id: "a", component: "Plot", data: { "@path": "/x" } }, { id: "b", component: "Image", url: "u" }] } }] };
    expect(visuals(app).map((v: { id: string }) => v.id)).toEqual(["a"]);
  });
});
