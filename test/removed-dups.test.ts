import { expect, it } from "vitest";
import { withRemoved } from "@utopia/device/rowUndo";

it("Undo puts back a row whose id another row repeats", () => {
  const two = [{ id: "a", n: "one" }, { id: "a", n: "two" }], one = [two[1]];
  expect(withRemoved({ l: one }, { l: two }, { l: one }).l).toEqual(two);
  const edited = [{ id: "a", n: "edited" }];
  expect(withRemoved({ l: edited }, { l: two }, { l: one }).l).toEqual([...edited, two[0]]);
});
