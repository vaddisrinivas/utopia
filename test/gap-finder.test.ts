// @no-shell
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error tsx-only script path (a .mts import)
import { Rivals, classify, rank } from "../scripts/gap-finder.mts";

const caps = { providers: [{ name: "voice" }], ops: [{ name: "fetch.page" }, { name: "scan.qr" }] };
const known = [{ id: "vision-ask", fill: { size: "S" } }];
const rv = (rival: string, ...f: [string, string][]) => ({ rival, source: "https://example.com", features: f.map(([feature, need]) => ({ feature, need })) });

describe("gap finder", () => {
  it("classifies by provider, op prefix, known list, blank", () => {
    expect(classify("voice", caps, known)).toBe("covered");
    expect(classify("fetch", caps, known)).toBe("covered");
    expect(classify("vision-ask", caps, known)).toBe("known-gap");
    expect(classify("hologram", caps, known)).toBe("new-gap");
    expect(classify("", caps, known)).toBe("unknown");
  });
  it("ranks by distinct rivals, drops covered, keeps blanks apart", () => {
    const g = rank([rv("A", ["x", "vision-ask"], ["y", "scan"]), rv("B", ["x2", "vision-ask"], ["z", "hologram"], ["q", ""]), rv("C", ["z", "hologram"], ["q", ""])], caps, known);
    expect(g.map((x) => [x.need, x.rivals.length])).toEqual([["hologram", 2], ["vision-ask", 2], ["", 1], ["", 1]]);
    expect(g[1].size).toBe("S");
  });
  it("committed rival data is valid, >=20 rivals, each cited", () => {
    const r = Rivals.parse(JSON.parse(readFileSync("eval/gaps/rivals.json", "utf8")));
    expect(r.length).toBeGreaterThanOrEqual(20);
  });
});
