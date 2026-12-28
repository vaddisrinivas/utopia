// @no-shell
import { beforeEach, describe, expect, it } from "vitest";
import { byRtt, climbRace, forgetRtt, race } from "@utopia/sync/net/race";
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

describe("climbRace", () => {
  it("first route to finish a round wins", async () => {
    const r = await climbRace(["relay", "nostr"], { relay: async () => { await new Promise((x) => setTimeout(x, 50)); return true; }, nostr: async () => true });
    expect(r).toMatchObject({ via: "nostr", tried: 2 });
    expect((await climbRace(["relay"], { relay: async () => false })).via).toBeUndefined();
  });
  it("skips what isn't set up, and goes on past a failure or a miss", async () => {
    const fails: string[] = [];
    const run = {
      nearby: async () => false, // nobody near
      peers: () => undefined, // not set up
      relay: () => Promise.reject(new Error("down")),
      nostr: async () => true,
    };
    expect(await climbRace(["nearby", "peers", "relay", "nostr", "folder"], run, (r) => fails.push(r))).toEqual({ via: "nostr", tried: 3 });
    expect(fails).toEqual(["relay"]);
  });
  it("every route failing gives the first error in the person's order; none set up gives neither", async () => {
    const r = await climbRace(["relay", "folder"], { relay: async () => { await new Promise((x) => setTimeout(x, 20)); throw new Error("a"); }, folder: () => Promise.reject(new Error("b")) });
    expect((r.error as Error).message).toBe("a");
    expect(await climbRace(["relay"], {})).toEqual({ tried: 0 });
  });
});
