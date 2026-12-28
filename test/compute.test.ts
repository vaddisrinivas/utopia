import { describe, expect, it } from "vitest";
import { registerCompute } from "@utopia/capabilities/compute/register";
import { clear, offer, run } from "@utopia/runtime/capabilities";

describe("compute", () => {
  it("registers as capabilities: only named jobs and ops, single-precision answers", async () => {
    clear(); registerCompute(offer);
    const ask = (cap: string, args: object) => run({ cap, args, caller: { kind: "app", id: "x" } });
    expect((await ask("compute.run", { job: "sum", input: [1, 2, 3] })).value).toBe(6);
    expect((await ask("compute.run", { job: "sort", input: [3, 1, 2] })).value).toEqual([1, 2, 3]);
    expect((await ask("compute.run", { job: "constructor", input: [1] })).ok).toBe(false);
    expect((await ask("compute.gpu", { op: "square", data: [1, 2, 0.1] })).value).toEqual({ on: "cpu", out: [1, 4, Math.fround(Math.fround(0.1) ** 2)] });
    clear();
  });
});
