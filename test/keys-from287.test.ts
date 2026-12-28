// A device on 2.8.9 can still hold its keys as 2.8.7 stored them, and a recovery key printed then: both go on (ADR 0198). A 2.8.7 device never writes over today's list.
import { describe, expect, it } from "vitest";
import { devices, enable, recover, requests, revoke, round, status, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { current } from "@utopia/sync/keys287";
import { devicekeys as v287 } from "./fixtures/v287/sync.mjs";

const keep = (): Keep & { st: State | null } => ({ st: null, get() { return this.st; }, set(s) { this.st = s; } });
const relay = () => { const m = new Map<string, { rev: number; blob?: string }>(); const io: Rooms = (s) => ({ get: async () => m.get(s.id) ?? { rev: 0 }, put: async (rev, blob) => (m.get(s.id)?.rev ?? 0) === rev && !!m.set(s.id, { rev: rev + 1, blob }) }); return { m, io }; };
const names = (st: State | null) => devices(st).map((d) => d.name).sort();
/** A and B on 2.8.7, both in the list. */
const start = async () => {
  const code = `cut-${Math.random()}`, r = relay(), A = keep(), B = keep();
  await v287.enable(A, code, r.io, "A");
  await v287.round(B, code, r.io, "B");
  await v287.approve(A, r.io, B.st!.id);
  expect(await v287.round(B, code, r.io, "B")).toBe("on");
  return { code, ...r, A, B };
};
describe("the device list", () => {
  it("is carried over, and what 2.8.7 does afterwards touches nothing of it; updated, it follows", async () => {
    const { code, m, io, A, B } = await start(), before = new Map(m);
    expect(await round(A, code, io, "A")).toBe("on");
    const moved = [...m].filter(([k]) => !before.has(k)), at = () => JSON.stringify(moved.map(([k]) => m.get(k)));
    expect(moved.length).toBeGreaterThan(0);
    const left = at(), C = keep();
    await v287.round(B, code, io, "B", Date.now() + 864e5); // "seen" is written, at the old address
    await v287.round(C, code, io, "C"); // a new 2.8.7 device asks there
    expect(at()).toBe(left);
    expect(await requests(A.st!, io)).toEqual([]);
    const key = A.st!.key;
    await revoke(A, io, B.st!.id);
    expect(A.st!.key).not.toBe(key);
    expect(await v287.round(B, code, io, "B")).toBe("on"); // it learns nothing until it is updated
    expect(await round(B, code, io, "B")).toBe("revoked");
  });
  it("a question 2.8.9 still held about a removal made on 2.8.7: the device sends nothing under the key the removed one has, and asks to join again", async () => {
    const { code, m, io, A, B } = await start(), at = () => JSON.stringify([...m]);
    await round(A, code, io, "A"); await round(B, code, io, "B");
    const key = A.st!.key!;
    for (const me of [false, true]) {
      const X = keep(), was = at();
      X.set({ ...A.st!, ask: [{ by: "287", name: "", gone: [{ id: me ? A.st!.id : B.st!.id, name: "" }], at: 1, me, outs: ["287:x"] }] } as State);
      expect(status(X.st)).toBe("revoked");
      expect(await round(X, code, io, "A", Date.now() + 36e5)).toBe("revoked");
      expect(at()).toBe(was);
      const st = current(X.st)!;
      expect([st.ask, st.key, st.old.includes(key)]).toEqual([undefined, undefined, true]); // its earlier key still opens what lies here
    }
    expect([names(B.st), await round(B, code, io, "B")]).toEqual([["A", "B"], "on"]);
  });
  it("keys can't be turned on a second time beside a list 2.8.7 left", async () => {
    const { code, io } = await start();
    await expect(enable(keep(), code, io, "D")).rejects.toThrow(/already on/);
  });
  it("a recovery key printed by 2.8.7 brings everything back, before and after the list moved, and ends with a removal here", async () => {
    for (const moved of [false, true]) {
      const { code, io, A, B } = await start(), printed = await v287.addRecovery(A, io), N = keep();
      if (moved) await round(A, code, io, "A");
      expect(await recover(N, printed, io, "N", Date.now(), true)).toBe(code);
      expect(await round(N, code, io, "N")).toBe("on");
      expect(N.st!.key).toBe(A.st!.key);
      await round(A, code, io, "A"); await revoke(A, io, B.st!.id);
      await expect(recover(keep(), printed, io, "M")).rejects.toThrow("has ended");
    }
  });
});
