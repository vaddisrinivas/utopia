import { beforeEach, describe, expect, it } from "vitest";
import { answer, forward, negotiate, readEnvelope, withoutDropped } from "../packages/sync/net/negotiate";
import { byRtt, forgetRtt, race } from "../packages/sync/net/race";
import type { Route } from "../spec/v3/sync";

const rt = (kind: Route["kind"], id = "a"): Route => ({ kind, id, send: async () => {}, onMessage: () => () => {}, close() {} });
const sleep = (ms: number, s: AbortSignal) => new Promise<void>((res, rej) => { const t = setTimeout(res, ms); s.addEventListener("abort", () => { clearTimeout(t); rej(new Error("aborted")); }); });
beforeEach(forgetRtt);

describe("race (ADR 0069)", () => {
  it("first good answer wins, losers aborted", async () => {
    const sigs: AbortSignal[] = [];
    const r = await race([rt("relay"), rt("nostr"), rt("nearby")], async (route, s) => { sigs.push(s); await sleep(route.kind === "nearby" ? 5 : 200, s); return route.kind; });
    expect(r.value).toBe("nearby");
    expect(sigs.every((s) => s.aborted)).toBe(true);
  });
  it("a failure does not end the race; all failing rejects", async () => {
    const ok = await race([rt("relay"), rt("nostr")], async (route) => { if (route.kind === "relay") throw new Error("down"); return 1; });
    expect(ok.route.kind).toBe("nostr");
    await expect(race([rt("relay")], async () => { throw new Error("down"); })).rejects.toThrow("down");
  });
  it("timeout rejects; winner rtt orders the next race", async () => {
    await expect(race([rt("relay")], (_r, s) => sleep(500, s), { timeoutMs: 10 })).rejects.toThrow(/no route/);
    const [a, b] = [rt("relay"), rt("nostr")];
    await race([a, b], async (r, s) => { await sleep(r === b ? 1 : 100, s); });
    expect(byRtt([a, b])[0]).toBe(b);
  });
});

describe("negotiate (ADR 0069)", () => {
  const hello = (versions: number[], features: string[] = []) => ({ t: "hello" as const, versions, features, device: "d", workspace: "w" });
  it("picks highest shared version and shared features", () => {
    expect(negotiate([1, 2], [2, 3])).toBe(2);
    const a = answer(hello([1, 2], ["text", "x"]), ["text", "blobs"]);
    expect(a.ok && a.welcome).toMatchObject({ version: 1, features: ["text"] });
  });
  it("no shared version: plain update-needed message", () => {
    const a = answer(hello([2, 3]));
    expect(a).toMatchObject({ ok: false });
    expect(!a.ok && a.message).toMatch(/Update this device/);
  });
  it("dropped versions refused", () => {
    expect(withoutDropped([1, 2], [{ version: 1, replacedBy: 2, announced: "2.7.0", dropAfterRelease: "2.9.0", notice: "" }], "2.9.1")).toEqual([2]);
    expect(withoutDropped([1, 2], [{ version: 1, replacedBy: 2, announced: "2.7.0", dropAfterRelease: "2.9.0", notice: "" }], "2.8.0")).toEqual([1, 2]);
  });
  it("unknown fields and types are kept", () => {
    const e = readEnvelope({ v: 2, t: "future", id: "1", ts: 1, body: {}, newField: { a: 1 } })!;
    expect(e.t).toBe("future");
    expect(forward(e, { ts: 2 })).toMatchObject({ newField: { a: 1 }, ts: 2 });
    expect(readEnvelope("junk")).toBeUndefined();
  });
});

import { climbRace } from "../packages/sync/net/race";
describe("climbRace", () => {
  it("first route to finish a round wins", async () => {
    const r = await climbRace(["relay", "nostr"], { relay: async () => { await new Promise((x) => setTimeout(x, 50)); return true; }, nostr: async () => true });
    expect(r).toMatchObject({ via: "nostr", tried: 2 });
    expect((await climbRace(["relay"], { relay: async () => false })).via).toBeUndefined();
  });
});
