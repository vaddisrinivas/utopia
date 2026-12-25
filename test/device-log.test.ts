// @no-shell
// The history of devices (ADR 0172, packages/device/deviceLog.ts): signed, without content, newest first, no more than 100 of each sender.
import { beforeEach, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { deviceLog, dropLog, logDevice, takeLog } from "@utopia/device/deviceLog";

const me = keygen(), other = keygen(), who = (id: string) => ({ id, name: `${id}'s phone` });
const from = { ws: "shop", owner: "asha", keyOf: (id: string) => ({ me: me.key, asha: other.key })[id] };
const made = (more: object = {}, key = other) => sign({ v: 1 as const, id: "x1", ws: "shop", did: "locked", device: who("till"), by: who("asha"), at: 5, ...more }, key.secret);
beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
});

it("writes down who did what to which device, newest first, per workspace", () => {
  logDevice({ ws: "shop", did: "added", device: who("till"), by: who("me") }, me.secret, 1);
  logDevice({ ws: "shop", did: "group", to: "Counter", device: who("till"), by: who("me") }, me.secret, 2);
  logDevice({ ws: "", did: "locked", device: who("ipad"), by: who("me") }, me.secret, 3);
  expect(deviceLog("shop").map((e) => [e.did, e.to, e.device.name])).toEqual([["group", "Counter", "till's phone"], ["added", undefined, "till's phone"]]);
  dropLog("shop");
  expect([deviceLog("shop").length, deviceLog("").length]).toEqual([0, 1]);
});
it("takes another device's entries once, and only true ones without content", () => {
  expect(takeLog([made()], from)).toHaveLength(1);
  expect(takeLog([made()], from)).toHaveLength(0);
  const bad = [made({ id: "2" }, me), { ...made({ id: "3" }), did: "erased" }, made({ id: "4", by: who("nobody") }), made({ id: "5", note: "a row" }), made({ id: "6", device: { ...who("till"), apps: ["diary"] } }), made({ id: "7", did: "read" }), null, "x"];
  expect(takeLog(bad, from)).toEqual([]);
  expect(takeLog("not a list", from)).toEqual([]);
  expect(deviceLog("shop")).toHaveLength(1);
});
it("keeps the newest 100 of a sender", () => {
  takeLog(Array.from({ length: 120 }, (_, i) => made({ id: `n${i}`, at: i })), from);
  expect([deviceLog("shop").length, deviceLog("shop")[0].at]).toEqual([100, 119]);
});
