// What reaches you and why: urgency, the day's limit, the digest, expiring notices, and the reasons a reminder did not come.
import { describe, expect, it } from "vitest";
import { alive, DAY_CAP, digestAt, digestOf, overCap, urgencyOf, whyNot } from "../packages/device/attention";

const t = (h: number, d = 8) => new Date(2030, 0, d, h).getTime();
describe("attention", () => {
  it("urgency is urgent, low, or normal", () => expect(["urgent", "low", "x", undefined].map(urgencyOf)).toEqual(["urgent", "low", "normal", "normal"]));

  it("the day's limit keeps the first few normal ones, drops low ones to the digest, never touches urgent ones", () => {
    const list = Array.from({ length: DAY_CAP + 3 }, (_, i) => ({ at: t(6, 8) + i * 6e4, urgency: "normal" as const }));
    const urgent = { at: t(22), urgency: "urgent" as const }, low = { at: t(7), urgency: "low" as const }, tomorrow = { at: t(7, 9), urgency: "normal" as const };
    const over = overCap([...list, urgent, low, tomorrow]);
    expect([...over].filter((x) => x.urgency === "normal" && x !== tomorrow)).toHaveLength(3); // the 9th–11th of that day
    expect(over.has(urgent)).toBe(false);
    expect(over.has(low)).toBe(true);
    expect(over.has(tomorrow)).toBe(false); // a new day, a new budget
  });

  it("a digest names the apps and counts", () => {
    expect(digestOf([], (a) => a)).toBeNull();
    expect(digestOf([{ app: "habits" }, { app: "plants" }, { app: "habits" }], (a) => a.toUpperCase())).toEqual({ count: 3, apps: "HABITS ×2, PLANTS" });
    expect(digestAt(t(9), t(8))).toBe(t(18));
    expect(digestAt(t(9), t(19))).toBe(t(19) + 6e4); // past 18:00: right away
  });

  it("notices expire", () => {
    expect(alive({}, 5)).toBe(true);
    expect(alive({ expires: 10 }, 5)).toBe(true);
    expect(alive({ expires: 10 }, 10)).toBe(false);
  });

  it("whyNot lists what is in the way, and nothing when nothing is", () => {
    const ok = { granted: true, platform: "phone" as const, hushed: false, scheduled: true, over: false, low: false, past: false };
    expect(whyNot(ok)).toEqual([]);
    expect(whyNot({ ...ok, granted: false, hushed: true, scheduled: false })).toEqual(["off", "quiet", "never"]);
    expect(whyNot({ ...ok, platform: "none" })).toContain("unsupported");
    expect(whyNot({ ...ok, scheduled: false, over: true })).toEqual(["capped"]);
    expect(whyNot({ ...ok, scheduled: false, low: true })).toEqual(["digest"]);
    expect(whyNot({ ...ok, past: true, scheduled: false })).toEqual(["past"]);
  });
});
