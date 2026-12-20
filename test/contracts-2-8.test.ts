import { describe, expect, it } from "vitest";
import { arPhysics, nativeArgs, recordRoles, relayRun, videoBind } from "../contracts/schemas";

describe("2.8 contracts (ADR 0083)", () => {
  it("native args are chosen by op name and refuse bad args", () => {
    expect(nativeArgs.safeParse({ native: "media.trim", args: { src: "a", from: 1, to: 2 } }).success).toBe(true);
    expect(nativeArgs.safeParse({ native: "media.trim", args: { src: "a", from: -1, to: 2 } }).success).toBe(false);
    expect(nativeArgs.safeParse({ native: "webrtc.call", args: { room: "r", peers: ["a", "b", "c", "d"] } }).success).toBe(false);
    expect(nativeArgs.safeParse({ native: "nope", args: {} }).success).toBe(false);
  });
  it("roles are owner, editor or viewer", () => {
    const ok = { app: "a", table: "t", row: "r", owner: "k", roles: { k: "owner" }, at: 1 };
    expect(recordRoles.safeParse(ok).success).toBe(true);
    expect(recordRoles.safeParse({ ...ok, roles: { k: "admin" } }).success).toBe(false);
  });
  it("relay runs need a trigger kind; video and physics validate", () => {
    expect(relayRun.safeParse({ id: "i", app: "a", action: "x", trigger: { kind: "cron" } }).success).toBe(false);
    expect(videoBind.safeParse({ component: "Video", src: "/a.mp4", seek: { "@path": "/s" } }).success).toBe(true);
    expect(arPhysics.safeParse({ bodies: [{ node: "n", type: "dynamic", mass: 1 }] }).success).toBe(true);
    expect(arPhysics.safeParse({ bodies: [{ node: "n", type: "soft" }] }).success).toBe(false);
  });
});
