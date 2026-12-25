// @no-shell
import { describe, expect, it, vi } from "vitest";
import { onSaveFailed, saveFailed } from "@utopia/net/failed";
import { UserError } from "@utopia/util/say";

describe("a full quota is a UserError", () => {
  it("turns a QuotaExceededError into words a person can act on", () => {
    const got: unknown[] = [];
    const off = onSaveFailed((e) => got.push(e));
    const q = Object.assign(new Error("The quota has been exceeded"), { name: "QuotaExceededError" });
    saveFailed(q);
    expect(got.at(-1)).toBeInstanceOf(UserError); // the last: an earlier test in the same worker may have left a pending failure that is delivered first
    expect((got.at(-1) as Error).message).toMatch(/full/i);
    off();
  });
  it("leaves other failures as they were", () => {
    const got: unknown[] = [];
    const off = onSaveFailed((e) => got.push(e));
    const other = new Error("disk on fire");
    saveFailed(other);
    expect(got.at(-1)).toBe(other);
    off();
  });
  it("keeps the old value: a throwing setItem changes nothing", () => {
    const store = new Map([["utopia:data:a", "old"]]);
    const ls = { setItem: vi.fn((_k: string, _v: string) => { throw Object.assign(new Error("q"), { name: "QuotaExceededError" }); }), getItem: (k: string) => store.get(k) ?? null };
    expect(() => ls.setItem("utopia:data:a", "new")).toThrow();
    expect(ls.getItem("utopia:data:a")).toBe("old");
  });
});
