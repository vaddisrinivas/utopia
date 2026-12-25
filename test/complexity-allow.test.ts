// The complexity ratchet (scripts/lint-complexity.cjs): the list of functions over 15 can only shrink.
import { existsSync, readFileSync } from "node:fs";
import { type ESLint, Linter } from "eslint";
import { describe, expect, it } from "vitest";
import plugin from "../scripts/lint-complexity.cjs";

const allow = JSON.parse(readFileSync("scripts/complexity-allow.json", "utf8")) as Record<string, string[]>;
const branches = (name: string, n: number) => `function ${name}(a) {${"if (a) return 1;".repeat(n - 1)}}`; // n paths
const say = (code: string, listed: string[] = []) =>
  new Linter().verify(code, [{ files: ["**/*.js"], plugins: { utopia: plugin as ESLint.Plugin }, rules: { "utopia/max": ["error", { allow: { "x.js": listed } }] } }], { filename: "x.js" }).map((m) => m.message);

describe("the complexity ratchet", () => {
  it("lets 15 paths through and stops 16", () => {
    expect(say(branches("f", 15))).toEqual([]);
    expect(say(branches("f", 16))).toEqual([expect.stringContaining("'f' is 16, over 15")]);
  });
  it("holds a listed function at its number", () => {
    expect(say(branches("f", 20), ["f 20"])).toEqual([]);
    expect(say(branches("f", 21), ["f 20"])).toEqual([expect.stringContaining("rose from 20 to 21")]);
    expect(say(branches("f", 19), ["f 20"])).toEqual([expect.stringContaining("lower its entry")]);
  });
  it("wants an entry gone once its function is simple or missing", () => {
    expect(say(branches("f", 3), ["f 20"])).toEqual([expect.stringContaining("remove its entry")]);
    expect(say("", ["gone 20"])).toEqual([expect.stringContaining("remove its entry")]);
  });
  it("names a callback after what holds it, and counts two of a name apart", () => {
    const inner = `const outer = () => [1].map((a) => {${"if (a) return 1;".repeat(16)}});`;
    expect(say(inner, ["outer>anon 17"])).toEqual([]);
    expect(say(`{${branches("f", 18)}}{${branches("f", 16)}}`, ["f 18"])).toEqual([expect.stringContaining("'f' is 16")]);
  });
  // The list itself: no new names, no bigger numbers. Lower these two figures when entries go; never raise them.
  it("only shrinks", () => {
    const all = Object.entries(allow).flatMap(([file, es]) => es.map((e) => ({ file, n: Number(e.slice(e.lastIndexOf(" ") + 1)) })));
    expect(all.length).toBeLessThanOrEqual(387);
    expect(all.reduce((a, e) => a + e.n, 0)).toBeLessThanOrEqual(9555);
    expect(Object.keys(allow).filter((f) => !existsSync(f))).toEqual([]);
  });
});
