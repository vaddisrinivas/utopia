// @no-shell
// Whose hand is it (ADR 0172, packages/device/proof.ts): one rule for everything only the person themselves may do to their devices, asked anew each time.
import { beforeEach, expect, it, vi } from "vitest";

const hand = vi.hoisted(() => ({ has: true, ok: true, asked: [] as string[] }));
vi.mock("@utopia/sync/applock", () => ({ canCheck: async () => hand.has, check: async (why: string) => (hand.asked.push(why), hand.ok) }));
const { isMe, needs, prove, WITHOUT } = await import("@utopia/device/proof");
beforeEach(() => { hand.has = hand.ok = true; hand.asked.length = 0; });

const TABLE: [Parameters<typeof needs>[0], string][] = [
  ["approve", "recoveryKey"], ["remove", "recoveryKey"], ["recovery", "recoveryKey"], ["keysOff", "recoveryKey"], ["changeCode", "recoveryKey"], ["handCode", "recoveryKey"], ["whichList", "recoveryKey"],
  ["lock", "notHere"], ["unlock", "notHere"], ["erase", "notHere"],
];
it.each(TABLE)("%s: the unlock where there is one, otherwise %s", (act, without) => expect([needs(act, true), needs(act, false)]).toEqual(["ask", without]));
it("the table above names every step, and none is free without an unlock", () => {
  expect(TABLE.map(([a]) => a).sort()).toEqual(Object.keys(WITHOUT).sort());
});
it("asks every time, and remembers no yes", async () => {
  await prove("remove", "one"); await prove("remove", "two");
  expect(hand.asked).toEqual(["one", "two"]);
  hand.ok = false;
  await expect(prove("remove", "three")).rejects.toThrow("didn't open");
});
it("asks nothing where there is nothing to ask for: a sentence, or the recovery key", async () => {
  hand.has = false;
  await expect(prove("erase", "x")).rejects.toThrow("no unlock of its own");
  expect([await prove("remove", "x"), await prove("approve", "x"), await isMe("leave"), hand.asked]).toEqual(["recoveryKey", "recoveryKey", true, []]);
});
