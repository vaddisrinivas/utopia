import { describe, expect, it } from "vitest";
import { incremental } from "../packages/capabilities/compute/incremental";
import { chunks, consume, window } from "../packages/capabilities/compute/stream";
import { pool } from "../packages/capabilities/compute/pool";
import { gpuMap } from "../packages/capabilities/compute/gpu";
import { registerCompute } from "../packages/capabilities/compute/register";
import { clear } from "../packages/runtime/capabilities";

describe("compute building blocks", () => {
  it("incremental recomputes only changed rows", () => {
    const sum = incremental<{ n: number }, number, number>((r) => r.n * 2, (p) => [...p.values()].reduce((a, b) => a + b, 0));
    const a = { n: 1 }, b = { n: 2 };
    expect(sum.update(new Map([["a", a], ["b", b]]))).toEqual({ value: 6, recomputed: 2 });
    expect(sum.update(new Map([["a", a], ["b", { n: 5 }]]))).toEqual({ value: 12, recomputed: 1 });
    expect(sum.update(new Map([["a", a], ["b", b]])).recomputed).toBe(1);
  });
  it("window keeps the last N in order; consume reads a stream", async () => {
    const w = window<number>(3); [1, 2, 3, 4, 5].forEach((v) => w.push(v));
    expect(w.values()).toEqual([3, 4, 5]);
    async function* src() { for (let i = 1; i <= 5; i++) yield i; }
    let last: number[] = [];
    expect(await consume(src(), 2, (v) => (last = v), { every: 2 })).toBe(5);
    expect(last).toEqual([4, 5]);
    expect([...chunks([1, 2, 3, 4, 5], 2)]).toEqual([[1, 2], [3, 4], [5]]);
  });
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
    clear(); const p = registerCompute();
    const { run } = await import("../packages/runtime/capabilities");
    const r = await run({ cap: "compute.run", args: { job: "sum", input: [1, 2, 3] }, caller: { kind: "app", id: "x" } });
    expect(r.value).toBe(6);
    p.stop(); clear();
  });
});
