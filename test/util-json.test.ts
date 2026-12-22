import { describe, expect, it } from "vitest";
import { canon as signCanon } from "@utopia/spec/sign";
import { canon, clone, same } from "@utopia/util/json";

const VECTORS: [unknown, string][] = [
  [{ b: 1, a: [3, { z: null, y: undefined, x: "é\n" }] }, '{"a":[3,{"x":"é\\n","z":null}],"b":1}'],
  [[undefined, () => 1, NaN], "[,,null]"],
  [{ "k\"q": { b: [], a: {} } }, '{"k\\"q":{"a":{},"b":[]}}'],
  ["s", '"s"'], [0, "0"], [null, "null"], [true, "true"],
];

describe("util/json canon (signing bytes)", () => {
  it.each(VECTORS)("canon %j", (v, out) => { expect(canon(v)).toBe(out); expect(signCanon(v)).toBe(out); });
  it("key order does not matter", () => expect(canon({ a: 1, b: 2 })).toBe(canon({ b: 2, a: 1 })));
});
describe("util/json same + clone", () => {
  it("same", () => { expect(same({ a: 1 }, { a: 1, b: undefined })).toBe(true); expect(same({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(false); expect(same(1, 2)).toBe(false); });
  it("clone is deep and drops undefined", () => { const o = { a: { b: 1 }, c: undefined }; const c = clone(o); expect(c).toEqual({ a: { b: 1 } }); expect(c.a).not.toBe(o.a); });
});

import { tryParse } from "@utopia/util/json";
import { ls, readJson, writeJson } from "@utopia/util/store";
describe("util/json tryParse + util/store", () => {
  it("tryParse falls back on missing or damaged text", () => {
    expect(tryParse('{"a":1}', {})).toEqual({ a: 1 });
    expect(tryParse(null, 7)).toBe(7); expect(tryParse(undefined, 7)).toBe(7); expect(tryParse("{x", [])).toEqual([]);
    expect(tryParse("null", 1)).toBeNull();
  });
  it("readJson/writeJson round trip on a store, fallback when missing or damaged", () => {
    const m = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(ls()).toBe(globalThis.localStorage);
    expect(readJson("k", 5)).toBe(5);
    expect(writeJson("k", { a: [1] })).toBe(true); expect(readJson("k", null)).toEqual({ a: [1] });
    m.set("k", "{bad"); expect(readJson("k", "dflt")).toBe("dflt");
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(readJson("k", 1)).toBe(1); expect(writeJson("k", 1)).toBe(false);
  });
});
