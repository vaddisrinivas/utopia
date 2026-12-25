// @vitest-environment jsdom
// @no-shell
// ADR 0047: capability tokens: signed, scoped, expiring, revocable, narrowing only; checked in run().
import { assert, constantFrom, integer, option, property, uniqueArray } from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keygen } from "@utopia/spec/sign";
import { DAY, MAX_TTL, mint, revoke, revoked, verify } from "@utopia/spec/tokens";

vi.mock("@utopia/runner/headless", () => ({ runHeadless: async () => ({ ok: true, text: "done" }) }));
const { run, offer, clear } = await import("@utopia/runtime/capabilities");
const owner = keygen(), guest = keygen(), other = keygen(), stranger = keygen(), T0 = 1_700_000_000_000, roots = [owner.key];
beforeEach(() => localStorage.clear());
const ok = (t: string, now = T0 + 1) => verify(t, { roots, now });

describe("tokens", () => {
  it("a good token verifies, and names who may use it", () => {
    const t = mint({ secret: owner.secret, to: guest.key, caps: ["notes.add"], now: T0 });
    expect(ok(t)).toMatchObject({ ok: true, root: owner.key, aud: guest.key });
    expect(verify(t, { roots, aud: other.key, now: T0 + 1 })).toMatchObject({ ok: false, text: expect.stringMatching(/someone else/) });
  });
  it("lasts a day by default and never more than seven", () => {
    const d = ok(mint({ secret: owner.secret, to: guest.key, caps: ["a.b"], now: T0 }));
    expect(d.ok && d.exp - T0).toBe(DAY);
    const long = ok(mint({ secret: owner.secret, to: guest.key, caps: ["a.b"], ttl: 30 * DAY, now: T0 }));
    expect(long.ok && long.exp - T0).toBe(MAX_TTL);
  });
  it("expires, and is not valid early", () => {
    const t = mint({ secret: owner.secret, to: guest.key, caps: ["a.b"], ttl: 1000, now: T0 });
    expect(ok(t, T0 + 999).ok).toBe(true);
    expect(ok(t, T0 + 1000)).toMatchObject({ ok: false, text: expect.stringMatching(/expired/) });
    expect(ok(t, T0 - 1)).toMatchObject({ ok: false, text: expect.stringMatching(/isn't valid yet/) });
  });
  it("revocation: the token and what was delegated from it stop working", () => {
    vi.useFakeTimers(); vi.setSystemTime(T0 + 1);
    const t = mint({ secret: owner.secret, to: guest.key, caps: ["a.*"], now: T0 }), c = mint({ secret: guest.secret, to: other.key, caps: ["a.b"], parent: t, now: T0 }), now = T0 + 1;
    expect(ok(c, now).ok).toBe(true);
    revoke(t);
    expect(ok(t, now)).toMatchObject({ ok: false, text: expect.stringMatching(/withdrawn/) });
    expect(ok(c, now)).toMatchObject({ ok: false, text: expect.stringMatching(/withdrawn/) });
    vi.useRealTimers();
  });
  it("a withdrawn pass stays withdrawn when the clock was ahead for a while: another one withdrawn, or a sync, meanwhile", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: T0 + 1 });
    for (const meanwhile of [() => revoke(mint({ secret: owner.secret, to: other.key, caps: ["a.b"] })), () => revoked.take({}), () => revoked.take(revoked.list())]) {
      vi.setSystemTime(T0 + 1); localStorage.removeItem("utopia:revoked");
      const t = mint({ secret: owner.secret, to: guest.key, caps: ["a.b"], now: T0 });
      revoke(t);
      vi.setSystemTime(T0 + 366 * DAY); meanwhile();
      vi.setSystemTime(T0 + 2);
      expect(ok(t, T0 + 2)).toMatchObject({ ok: false, text: expect.stringMatching(/withdrawn/) });
    }
    vi.useRealTimers();
  });
  it("the list ends: past its size those whose pass ends first go, and what isn't a time is left out", () => {
    localStorage.removeItem("utopia:revoked");
    revoked.take({ ...Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`n${i}`, T0 + i])), odd: "x" as never });
    const l = revoked.list();
    expect([Object.keys(l).length, "n0" in l, "n1" in l, "n2000" in l, "odd" in l]).toEqual([2000, false, true, true, false]);
    localStorage.removeItem("utopia:revoked");
  });
  it("tampering and a foreign signer are refused", () => {
    const t = mint({ secret: owner.secret, to: guest.key, caps: ["a.b"], now: T0 }), j = JSON.parse(t);
    expect(ok(JSON.stringify({ ...j, att: [{ ...j.att[0], with: "*" }] })).ok).toBe(false);
    expect(ok(JSON.stringify({ ...j, exp: j.exp + DAY })).ok).toBe(false);
    expect(ok(mint({ secret: stranger.secret, to: guest.key, caps: ["a.b"], now: T0 }))).toMatchObject({ ok: false, text: expect.stringMatching(/one of your devices/) });
    expect(ok("nonsense").ok).toBe(false);
  });
  it("a child issued by someone who wasn't the parent's audience is refused", () => {
    const t = mint({ secret: owner.secret, to: guest.key, caps: ["a.b"], now: T0 });
    expect(ok(mint({ secret: stranger.secret, to: other.key, caps: ["a.b"], parent: t, now: T0 })).ok).toBe(false);
  });
  const name = constantFrom("a.x", "a.y", "b.x", "a.*", "b.*");
  it("property: a delegated token is accepted only if it narrows (caps, app, time)", () => {
    assert(property(uniqueArray(name, { minLength: 1, maxLength: 3 }), uniqueArray(name, { minLength: 1, maxLength: 3 }), option(constantFrom("a", "b"), { nil: undefined }), option(constantFrom("a", "b"), { nil: undefined }), integer({ min: 1, max: 5 }), integer({ min: 1, max: 5 }), (pc, cc, pa, ca, pt, ct) => {
      const parent = mint({ secret: owner.secret, to: guest.key, caps: pc, scope: { app: pa }, ttl: pt * 1000, now: T0 });
      const child = mint({ secret: guest.secret, to: other.key, caps: cc, scope: { app: ca }, ttl: ct * 1000, parent, now: T0 });
      const covered = (h: string, w: string) => h === w || (h.endsWith(".*") && w.startsWith(h.slice(0, -1)));
      const narrows = ct <= pt && cc.every((w) => pc.some((h) => covered(h, w))) && (!pa || pa === ca);
      expect(ok(child, T0 + 1).ok).toBe(narrows);
    }), { numRuns: 300 });
  });
});

