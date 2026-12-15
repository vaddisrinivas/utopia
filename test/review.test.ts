// Catalog review (H087) and the index transparency log (H088).
import { readFileSync } from "node:fs";
import { appFiles } from "../scripts/lib/catalog";
import { describe, expect, it } from "vitest";
import { parseV1 as parsePackage } from "./support/v1";
import { v1to2 } from "../packages/spec/src/v1to2";
import { MAX_BYTES, reviewApp, signedOff } from "../packages/runtime/review";
import { append, brokenAt, inLog } from "../packages/sync/transparency";

const app = (over: object = {}) => parsePackage({ name: "T", description: "d", utopia: { v: 1, id: "t", ...over }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "hi" }] } }] });

describe("catalog review", () => {
  it("every app in apps/ passes with no errors", () => {
    for (const f of appFiles()) {
      const r = reviewApp(JSON.parse(readFileSync(f, "utf8")), readFileSync(f).length);
      expect(r.errors, f).toEqual([]);
    }
  });
  it("blocks an oversize file, a bad id; warns on; warns on an unused permission", () => {
    expect(reviewApp(v1to2(app()), 100)).toEqual({ errors: [], warnings: [] });
    expect(reviewApp(v1to2(app()), MAX_BYTES + 1).errors[0]).toMatch(/limit/);
    expect(() => app({ permissions: ["web"], hosts: ["localhost"] })).toThrow(/hostname/); // a local host never gets that far: check() refuses it
    expect(reviewApp(v1to2(app({ permissions: ["camera"] })), 1).warnings.join()).toMatch(/camera/);
  });
  it("a sign-off holds only for the revision reviewed", () => {
    const p = app({ rev: "aaa" });
    expect(signedOff(p, { t: { rev: "aaa", by: "m", at: "2026-12-12" } })?.by).toBe("m");
    expect(signedOff(p, { t: { rev: "bbb", by: "m", at: "2026-12-12" } })).toBeUndefined();
  });
});

describe("transparency log", () => {
  const a = { name: "i", apps: [1] }, b = { name: "i", apps: [1, 2] };
  it("chains entries, ignores a repeat, finds a listed index", () => {
    const l1 = append("", a, 1), l2 = append(l1, b, 2);
    expect(append(l2, b, 3)).toBe(l2);
    expect(l2.trim().split("\n")).toHaveLength(2);
    expect(brokenAt(l2)).toBeNull();
    expect(inLog(l2, a)).toBe("ok");
    expect(inLog(l2, { name: "other" })).toBe("missing");
  });
  it("a rewritten history is broken", () => {
    const l = append(append(append("", a, 1), b, 2), { c: 1 }, 3), lines = l.trim().split("\n");
    expect(inLog([lines[0], lines[2]].join("\n") + "\n", { c: 1 })).toBe("broken");
    expect(brokenAt(lines[1] + "\n")).toMatch(/entry 1/);
  });
});
