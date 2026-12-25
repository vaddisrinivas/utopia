// The playground's interpreter (packages/tools/chef-g-p-jsrun.ts): what each statement, expression and printed value does, program by program.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runJs } from "@utopia/tools/chef-g-p-jsrun";

const at = "test/fixtures/jsrun.json";
const cases = JSON.parse(readFileSync(at, "utf8")) as Record<string, { code: string; out: string[]; value?: string; error?: string }>;
const answer = async (code: string) => {
  const r = await runJs(code, { maxMs: 60_000 });
  return { code, out: r.output, ...(r.value === undefined ? {} : { value: r.value }), ...(r.error === undefined ? {} : { error: String((r.error as Error)?.constructor?.name) }) };
};

describe("runJs", () => {
  it.each(Object.entries(cases))("%s", async (_name, c) => {
    expect(await answer(c.code)).toEqual(c);
  }, 30_000);
  it("stops at the step limit, and no catch or finally of the program runs past it", async () => {
    const r = await runJs("try { while (true) {} } catch { console.log('caught'); } finally { console.log('fin'); }", { maxSteps: 200 });
    expect(r.output).toEqual(["Execution stopped: too many steps (is there an infinite loop?)"]);
    const t = await runJs("setTimeout(() => { for (;;) {} }, 1);", { maxSteps: 500 });
    expect(t.output).toEqual(["Execution stopped: too many steps (is there an infinite loop?)"]);
  });
  it("sees the host's globals and waits while the host is busy", async () => {
    let busy = 3;
    const r = await runJs("console.log(await new Promise((r) => later(r)));", { globals: { later: (r: (v: string) => void) => setTimeout(() => r("late"), 20) }, busy: () => busy-- > 0 });
    expect(r.output).toEqual(["late"]);
  });
  it("recurses at least as deep as it always has", async () => {
    expect((await runJs("const f = (n) => (n ? 1 + f(n - 1) : 0); f(150);")).value).toBe("150");
  });
});

describe("runJs, faults", () => {
  it("a labelled block left with break keeps the value it had (PLAY-1)", async () => {
    expect((await runJs("l: { 4; break l; }")).value).toBe("4");
    expect((await runJs("7; a: { break a; }")).value).toBe("7");
  });
  it("runaway async recursion is a rejection the program can read, not a crash (PLAY-2)", async () => {
    const r = await runJs("async function f(n) { return await f(n + 1) } try { await f(0) } catch (e) { console.log(e.name, e.message) }");
    expect(r.output).toEqual(["RangeError Maximum call stack size exceeded"]);
  }, 60_000);
});
