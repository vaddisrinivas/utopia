// @vitest-environment jsdom
// ADR 0043/0044/0047, finished: guests get a pass when the owner lets them in; it is limited to their role; the owner's own devices' passes verify; an invite's uses are counted.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { approve, enable, publish, requests, roots, round, signer, type Keep, type Rooms, type State } from "../packages/sync/devicekeys";
import { make, read, spend } from "../packages/sync/invite";
import { joinShare, newShare, passOf, passes, sessionId, shareText } from "../packages/sync/shared";
import { keygen, keyOf } from "../packages/sync/sign";
import { DAY, mint, revoke, trust } from "../packages/sync/tokens";

vi.mock("../packages/runner/headless", () => ({ runHeadless: async () => ({ ok: true, text: "done" }) }));
const { run } = await import("../packages/runtime/capabilities");
const T0 = 1_800_000_000_000;
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ["Date"], now: T0 }); trust.roots = () => []; });

/** An owner, one guest let in as `role`, and what the guest holds. */
const guest = (role: "editor" | "viewer") => {
  const c = newShare("http://relay", "notes"), j = { ...joinShare(shareText(c)), name: "Gus" };
  const members = passes(c, { [c.me]: { role: "owner", key: c.owner }, [j.me]: { role, key: keyOf(j.key) } }, c.key, T0);
  return { c, j, members, token: passOf({ members }, j)!, caller: { kind: "guest" as const, id: keyOf(j.key) } };
};
const go = (g: ReturnType<typeof guest>, cap: string, o: { token?: string; now?: number } = {}) => { vi.setSystemTime(o.now ?? T0 + 1); return run({ cap, caller: g.caller, declared: true, token: "token" in o ? o.token : g.token, session: sessionId(g.c) }); };

describe("a guest's pass", () => {
  it("is refused with no pass, and with every pass while no root is wired (fail closed)", async () => {
    const g = guest("editor");
    expect(await go(g, "notes.add", { token: undefined })).toMatchObject({ ok: false, text: expect.stringMatching(/needs a pass/) });
    expect(await go(g, "notes.add")).toMatchObject({ ok: false, text: expect.stringMatching(/wasn't issued/) });
  });
  it("works once the owner's share is a root; expires; is withdrawn by revoke", async () => {
    const g = guest("editor");
    trust.roots = () => [g.c.owner];
    expect((await go(g, "notes.add")).ok).toBe(true);
    expect(await go(g, "notes.add", { now: T0 + 2 * DAY })).toMatchObject({ ok: false, text: expect.stringMatching(/expired/) });
    revoke(g.token);
    expect(await go(g, "notes.add")).toMatchObject({ ok: false, text: expect.stringMatching(/withdrawn/) });
  });
  it("is limited to its role, to its app and to its session", async () => {
    const e = guest("editor"), v = guest("viewer");
    trust.roots = () => [e.c.owner, v.c.owner];
    expect((await go(e, "notes.add")).ok).toBe(true);
    expect(await go(e, "other.add")).toMatchObject({ ok: false });
    expect(await go(v, "notes.add")).toMatchObject({ ok: false, text: expect.stringMatching(/doesn't allow/) });
    expect(await go(e, "notes.add", { token: v.token })).toMatchObject({ ok: false }); // another guest's pass names another key
    expect(await run({ cap: "notes.add", caller: e.caller, declared: true, token: e.token, session: "elsewhere" })).toMatchObject({ ok: false, text: expect.stringMatching(/session/) });
  });
  it("is sealed to the guest, renewed before it ends, and re-made when the role changes", () => {
    const g = guest("editor"), other = joinShare(shareText(g.c));
    expect(passOf({ members: g.members }, other)).toBeNull();
    expect(passes(g.c, g.members, g.c.key, T0 + 1000)).toEqual(g.members); // nothing to do yet: the roster doesn't churn
    expect(passes(g.c, g.members, g.c.key, T0 + 20 * 36e5)[g.j.me].pass).not.toBe(g.members[g.j.me].pass); // under six hours left: renewed
    const viewer = passes(g.c, { ...g.members, [g.j.me]: { ...g.members[g.j.me], role: "viewer" } }, g.c.key, T0 + 1);
    expect(viewer[g.j.me].pass).not.toBe(g.members[g.j.me].pass);
  });
});

describe("this person's own devices", () => {
  const relay = () => {
    const boxes = new Map<string, { rev: number; blob?: string }>();
    const io: Rooms = (s) => { const b = boxes.get(s.id) ?? boxes.set(s.id, { rev: 0 }).get(s.id)!; return { get: async () => ({ rev: b.rev, blob: b.blob }), put: async (rev, blob) => (rev !== b.rev ? false : (b.rev++, (b.blob = blob), true)) }; };
    return io;
  };
  const keep = (): Keep & { s: State | null } => { const k = { s: null as State | null, get: () => k.s, set: (s: State | null) => void (k.s = s) }; return k; };
  const facts = { id: "local", name: "Phone", roles: ["screen" as const], surfaces: ["screen" as const], input: ["touch"], screen: { w: 800, h: 400 } };
  it("sign passes that every device in the ring accepts, and nobody else's do", async () => {
    const io = relay(), a = keep(), b = keep(), code = "fold-ring-code-aaaa";
    await enable(a, code, io, "Mac");
    await round(b, code, io, "Phone");
    await approve(a, io, (await requests(a.s!, io))[0].id);
    await round(b, code, io, "Phone");
    await publish(a, io, { ...facts, name: "Mac" });
    await publish(b, io, facts);
    await round(a, code, io, "Mac");
    expect(roots(a.s)).toHaveLength(2);
    const stranger = keygen(), g = keygen();
    trust.roots = () => roots(a.s);
    const t = (secret: string) => mint({ secret, to: g.key, caps: ["notes.*"], now: T0 });
    for (const who of [a, b]) expect((await run({ cap: "notes.add", caller: { kind: "guest", id: g.key }, declared: true, token: t(signer(who.s)!) })).ok).toBe(true);
    expect(await run({ cap: "notes.add", caller: { kind: "guest", id: g.key }, declared: true, token: t(stranger.secret) })).toMatchObject({ ok: false });
  });
});

describe("invites", () => {
  const secret = keygen().secret, base = { session: "s", app: "notes", transport: "eventual" as const, secret, now: T0 };
  it("count their uses: an editor invite lets one person in, a viewer invite any number, an expired one none", () => {
    const one = make({ ...base, role: "editor" }).invite, many = make({ ...base, role: "viewer" }).invite;
    spend(one.id, T0 + 1);
    expect(() => spend(one.id, T0 + 2)).toThrow(/already used/);
    for (let i = 0; i < 5; i++) spend(many.id, T0 + 1);
    const late = make({ ...base, role: "editor" }).invite;
    expect(() => spend(late.id, T0 + 16 * 60_000)).toThrow(/expired/);
    expect(() => spend("never-made-here")).not.toThrow(); // an old link or another device's invite isn't counted
  });
  it("old share links and live codes still read and join", () => {
    const c = newShare("http://relay", "notes"), old = `utopia-share:${JSON.stringify({ relay: c.relay, code: c.code, app: "notes", owner: c.owner })}`;
    expect(joinShare(old)).toMatchObject({ app: "notes", owner: c.owner, role: "viewer" });
    expect(joinShare(old).inv).toBeUndefined();
    expect(joinShare(shareText(c)).inv).toBeTruthy();
    expect(read("utopia-live:http://r#ABCD-EFGH-JKMN")).toMatchObject({ legacy: true, transport: "realtime" });
  });
});
