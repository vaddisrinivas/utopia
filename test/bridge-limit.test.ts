// @no-shell
import { describe, expect, it } from "vitest";
import { answer } from "@utopia/runtime/bridge";
import { LIMITS } from "@utopia/runtime/package";

// A page app that saves a photo or a long note over the bridge limit used to get no answer at all (its promise never settled).
const store: Record<string, unknown> = {};
const rt = { read: (p: string) => store[p], write: (p: string, v: unknown) => void (store[p] = v), call: async () => {}, native: async () => null };
const msg = (id: number, bytes: number) => JSON.stringify({ utopia: 1, id, op: "set", path: "/photo", value: "x".repeat(bytes) });

describe("the bridge limit is answered, not swallowed", () => {
  it("a message just under the limit is saved", async () => {
    const r = JSON.parse((await answer(rt as never, msg(1, LIMITS.bridgeKB * 1024 - 100)))!);
    expect(r).toMatchObject({ id: 1, ok: true });
  });
  it("one over replies to the same id, naming the limit, the size and what to do", async () => {
    const r = JSON.parse((await answer(rt as never, msg(2, LIMITS.bridgeKB * 1024 + 1)))!);
    expect(r.id).toBe(2);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/too big to send at once: 1\.0 MB; the limit is 1 MB\. Save photos and recordings as files, or split/);
    expect(store["/photo"]).not.toHaveLength(LIMITS.bridgeKB * 1024 + 1);
  });
  it("an oversized string that is not a bridge message still gets no reply", async () => {
    expect(await answer(rt as never, "x".repeat(LIMITS.bridgeKB * 1024 + 1))).toBeNull();
  });
});
