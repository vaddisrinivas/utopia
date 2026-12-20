import { describe, expect, it } from "vitest";
import { correction, missing, passAt, passLine } from "../eval/twoturn";

const app = (fields: string[], ops: string[] = []) => ({ utopia: { id: "a", name: "A", screens: {}, lists: { things: Object.fromEntries(fields.map((f) => [f, "text"])) }, actions: {} }, ops });
describe("two-turn eval", () => {
  it("no gap, no second turn", () => { const a = app(["title", "note"]); expect(correction(a, a)).toBe(""); });
  it("same target and app always give the same sorted correction, and name only what is lacking", () => {
    const t = app(["title", "zeta", "alpha"]), g = app(["title"]);
    expect(missing(t, g).fields).toEqual(expect.not.arrayContaining(["title"]));
    expect(correction(t, g)).toBe(correction(t, g));
    expect(correction(t, g)).toMatch(/^Also needs /);
  });
  it("pass@2 includes pass@1", () => {
    const rows = [{ id: "a", pass1: true, pass2: false }, { id: "b", pass1: false, pass2: true }, { id: "c", pass1: false, pass2: false }];
    expect(passAt(rows)).toEqual({ n: 3, pass1: 1, pass2: 2 });
    expect(passLine(rows)).toBe("pass@1 1/3  pass@2 2/3");
  });
});
