// @no-shell
// Tool limits: a hanging tool is stopped on time, a memory-hungry one is stopped on bytes, and a stopped tool can't keep reading or writing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerTools, runTool, ToolStopped, TOOL_LIMITS, type FileIO, type Shown } from "@utopia/runtime/toolhost";

const ok: Shown = { ok: true, text: "done", files: [] };
const io: FileIO = { read: async () => new Uint8Array(10), write: async (f) => `mem:${f.name}` };
const small = { ...TOOL_LIMITS, ms: 1000, readBytes: 100, writeBytes: 100, textChars: 50 };
let stopSeen: AbortSignal | undefined;
const host = (run: (id: string, form: Record<string, unknown>, io: FileIO) => Promise<Shown>) =>
  registerTools({ apps: () => [], group: () => undefined, run: (id, form, i, stop) => ((stopSeen = stop), run(id, form, i)) });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("tool limits", () => {
  it("a tool inside its limits runs normally", async () => {
    host(async () => ok);
    await expect(runTool("t", {}, io, small)).resolves.toEqual(ok);
  });

  it("a hanging tool is stopped after the time limit, the host is told to kill it, and the reason says time", async () => {
    host(() => new Promise<Shown>(() => undefined)); // never answers
    const p = runTool("t", {}, io, small)!, seen = expect(p).rejects.toMatchObject({ why: "time", limit: 1000 });
    expect(stopSeen?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await seen;
    expect(stopSeen?.aborted).toBe(true);
  });

  it("a finished tool leaves no timer behind", async () => {
    host(async () => ok);
    await runTool("t", {}, io, small);
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a memory-hungry tool reading too much is stopped", async () => {
    host(async (_id, _f, i) => { for (let n = 0; n < 50; n++) await i.read("big"); return ok; }); // 10 bytes at a time: 100 allowed
    const e = await runTool("t", {}, io, small)!.catch((x) => x);
    expect(e).toBeInstanceOf(ToolStopped);
    expect(e).toMatchObject({ why: "input", limit: 100 });
    expect(stopSeen?.aborted).toBe(true);
  });

  it("a tool making too many bytes of files is stopped", async () => {
    host(async (_id, _f, i) => { await i.write({ name: "a", mime: "", data: new Uint8Array(60) }); await i.write({ name: "b", mime: "", data: new Uint8Array(60) }); return ok; });
    await expect(runTool("t", {}, io, small)).rejects.toMatchObject({ why: "output" });
  });

  it("a tool answering with far too much text is stopped", async () => {
    host(async () => ({ ok: true, text: "x".repeat(51), files: [] }));
    await expect(runTool("t", {}, io, small)).rejects.toMatchObject({ why: "text" });
  });

  it("a stopped tool can't read or write afterwards", async () => {
    let late: FileIO | undefined;
    host((_id, _f, i) => ((late = i), new Promise<Shown>(() => undefined)));
    const p = runTool("t", {}, io, small)!, seen = expect(p).rejects.toBeInstanceOf(ToolStopped);
    await vi.advanceTimersByTimeAsync(1000);
    await seen;
    await expect(late!.read("x")).rejects.toBeInstanceOf(ToolStopped);
    await expect(late!.write({ name: "x", mime: "", data: new Uint8Array() })).rejects.toBeInstanceOf(ToolStopped);
  });

  it("an ordinary failure passes through unchanged, and no tool means null", async () => {
    host(async () => { throw new Error("bad input"); });
    await expect(runTool("t", {}, io, small)).rejects.toThrow("bad input");
    registerTools({ apps: () => [], group: () => undefined, run: () => null });
    expect(runTool("none", {}, io, small)).toBeNull();
  });
});
