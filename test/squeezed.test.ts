// @vitest-environment jsdom
// The rule behind R4 in test/e2e/apps.spec.ts, on line boxes given by hand (jsdom lays nothing out).
import { afterEach, expect, it, vi } from "vitest";
import { squeezed } from "./e2e/squeezed";

/** Every text is broken after `perLine` characters. */
const lay = (html: string, perLine: number) => {
  document.body.innerHTML = html;
  Range.prototype.getClientRects = function (this: Range) {
    const first = Math.floor(this.startOffset / perLine), last = Math.floor((this.endOffset - 1) / perLine);
    return Array.from({ length: last - first + 1 }, (_, i) => new DOMRect(10, 20 * (first + i), 12, 18)) as unknown as DOMRectList;
  };
  return squeezed();
};
if (!("DOMRect" in globalThis)) vi.stubGlobal("DOMRect", class { right; bottom; constructor(public left: number, public top: number, public width: number, public height: number) { this.right = left + width; this.bottom = top + height; } });
const was = Range.prototype.getClientRects;
afterEach(() => { Range.prototype.getClientRects = was; });

it("finds a date that stands one letter per line, as the Calendar's did at 360 px", () => expect(lay("<p>Wed, Dec 23</p>", 1)).toEqual(['R4 "Wed" stands on 3 lines @10,0']));
it("leaves a text alone that wraps between words, and a long word cut once", () => {
  expect(lay("<p>Wed Dec</p>", 4)).toEqual([]);
  expect(lay("<p>Intermediates</p>", 7)).toEqual([]);
});
it("leaves out what is not read as text, or is upright on purpose", () => {
  expect(lay("<style>abc</style><textarea>abc</textarea><p style='visibility:hidden'>abc</p>", 1)).toEqual([]);
});
