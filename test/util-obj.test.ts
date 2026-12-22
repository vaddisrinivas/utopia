import { describe, expect, it } from "vitest";
import { asObj, isObj } from "@utopia/util/obj";

describe("util/obj isObj", () => {
  it("accepts plain and empty objects", () => {
    expect(isObj({})).toBe(true);
    expect(isObj({ a: 1 })).toBe(true);
    expect(isObj(Object.create(null))).toBe(true);
  });
  it("rejects null, arrays and primitives", () => {
    for (const v of [null, undefined, [], [1], "x", "", 0, 1, true, false, () => 1]) expect(isObj(v)).toBe(false);
  });
});

describe("util/obj asObj", () => {
  it("returns the same object, else a fresh {}", () => {
    const o = { a: 1 };
    expect(asObj(o)).toBe(o);
    for (const v of [null, undefined, [], "s", 3]) expect(asObj(v)).toEqual({});
    expect(asObj(null)).not.toBe(asObj(null));
  });
});
