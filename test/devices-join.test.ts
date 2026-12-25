// Joining with device keys: the joiner uses the key only after the second number is compared.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { approve, confirm, enable, matchFor, pendMatch, refuse, requests, round, status, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import { setRoot } from "@utopia/runtime/session/sync";

beforeEach(() => void (vi.useFakeTimers({ toFake: ["Date"], now: 1_800_000_000_000 }), setRoot(CODE)));
afterEach(() => void vi.useRealTimers());

const CODE = "dk-test-code-mixed";
const relay = () => {
  const boxes = new Map<string, { rev: number; blob?: string }>();
  const io: Rooms = (s) => {
    const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!;
    return { get: async () => ({ rev: b.rev, blob: b.blob }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) };
  };
  return io;
};
const keep = (): Keep & { s: State | null } => { const k = { s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };

describe("joining with device keys", () => {
  it("waits for the person: both ends show the same number, and only a match puts the key to work", async () => {
    const io = relay(), a = keep(), b = keep();
    await enable(a, CODE, io, "Mac");
    await round(b, CODE, io, "Phone");
    const [ask] = await requests(a.s!, io);
    await approve(a, io, ask.id);
    expect(await round(b, CODE, io, "Phone")).toBe("waiting");
    expect(b.s!.key).toBeUndefined();
    expect(pendMatch(b.s!)).toMatch(/^\d{3}-\d{3}$/);
    expect(pendMatch(b.s!)).toBe(matchFor(a.s!, ask.id));
    expect(() => confirm(b, "000-000")).toThrow();
    confirm(b, matchFor(a.s!, ask.id));
    expect([status(b.s), b.s!.key]).toEqual(["on", a.s!.key]);
    expect(await round(b, CODE, io, "Phone")).toBe("on");
  });

  it("after they don't match, this device stays out: no key, no new request on its own", async () => {
    const io = relay(), a = keep(), b = keep();
    await enable(a, CODE, io, "Mac");
    await round(b, CODE, io, "Phone");
    const [ask] = await requests(a.s!, io);
    await approve(a, io, ask.id);
    await round(b, CODE, io, "Phone");
    refuse(b);
    expect(await round(b, CODE, io, "Phone")).toBe("waiting");
    expect([b.s!.key, b.s!.pend, b.s!.refused]).toEqual([undefined, undefined, true]);
    expect(await requests(a.s!, io)).toEqual([]);
  });

  it("a list made from the code alone shows the joiner a different number from the real device's", async () => {
    const real = relay(), other = relay(), a = keep(), thief = keep(), b = keep();
    await enable(a, CODE, real, "Mac");
    await enable(thief, CODE, other, "Mac");
    await round(b, CODE, real, "Phone");
    const [ask] = await requests(a.s!, real);
    await round(keep(), CODE, other, "x");
    const inbox = keep();
    await round({ get: () => b.s, set: (s) => inbox.set(s) }, CODE, other, "Phone"); // the same request, on the other list
    await approve(thief, other, ask.id);
    await round(b, CODE, other, "Phone");
    await approve(a, real, ask.id);
    expect(pendMatch(b.s!)).not.toBe(matchFor(a.s!, ask.id));
    expect(pendMatch(b.s!)).toBe(matchFor(thief.s!, ask.id));
  });
});
