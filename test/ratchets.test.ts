// Baseline ratchets: each pattern's count may only fall. Up = use the one mechanism; down = lower the baseline so it stays tight.
// Same git-ls-files walker idea as boundaries.test.ts; no new dependency. Print live counts: RATCHETS_PRINT=1.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ratchets from "./ratchets.json";

type Ratchet = { pattern: string; scope: string[]; excludes: string[]; count: number; why: string };
const entries = Object.entries(ratchets).filter(([k]) => !k.startsWith("_")) as [string, Ratchet][];
// product source only: no tests, generated files, fixtures, apps, games build output, vendored code
const skip = /(^|\/)(test|tests|__tests__|fixtures?|node_modules|dist|build)\/|\.(test|spec|gen)\.|\.gen\.|\.d\.ts$/;
const all = execFileSync("git", ["ls-files", "src", "packages"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter((f) => /\.(ts|tsx|mts)$/.test(f) && !skip.test(f));
const text = new Map(all.map((f) => [f, readFileSync(f, "utf8")]));

const measure = (r: Ratchet) => {
  const re = new RegExp(r.pattern);
  const ex = r.excludes.map((e) => new RegExp(e));
  let n = 0;
  for (const f of all) {
    if (!r.scope.some((s) => f.startsWith(`${s}/`)) || ex.some((e) => e.test(f))) continue;
    for (const line of text.get(f)!.split("\n")) if (re.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) n++;
  }
  return n;
};

describe("ratchets", () => {
  if (process.env.RATCHETS_PRINT) it("prints", () => { console.log(JSON.stringify(Object.fromEntries(entries.map(([k, r]) => [k, measure(r)])))); });
  for (const [name, r] of entries) {
    it(`${name}: ${r.why}`, () => {
      const now = measure(r);
      if (now > r.count) throw new Error(`${name} went up (${r.count} -> ${now}): use the one mechanism: ${r.why}`);
      if (now < r.count) throw new Error(`${name} went down (${r.count} -> ${now}): lower the baseline in test/ratchets.json`);
    });
  }
});