describe("run() with a token", () => {
  const caller = { kind: "guest" as const, id: guest.key };
  const go = (token?: string, cap = "notes.add", now = T0 + 1) => { vi.setSystemTime(now); return run({ cap, caller, declared: true, token, roots, session: "s1" }); };
  beforeEach(() => { vi.useFakeTimers(); clear(); });
  it("lets a covered call through and refuses the rest in plain words", async () => {
    const t = mint({ secret: owner.secret, to: guest.key, caps: ["notes.add"], scope: { session: "s1" }, now: T0 });
    expect((await go(t)).ok).toBe(true);
    expect(await go(t, "notes.list")).toMatchObject({ ok: false, text: expect.stringMatching(/doesn't allow/) });
    expect(await go(t, "notes.add", T0 + 2 * DAY)).toMatchObject({ ok: false, text: expect.stringMatching(/expired/) });
    vi.setSystemTime(T0 + 1);
    expect(await run({ cap: "notes.add", caller, declared: true, token: t, roots, session: "s2" })).toMatchObject({ ok: false, text: expect.stringMatching(/session/) });
    expect(await run({ cap: "notes.add", caller: { kind: "guest", id: other.key }, declared: true, token: t, roots })).toMatchObject({ ok: false });
    revoke(t);
    expect(await go(t)).toMatchObject({ ok: false, text: expect.stringMatching(/withdrawn/) });
    expect(JSON.parse(localStorage.getItem("utopia:permaudit")!)[0]).toMatchObject({ app: guest.key, perm: "pass:notes.add", on: false });
  });
  it("covers plugin capabilities too; an app needs no pass, a guest without one is refused", async () => {
    offer({ id: "p.hi", perm: null, args: { safeParse: (x: unknown) => ({ success: true, data: x }) } as never, run: () => "hi" });
    expect(await go(undefined, "p.hi")).toMatchObject({ ok: false, text: expect.stringMatching(/needs a pass/) });
    expect(await run({ cap: "p.hi", caller: { kind: "app", id: "x" } })).toMatchObject({ ok: true, value: "hi" });
    expect(await go(mint({ secret: stranger.secret, to: guest.key, caps: ["p.hi"], now: T0 }), "p.hi")).toMatchObject({ ok: false });
    expect((await run({ cap: "notes.add", caller: { kind: "app", id: "notes" } })).ok).toBe(true);
  });
});

describe("a corrupt revocation list", () => {
  it("refuses every pass, keeps the raw value, and is not overwritten", () => {
    const t = mint({ secret: owner.secret, to: guest.key, caps: ["notes.add"], now: T0 });
    localStorage.setItem("utopia:revoked", "{oops");
    expect(ok(t)).toMatchObject({ ok: false, text: expect.stringMatching(/revoked passes/) });
    revoked.take({ n: T0 + DAY * 2 });
    expect(localStorage.getItem("utopia:revoked")).toBe("{oops");
  });
});
