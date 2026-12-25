// @no-shell
import { describe, expect, it } from "vitest";
import { carrier, needOf } from "@utopia/runtime/session/carrier";
import { docOf } from "@utopia/runtime/session/session";

const all = { relay: true, rtc: true, nearby: true };
describe("carrier by need (ADR 0045)", () => {
  it("each declared need maps to its carrier", () => {
    expect(carrier("eventual", all).carrier).toBe("sync");
    expect(carrier("turn", all).carrier).toBe("mailbox");
    expect(carrier("realtime", all).carrier).toBe("webrtc");
    expect(carrier("nearby", all).carrier).toBe("nearby");
  });
  it("defaults by kind; a declaration wins", () => {
    expect([needOf("list"), needOf("room"), needOf("quest"), needOf("play"), needOf("play", "realtime")]).toEqual(["eventual", "turn", "turn", "turn", "realtime"]);
  });
  it("nearby falls back to the relay with a plain note, or says why not", () => {
    expect(carrier("nearby", { relay: true })).toMatchObject({ carrier: "mailbox", via: "turn", why: expect.stringContaining("Nothing nearby") });
    expect(carrier("nearby", {})).toMatchObject({ why: expect.stringContaining("no relay") });
    expect(carrier("nearby", {}).carrier).toBeUndefined();
  });
  it("realtime never falls back to the relay", () => {
    expect(carrier("realtime", { relay: true, nearby: true }).carrier).toBeUndefined();
    expect(carrier("realtime", { rtc: true }).why).toMatch(/relay/);
  });
  it("without a relay, eventual and turn say so; nearby is an extra when present", () => {
    expect(carrier("eventual", {}).carrier).toBeUndefined();
    expect(carrier("turn", { relay: true, nearby: true }).extra).toBe(true);
    expect(carrier("turn", { relay: true }).extra).toBeUndefined();
  });
  it("no declaration behaves as today: play is turn, a list is eventual, a declared need goes in the doc", () => {
    const c = { code: "c", app: "a", owner: "o" };
    expect(docOf(c, {} as never, "play").transport).toBe("turn");
    expect(docOf(c, {} as never).transport).toBe("eventual");
    expect(docOf(c, {} as never, "play", [], 0, "realtime").transport).toBe("realtime");
  });
});
