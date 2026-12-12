import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonErrorAt, parseJson } from "../packages/tools/dataLib";
import { tools as csv } from "../packages/tools/dataCsv";
import { tools as db } from "../packages/tools/dataDb";
import { tools as json } from "../packages/tools/dataJson";
import { tools as markup } from "../packages/tools/dataMarkup";
import { testTools } from "./toolHarness";

testTools([...csv, ...json, ...markup, ...db]);

describe("JSON error position without the engine's help", () => {
  afterEach(() => vi.restoreAllMocks());
  it("locates the first syntax error like V8 does", () => {
    const cases = ['{\n  "a": 1,\n}', '{"a":1', '{"a" 1}', "[1] x", '"ab\ncd"', "01", '{"a":-}', "1e", '"\\x"', '"\\u12G4"', "[1,]", "tru", "", '{"a":[1,2]}'];
    for (const t of cases) {
      let v8 = -1;
      try { JSON.parse(t); } catch (e) { const m = /position (\d+)/.exec((e as Error).message); v8 = m ? +m[1] : -2; }
      const at = jsonErrorAt(t);
      if (v8 === -1) expect(at).toBe(-1); else if (v8 >= 0) expect(at).toBe(v8); else expect(at).toBeGreaterThanOrEqual(0);
    }
    expect(jsonErrorAt("[1,]")).toBe(3);
    expect(jsonErrorAt("tru")).toBe(3);
  });
  it("keeps line and column when the message has no position (JavaScriptCore)", () => {
    const real = JSON.parse;
    vi.spyOn(JSON, "parse").mockImplementation((t: string) => { try { return real(t); } catch { throw new SyntaxError("JSON Parse error: Expected '}'"); } });
    expect(() => parseJson('{\n  "a": 1,\n}')).toThrow("Invalid JSON at line 3, column 1: JSON Parse error: Expected '}'");
    expect(() => parseJson('[\n 1,\n 2 x]')).toThrow("Invalid JSON at line 3, column 4: JSON Parse error: Expected '}'");
  });
});
