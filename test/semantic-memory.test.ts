import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { downloadPack, keywordSearch, searchMemory, type PackStore } from "../packages/ai/memory";

const store = (): PackStore => { const m = new Map<string, ArrayBuffer | string>(); return { get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v) }; };
const notes = [{ id: "a", text: "Dentist appointment on Friday" }, { id: "b", text: "Buy oat milk" }];

describe("semantic memory (ADR 0101)", () => {
  it("keyword search works with no pack", async () => {
    expect(keywordSearch(notes, "dentist friday")[0].id).toBe("a");
    expect((await searchMemory(notes, "milk"))[0].id).toBe("b");
  });
  it("makes no network call without the tap flag", async () => {
    const f = vi.fn();
    expect(await downloadPack(store(), false, f as unknown as typeof fetch)).toBeUndefined();
    expect(f).not.toHaveBeenCalled();
  });
  it("downloads only after the tap", async () => {
    const f = vi.fn(async () => new Response("x", { status: 404 }));
    await expect(downloadPack(store(), true, f as unknown as typeof fetch)).rejects.toThrow(/HTTP 404/);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("nothing imports the pack loader statically", () => {
    const STATIC = /^import(?! type)[^\n]*["']\.{1,2}\/(ai\/)?(semanticPack|memory)["']/m;
    const mem = readFileSync("packages/ai/memory.ts", "utf8");
    expect(mem).not.toMatch(/^import(?! type)[^\n]*semanticPack/m);
    expect(mem).toMatch(/import\("\.\/semanticPack"\)/);
    for (const f of ["packages/ai/intent.ts", "packages/ai/freehand.ts", "packages/core/kit.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(STATIC);
  });
});
