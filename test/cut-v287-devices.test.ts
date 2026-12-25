// The device list of 2.8.8 has an address of its own (ADR 0173): what 2.8.7 left is carried over once, and a 2.8.7 device never writes over it.
import { describe, expect, it } from "vitest";
import { answer, approve, confirm, devices, enable, matchFor, recover, requests, revoke, round, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { devicekeys as v287 } from "./fixtures/v287/sync.mjs";

const keep = (): Keep & { st: State | null } => ({ st: null, get() { return this.st; }, set(s) { this.st = s; } });
const relay = () => { const m = new Map<string, { rev: number; blob?: string }>(); const io: Rooms = (s) => ({ get: async () => m.get(s.id) ?? { rev: 0 }, put: async (rev, blob) => (m.get(s.id)?.rev ?? 0) === rev && !!m.set(s.id, { rev: rev + 1, blob }) }); return { m, io }; };
const names = (st: State | null) => devices(st).map((d) => d.name).sort();
const yes = (k: Keep) => { for (const q of k.get()!.ask ?? []) answer(k, q.by, true, q.outs); }, HOUR = 36e5;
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
  it("a removal made on 2.8.7 after the move counts once that device is updated", async () => {
    const { code, io, A, B } = await start(), C = keep();
    expect(await round(A, code, io, "A")).toBe("on");
    expect(await round(C, code, io, "C")).toBe("waiting");
    await approve(A, io, C.st!.id);
    expect(await round(C, code, io, "C")).toBe("waiting");
    confirm(C, matchFor(A.st!, C.st!.id));
    expect(await round(A, code, io, "A")).toBe("on");
    await v287.revoke(B, io, A.st!.id);
    expect(await round(B, code, io, "B")).toBe("on");
    expect(names(B.st)).toEqual(["B"]);
    expect(await round(A, code, io, "A", Date.now() + HOUR)).toBe("revoked");
  });
  it("whoever joined a device here meanwhile isn't left behind by it", async () => {
    const { code, io, A, B } = await start(), C = keep(), D = keep();
    await v287.round(D, code, io, "D");
    await v287.approve(A, io, D.st!.id);
    await v287.round(D, code, io, "D"); await v287.round(B, code, io, "B");
    await round(A, code, io, "A");
    await round(C, code, io, "C");
    await approve(A, io, C.st!.id);
    await round(C, code, io, "C");
    confirm(C, matchFor(A.st!, C.st!.id));
    await round(C, code, io, "C");
    await v287.revoke(B, io, D.st!.id);
    expect(await round(A, code, io, "A", Date.now() + HOUR)).toBe("held");
    expect(A.st!.ask!.flatMap((q) => q.gone.map((g) => g.name))).toEqual(["D"]);
    yes(A);
    expect(await round(A, code, io, "A", Date.now() + HOUR)).toBe("on");
    expect(await round(C, code, io, "C", Date.now() + HOUR)).toBe("held");
    yes(C);
    expect(await round(C, code, io, "C", Date.now() + HOUR)).toBe("on");
    expect(await round(B, code, io, "B", Date.now() + 2 * HOUR)).toBe("on");
    expect([names(A.st), names(B.st), names(C.st)]).toEqual([["A", "B", "C"], ["A", "B", "C"], ["A", "B", "C"]]);
    expect([B.st!.key, C.st!.key]).toEqual([A.st!.key, A.st!.key]);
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
