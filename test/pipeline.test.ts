// @no-shell
import { describe, expect, it, vi } from "vitest";
import { history, interrupted, runPipeline, type Step } from "@utopia/runner/pipeline";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const num = (v: unknown): v is number => typeof v === "number";
const str = (v: unknown): v is string => typeof v === "string";
const step = <I, O>(id: string, i: (v: unknown) => v is I, o: (v: unknown) => v is O, run: Step<I, O>["run"]): Step<never, unknown> => ({ id, in: i, out: o, run } as never);

describe("pipeline", () => {
  it("passes typed output to the next step, reports progress, and records history", async () => {
    const store = mem(), seen: number[] = [];
    const out = await runPipeline("p", [step("double", num, num, (n) => n * 2), step("say", num, str, (n, c) => (c.progress(0.5), `got ${n}`))], 21, { store, onProgress: (r) => seen.push(r.progress) });
    expect(out).toBe("got 42");
    expect(seen.at(-1)).toBe(1);
    expect(seen).toContain(0.75);
    expect(history(store)).toMatchObject([{ pipeline: "p", status: "done", input: 21, outputs: [42, "got 42"] }]);
  });
  it("refuses a step whose input or result has the wrong type, and fails without touching the input", async () => {
    const store = mem(), input = { a: 1 };
    await expect(runPipeline("p", [step("bad", num, num, (n) => n)], input, { store })).rejects.toThrow(/input is not/);
    await expect(runPipeline("p", [step("x", (v): v is typeof input => true, num, () => "no" as never)], input, { store })).rejects.toThrow(/result is not/);
    expect(input).toEqual({ a: 1 });
    expect(history(store).map((r) => [r.status, r.input])).toEqual([["failed", input], ["failed", input]]);
  });
  it("a step can't change the input it was given", async () => {
    const store = mem(), input = { list: [1, 2] };
    await runPipeline("p", [step("mut", (v): v is typeof input => true, (v): v is unknown => true, (i) => void i.list.push(3))], input, { store });
    expect(input.list).toEqual([1, 2]);
    expect(history(store)[0].input).toEqual({ list: [1, 2] });
  });
  it("cancel stops between and during steps, leaves finished outputs and the input, and is listed as cancelled", async () => {
    const store = mem(), ac = new AbortController(), second = vi.fn();
    const p = runPipeline("p", [step("a", num, num, async (n, c) => { ac.abort(); await new Promise((r) => setTimeout(r, 5)); return n + 1; }), step("b", num, num, second)], 1, { store, signal: ac.signal });
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    expect(second).not.toHaveBeenCalled();
    expect(history(store)[0]).toMatchObject({ status: "cancelled", input: 1 });
  });
  it("resumes after a restart: finished steps are skipped, saved outputs are reused", async () => {
    const store = mem(), first = vi.fn((n: number) => n + 1);
    let boom = true;
    const steps = () => [step("one", num, num, first), step("two", num, num, (n) => { if (boom) throw new Error("app closed"); return n * 10; })];
    await expect(runPipeline("p", steps(), 1, { store, id: () => "r1" })).rejects.toThrow("app closed");
    // simulate a kill mid-run: the saved state says running
    const saved = JSON.parse(store.getItem("utopia:pipelines")!); saved[0].status = "running"; store.setItem("utopia:pipelines", JSON.stringify(saved));
    expect(interrupted(store).map((r) => r.id)).toEqual(["r1"]);
    boom = false;
    expect(await runPipeline("p", steps(), 1, { store, resume: "r1" })).toBe(20);
    expect(first).toHaveBeenCalledTimes(1);
    expect(history(store)).toHaveLength(1);
    expect(history(store)[0].status).toBe("done");
    await expect(runPipeline("p", steps(), 1, { store, resume: "nope" })).rejects.toThrow(/No interrupted/);
  });
  it("an outside send happens once across a retry and a resume, and gets a stable idempotency key", async () => {
    const store = mem(), sent: string[] = [];
    let fail = true;
    const steps = () => [step("send", str, str, async (s, c) => { const r = await c.once("post", async (k) => (sent.push(k), `id-${sent.length}`)); if (fail) throw new Error("after send"); return r + s; })];
    await expect(runPipeline("p", steps(), "!", { store, id: () => "r2" })).rejects.toThrow("after send");
    fail = false;
    expect(await runPipeline("p", steps(), "!", { store, resume: "r2" })).toBe("id-1!");
    expect(sent).toEqual(["r2:post"]); // one send, not two
  });
  it("keeps only the last 50 finished runs", async () => {
    const store = mem();
    for (let i = 0; i < 55; i++) await runPipeline("p", [step("a", num, num, (n) => n)], i, { store, id: () => `r${i}` });
    const h = history(store);
    expect(h).toHaveLength(50);
    expect(h[0].id).toBe("r5");
  });
});
