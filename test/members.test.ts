// @no-shell
// The member list of a shared app only moves forward (ADR 0116): a demoted or removed person does not come back through someone who was offline.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Members, Role } from "@utopia/runtime/session/session";
import * as crdt from "@utopia/runtime/session/crdt";
import { sign } from "@utopia/runtime/session/invite";
import { clone } from "@utopia/util/json"; // as a device keeps a base: JSON (a base also carries `cells`, a function, which structuredClone refuses)
import { joinShare, newShare, roleOf, rotate, shareText, slice, syncShare, within, type Share, type Slice } from "@utopia/runtime/session/shared";
import { seal, space } from "@utopia/runtime/session/sync";

const APP = "todo";
type Data = Record<string, unknown>;
type Dev = { c: Share; base: Slice; data: Data };
const lib = (data: Data) => ({ order: [APP], apps: { [APP]: { name: "Todo", utopia: { id: APP } } }, data: { [APP]: data }, signers: {} });

describe("the member list only moves forward", () => {
  let relay = "";
  let server: { close(): void };
  beforeAll(async () => {
    process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-members-"));
    // @ts-expect-error tsx-only script path
    const { relay: r } = await import("../scripts/relay.mts");
    await new Promise<void>((ok) => r.listen(0, ok));
    relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
    server = r;
  });
  afterAll(() => server.close());

  const sync = async (d: Dev, members?: Members) => {
    d.base = await syncShare(d.c, d.base, { ...lib(d.data), ...(members && { members }) });
    d.data = (within(lib(d.data), APP, slice(d.base, APP)).data[APP] ?? d.data) as Data;
    const r = roleOf(d.base, d.c);
    if (r) d.c.role = r;
  };
  const owner = async (): Promise<Dev> => { const o: Dev = { c: newShare(relay, APP), base: {}, data: { note: "v0" } }; await sync(o); return o; };
  const join_ = async (o: Dev, name: string, role: Exclude<Role, "owner">): Promise<Dev> => {
    const d: Dev = { c: { ...joinShare(shareText(o.c)), name }, base: {}, data: {} };
    await sync(d); await sync(o);
    await sync(o, { ...o.base.members, [d.c.me]: { role, key: o.base.asks![d.c.me].key, name } });
    await sync(d);
    expect(roleOf(d.base, d.c)).toBe(role);
    return d;
  };
  const setRole = (o: Dev, who: Dev, role: Exclude<Role, "owner">) => sync(o, { ...o.base.members, [who.c.me]: { ...o.base.members![who.c.me], role } });
  /** What a changed app can do with what it holds: write its own signed push, with an older member list, over a space. Its edits are stamped now, as every version's are, so they win if the push is heard. */
  const push = async (from: Dev, code: string, old: Slice, data: Data) => {
    const s = space(code), got = (await (await fetch(`${relay}/s/${s.id}`)).json()) as { rev: number };
    const st = crdt.seed(lib(from.data));
    crdt.edit(st, lib(from.data), lib({ ...from.data, ...data }), () => Date.now());
    const signed = JSON.stringify({ ...crdt.wire(st), members: old.members, roster: old.roster, ...((old as { head?: unknown }).head ? { head: (old as { head?: unknown }).head } : {}) });
    const e = { signed, by: from.c.me, sig: sign(from.c.key, `${s.id}:${got.rev + 1}:${signed}`) };
    const res = await fetch(`${relay}/s/${s.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev: got.rev, blob: seal(s.key, e, s.id, got.rev + 1) }) });
    expect(res.ok).toBe(true);
  };

  it("a demotion holds when the demoted device syncs from an old list", async () => {
    const o = await owner(), ed = await join_(o, "ed", "editor"), third = await join_(o, "third", "viewer");
    await sync(ed);
    await setRole(o, ed, "viewer");
    await sync(third);
    ed.data = { ...ed.data, note: "after-demotion" };
    await sync(ed);
    await sync(third); await sync(o);
    expect([third.base.members![ed.c.me].role, o.base.members![ed.c.me].role, third.data.note, o.data.note, ed.c.role]).toEqual(["viewer", "viewer", "v0", "v0", "viewer"]);
  });

  it("an old member list replayed over the space is refused, also by a member who was offline at the demotion", async () => {
    const o = await owner(), ed = await join_(o, "ed", "editor"), off = await join_(o, "off", "editor");
    await sync(ed);
    const old = clone(ed.base);
    await setRole(o, ed, "viewer"); // `off` does not sync now
    await push(ed, o.c.code, old, { note: "replayed" });
    await sync(off);
    expect([off.base.members![ed.c.me].role, off.data.note]).toEqual(["viewer", "v0"]);
    await push(ed, o.c.code, old, { note: "replayed" });
    await sync(o);
    expect([o.base.members![ed.c.me].role, o.data.note]).toEqual(["viewer", "v0"]);
  });

  it("someone removed while others were offline does not come back through the old space", async () => {
    const o = await owner(), gone = await join_(o, "gone", "editor"), stayer = await join_(o, "stayer", "editor");
    await sync(gone);
    const old = clone(gone.base), oldCode = o.c.code;
    stayer.data = { ...stayer.data, mine: "made-offline-before" };
    const { share, base } = await rotate(o.c, { ...lib(o.data), members: o.base.members, head: (o.base as { head?: never }).head } as Slice, [gone.c.me]);
    o.c = share; o.base = base;
    await push(gone, oldCode, old, { note: "v0", planted: "by-removed" }); // the close marker is gone
    await sync(stayer);
    expect([stayer.c.code, stayer.data.planted, stayer.base.members![gone.c.me]]).toEqual([share.code, undefined, undefined]);
    stayer.data = { ...stayer.data, private: "after-removal" };
    await sync(stayer); await sync(o);
    expect([o.data.mine, o.data.private, o.data.planted]).toEqual(["made-offline-before", "after-removal", undefined]);
    gone.base = old;
    await sync(gone).catch(() => undefined);
    expect(gone.data.private).toBeUndefined();
    // added again: a new invite is a new membership, with the new code
    const again = await join_(o, "gone", "editor");
    expect([again.c.code, again.data.private]).toEqual([share.code, "after-removal"]);
  });

  it("two of the owner's devices: a change made from an older list is added to the newer one", async () => {
    const o = await owner(), ed = await join_(o, "ed", "editor"), v = await join_(o, "v", "viewer");
    const two: Dev = { c: { ...o.c }, base: clone(o.base), data: clone(o.data) };
    await setRole(o, ed, "viewer");
    await setRole(two, v, "editor"); // `two` has not seen the demotion
    await sync(o);
    expect([o.base.members![ed.c.me].role, o.base.members![v.c.me].role]).toEqual(["viewer", "editor"]);
  });

  it("a share made before numbered lists keeps its members and data", async () => {
    const o = await owner(), ed = await join_(o, "ed", "editor");
    ed.data = { ...ed.data, kept: "yes" };
    await sync(ed); await sync(o);
    for (const d of [o, ed]) delete (d.base as { head?: unknown }).head; // as an older Utopia stored it
    await sync(o); await sync(ed);
    expect([ed.base.members![ed.c.me].role, ed.data.kept, o.data.kept]).toEqual(["editor", "yes", "yes"]);
  });

  it("an editor on an older Utopia, which sends no number, is still heard; once demoted it is not", async () => {
    const o = await owner(), ed = await join_(o, "ed", "editor");
    await sync(ed); await sync(o);
    const old = { members: ed.base.members, roster: ed.base.roster } as Slice;
    await push(ed, o.c.code, old, { note: "from-older" });
    await sync(o);
    expect(o.data.note).toBe("from-older");
    await setRole(o, ed, "viewer");
    await push(ed, o.c.code, old, { note: "from-older-again" });
    await sync(o);
    expect([o.base.members![ed.c.me].role, o.data.note]).toEqual(["viewer", "from-older"]);
  });

  it("with every owner device lost, nobody else can change the list and members keep their copy", async () => {
    const o = await owner(), ed = await join_(o, "ed", "editor"), v = await join_(o, "v", "viewer");
    await sync(ed);
    await sync(ed, { ...ed.base.members, [v.c.me]: { ...ed.base.members![v.c.me], role: "editor" } });
    await sync(v);
    expect([v.base.members![v.c.me].role, v.data.note]).toEqual(["viewer", "v0"]);
  });
});
