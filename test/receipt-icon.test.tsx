// @vitest-environment jsdom
// Client Clock, Clients & Jobs and Club Dues showed a white square: the set's "receipt" is one filled block.
import { expect, it } from "vitest";
import { glyph } from "@utopia/ui/glyph";

it("a receipt is drawn with its lines, and other names as they are", () => {
  expect([glyph("receipt").props.name, glyph("receipt-outline").props.name, glyph("home").props.name]).toEqual(["receipt-text-outline", "receipt-outline", "home"]);
});
