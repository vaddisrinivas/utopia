// @no-shell
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { budgetHint, stuckJobs, verdict } from "../scripts/plumb.mts";

describe("merge plumbing", () => {
  it("suggests a raise only when over by <=1%, never more", () => {
    expect(budgetHint("::error::packages/ is 100005 lines, over its budget of 100000: x")).toContain("raise by 5, why?");
    expect(budgetHint("::error::packages/ is 102000 lines, over its budget of 100000: x")).toBe("");
    expect(budgetHint("maintained code is 1005 lines over the baseline (limit 1000): x")).toContain("raise by");
  });
  it("calls it MERGED only when master moved to a commit for this lane", () => {
    expect(verdict("FAM5", "aaa", "bbbbbbbbbbbb", "FAM5: x")).toBe("MERGED bbbbbbbbb FAM5: x");
    expect(verdict("FAM5", "aaa", "aaa", "other")).toMatch(/^NOT MERGED: master did not move/);
    expect(verdict("FAM5", "aaa", "ccc", "OTHER: y")).toMatch(/^NOT MERGED: master tip/);
    expect(verdict("FAM5", "aaa", "aaa", "", "check failed")).toBe("NOT MERGED: check failed");
  });
  it("flags a dead tail -f --pid and idle long jobs, not busy ones", () => {
    const j = (id: number, command: string, startedMin: number, cpu: number) => ({ id, command, status: "Running", startedMin, cpu });
    const s = stuckJobs([j(1, "tail -f x --pid 9", 1, 0), j(2, "npm test", 45, 0), j(3, "npm test", 45, 90), j(4, "npm test", 5, 0)]);
    expect(s.map((x: { job: { id: number } }) => x.job.id)).toEqual([1, 2]);
  });
});
