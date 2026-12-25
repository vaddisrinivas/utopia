import { describe, expect, it } from "vitest";
import { pool } from "@utopia/capabilities/compute/pool";
import { gpuMap } from "@utopia/capabilities/compute/gpu";
import { registerCompute } from "@utopia/capabilities/compute/register";
import { clear, offer } from "@utopia/runtime/capabilities";

describe("compute building blocks", () => {
  it("pool runs inline without workers and only named jobs", async () => {
    const p = pool({ inc: (x) => (x as number) + 1 }, () => undefined);
    expect(p.mode).toBe("inline");
    expect(await p.run("inc", 1)).toBe(2);
    await expect(p.run("constructor", 1)).rejects.toThrow("no job");
    const w = pool({}, () => ({ run: async (n, i) => `${n}:${i}`, stop() {} }));
    expect(w.mode).toBe("worker");
    expect(await w.run.call(w, "x", 1).catch((e) => String(e))).toContain("no job");
  });
  it("gpuMap falls back to the CPU with the same answer", async () => {
    const d = Float32Array.from([1, 2, 3]);
    expect((await gpuMap("square", d)).out).toEqual(Float32Array.from([1, 4, 9]));
    const bad = { map: async () => { throw new Error("lost"); } };
    expect((await gpuMap("double", d, bad)).on).toBe("cpu");
    expect((await gpuMap("double", d, { map: async () => Float32Array.from([9]) })).on).toBe("gpu");
  });
  it("registers as capabilities", async () => {
    clear(); const p = registerCompute(offer);
    const { run } = await import("@utopia/runtime/capabilities");
    const r = await run({ cap: "compute.run", args: { job: "sum", input: [1, 2, 3] }, caller: { kind: "app", id: "x" } });
    expect(r.value).toBe(6);
    p.stop(); clear();
  });
});
