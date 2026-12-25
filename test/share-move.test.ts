// @no-shell
// A share that moves to a new code (ADR 0167): two of the owner's devices at once, a move cut off, a member back after months, and an old space that can't be read.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { sign } from "@utopia/runtime/session/invite";
import { joinShare, newShare, rotate, shareText, slice, syncShare, type Share, type Slice } from "@utopia/runtime/session/shared";
import { type Members } from "@utopia/runtime/session/session";
import * as v287 from "./fixtures/v287/sync.mjs";
import { httpIo, open, seal, space } from "@utopia/runtime/session/sync";

type Row = { id: string; t: string };
const lib = (items: Row[], more = {}) => ({ order: ["g"], apps: { g: { name: "G", utopia: { id: "g" } } }, data: { g: { items, ...more } }, signers: {} }) as unknown as Slice;
const rows = (s: Slice) => (s.data?.g as { items: Row[] } | undefined)?.items ?? [];
const texts = (s: Slice) => rows(s).map((i) => i.t).sort();
const plus = (s: Slice, id: string, t: string): Slice => ({ ...slice(s, "g"), data: { g: { ...(s.data!.g as object), items: [...rows(s), { id, t }] } } }) as Slice;
let relay = "", dir = "", server: { close(): void };
beforeAll(async () => {
  dir = process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-move-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`; server = r;
});
afterAll(() => server.close());
const forget = (id: string) => rmSync(join(dir, `${id}.json`)); // throws when it isn't there: the test must remove something real
const holds = async (id: string) => ((await (await fetch(`${relay}/s/${id}`)).json()) as { rev: number }).rev > 0;

/** An owner, two editors, and what each of them holds. */
async function three() {
  const owner = newShare(relay, "g"), ann = joinShare(shareText(owner)), bob = joinShare(shareText(owner));
  let base = await syncShare(owner, {}, lib([{ id: "1", t: "Milk" }]));
  await syncShare(ann, {}, {}); await syncShare(bob, {}, {});
  base = await syncShare(owner, base, slice(base, "g"));
  const members: Members = { ...base.members, ...Object.fromEntries(Object.entries(base.asks!).map(([k, a]) => [k, { role: "editor" as const, key: a.key }])) };
  base = await syncShare(owner, base, { ...slice(base, "g"), members });
  return { owner, ann, bob, base, annBase: await syncShare(ann, {}, {}), bobBase: await syncShare(bob, {}, {}) };
}
const go = (c: Share, b: Slice, mine = slice(b, "g")) => syncShare(c, b, mine);

describe("two of the owner's devices move the share at the same moment", () => {
  it("they end on one code, and what each had is there", async () => {
    const { owner, base, ann, annBase } = await three(), second = { ...owner };
    const [a, b] = await Promise.all([rotate(owner, { ...plus(base, "2", "Eggs"), members: base.members, head: base.head }, [], base), rotate(second, { ...plus(base, "3", "Tea"), members: base.members, head: base.head }, [], base)]);
    expect(b.share.code).toBe(a.share.code);
    expect(a.share.code).not.toBe(owner.code);
    await go(a.share, a.base); const last = await go(b.share, b.base);
    expect(texts(last)).toEqual(["Eggs", "Milk", "Tea"]);
    expect(texts(await go(ann, annBase))).toEqual(["Eggs", "Milk", "Tea"]);
  });
  it("the one that comes later follows; it does not read the move as the end of its share", async () => {
    const { owner, base } = await three(), second = { ...owner };
    const moved = await rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [], base);
    const got = await go(second, base, plus(base, "2", "Eggs"));
    expect(second.code).toBe(moved.share.code);
    expect(second.role).toBe("owner");
    expect(texts(got)).toEqual(["Eggs", "Milk"]);
  });
  it("a move that was cut off after the close ends on the same code when it is done again", async () => {
    const { owner, base, ann, annBase } = await three();
    const part = { ...slice(base, "g"), members: base.members, head: base.head };
    const first = await rotate({ ...owner }, part, [], base); // its answer never reached the disk: this device still holds the old code
    const again = { ...owner }, got = await go(again, base);
    expect(again.code).toBe(first.share.code);
    expect(texts(got)).toEqual(["Milk"]);
    await go(ann, annBase);
    expect(ann.code).toBe(first.share.code);
  });
});

describe("a member back after months with changes that were never sent", () => {
  it("follows from its box when the relay has forgotten the closed space", async () => {
    const { owner, bob, base, bobBase } = await three(), old = space(owner.code).id;
    const moved = await rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [], base);
    forget(old);
    expect(texts(await go(bob, bobBase, plus(bobBase, "9", "Bob's")))).toEqual(["Bob's", "Milk"]);
    expect(bob.code).toBe(moved.share.code);
    expect(await holds(old)).toBe(false);
    expect(texts(await go(moved.share, moved.base))).toEqual(["Bob's", "Milk"]);
  });
  it("with everything gone it doesn't start the old space again, and says so instead of ending quietly", async () => {
    const { owner, bob, bobBase } = await three(), old = space(owner.code).id;
    for (const f of (await import("node:fs")).readdirSync(dir).filter((x) => x.endsWith(".json"))) rmSync(join(dir, f));
    const seen = { get: () => 5, set: () => undefined, had: () => false }; // as device.ts passes it for a member
    await expect(syncShare(bob, bobBase, plus(bobBase, "9", "Bob's"), undefined, seen)).rejects.toThrow();
    expect(await holds(old)).toBe(false); // it had read revisions there before, so an empty answer is a loss, not a start
  });
});

/** A share as 2.8.7 made and left it: an owner, an editor in step, and both as they stand. */
async function from287(more: object = {}) {
  const o = { ...v287.shared.newShare(relay, "g"), name: "Olga" }, m = { ...v287.shared.joinShare(v287.shared.shareText(o)), name: "Max" }, one = lib([{ id: "1", t: "Milk" }], more);
  let ob = await v287.shared.syncShare(o, {}, one), mb = await v287.shared.syncShare(m, {}, {});
  ob = await v287.shared.syncShare(o, ob, one);
  ob = await v287.shared.syncShare(o, ob, { ...one, members: { ...ob.members, [m.me]: { role: "editor", key: ob.asks![m.me].key, name: "Max" } } });
  mb = await v287.shared.syncShare(m, mb, slice(mb, "g"));
  expect(texts(mb)).toEqual(["Milk"]);
  return { o, m, ob, mb };
}
const yes = (c: Share): Share => ({ ...c, moving: true });
describe("a share from 2.8.7", () => {
  it("rests until the owner says so; then the people in it follow by themselves with what they had not sent", async () => {
    const { o, m, ob, mb } = await from287(), old = o.code;
    await expect(go(o, ob, plus(ob, "2", "Eggs"))).rejects.toThrow(/paused/);
    await expect(go(m, mb, plus(mb, "3", "Tea"))).rejects.toThrow(/older Utopia/);
    const c = yes(o);
    expect(texts(await go(c, ob, plus(ob, "2", "Eggs")))).toEqual(["Eggs", "Milk"]);
    expect([c.v, c.moving, c.code === old]).toEqual([2, undefined, false]);
    expect(texts(await go(m, mb, plus(mb, "3", "Tea")))).toEqual(["Eggs", "Milk", "Tea"]);
    expect(m.code).toBe(c.code);
    await expect(joinAt(o, old)).rejects.toThrow(/closed/); // the old link has ended
  });
  it("cut off at any write, the next round goes on and ends on one code with everything there", async () => {
    let writes = 0; // counted by a first pass that is not cut
    for (let cut = -1; cut < writes; cut++) {
      const { o, m, ob, mb } = await from287(), c = yes(o), real = globalThis.fetch, mine = plus(ob, "2", "Eggs");
      let n = 0;
      globalThis.fetch = ((u: string, i?: RequestInit) => (i?.method === "PUT" && n++ === cut ? Promise.reject(new Error("offline")) : real(u, i))) as typeof fetch;
      let b = ob;
      try { b = await go(c, ob, mine); } catch (e) { expect(String(e)).toContain("offline"); expect(c.moving).toBe(true); } finally { globalThis.fetch = real; }
      writes = Math.max(writes, n);
      b = await go(c, b, b === ob ? mine : slice(b, "g"));
      expect(c.moving, `cut at write ${cut}`).toBeUndefined();
      expect(texts(await go(m, mb)), `cut at write ${cut}`).toEqual(["Eggs", "Milk"]);
      expect(m.code).toBe(c.code);
    }
    expect(writes).toBeGreaterThanOrEqual(4); // the new space, the close, the member's word, the owner's own
  }, 60_000);
  it("the owner's second device follows, also when it was the one still on 2.8.7 and closed the old space", async () => {
    const { o, m, ob, mb } = await from287(), c = yes(o), late = { ...o };
    await go(c, ob);
    await v287.shared.close({ ...o }); // "Stop sharing" on the old device: over whatever is there, without a word to anyone
    expect(texts(await go(m, mb, plus(mb, "3", "Tea")))).toEqual(["Milk", "Tea"]);
    expect(texts(await go(late, ob, plus(ob, "4", "Rice")))).toEqual(["Milk", "Rice", "Tea"]);
    expect([m.code, late.code]).toEqual([c.code, c.code]);
  });
  it("a removal by the owner's device on 2.8.7 after the move leads nobody back, and that device joins the move once updated", async () => {
    const { o, m, ob, mb } = await from287(), c = yes(o);
    let base = await go(c, ob), theirs = await go(m, mb);
    const back = await v287.shared.rotate({ ...o }, { ...slice(ob, "g"), members: ob.members, head: ob.head, roster: ob.roster }, []); // moves the old space on to a code of its own and tells the members
    expect(back.share.code).not.toBe(c.code);
    theirs = await go(m, theirs, plus(theirs, "3", "Tea"));
    expect(m.code).toBe(c.code);
    const updated = back.share as Share;
    expect(texts(await go(updated, back.base, plus(back.base, "4", "Rice")))).toEqual(["Milk", "Rice", "Tea"]);
    expect(updated.code).toBe(c.code);
    base = await go(c, base);
    expect(texts(base)).toEqual(["Milk", "Rice", "Tea"]);
  });
});
/** On 2.8.7: Olga lets in `names` one after the other, as editors; each synced last when it was let in, so each knows only who came before. */
async function lineUp(...names: string[]) {
  const L = v287.shared, o = { ...L.newShare(relay, "g"), name: "Olga" }, one = lib([{ id: "1", t: "Milk" }]), who: Record<string, { c: Share; b: Slice }> = {};
  let ob: Slice = await L.syncShare(o, {}, one);
  for (const name of names) {
    const c = { ...L.joinShare(L.shareText(o)), name } as Share;
    await L.syncShare(c, {}, {}); ob = await L.syncShare(o, ob, slice(ob, "g"));
    ob = await L.syncShare(o, ob, { ...slice(ob, "g"), members: { ...ob.members, [c.me]: { role: "editor", key: ob.asks![c.me].key, name } } });
    who[name] = { c, b: await L.syncShare(c, {}, {}) };
  }
  return { L, o: o as Share, ob, who };
}
/** Which of them may still sync, once Olga has moved the share. */
async function stillIn(c: Share, base: Slice, who: { c: Share; b: Slice }[]) {
  for (const x of who) { const at = { ...x.c }; await go(at, x.b).catch(() => undefined); x.c = at; }
  return who.filter((x) => x.c.code === c.code && base.members?.[x.c.me]).map((x) => x.c.name);
}
describe("a list 2.8.7 signed has no number: the owner's own is the one that counts (row 419)", () => {
  it("nobody left; the one let in first wrote last, with the list from back then: all stay in", async () => {
    const { L, o, ob, who } = await lineUp("Tab", "Ben", "Cara"), { Tab, Ben, Cara } = who;
    Tab.b = await L.syncShare(Tab.c, Tab.b, plus(Tab.b, "2", "Eggs"));
    const c = yes(o), base = await go(c, ob);
    expect(texts(base)).toEqual(["Eggs", "Milk"]);
    expect(await stillIn(c, base, [Tab, Ben, Cara])).toEqual(["Tab", "Ben", "Cara"]);
  });
  it("that one left, and the owner hadn't heard: the others stay in, the one who left isn't on the list, Ben's line is there", async () => {
    const { L, o, ob, who } = await lineUp("Tab", "Ben", "Cara"), { Tab, Ben, Cara } = who;
    Ben.b = await L.syncShare(Ben.c, Ben.b, plus(Ben.b, "2", "Ben's"));
    await L.syncShare(Tab.c, Tab.b, slice(Tab.b, "g"), undefined, undefined, true);
    const c = yes(o), base = await go(c, ob);
    expect(texts(base)).toEqual(["Ben's", "Milk"]);
    expect(Object.values(base.members!).map((m) => m.name).sort()).toEqual(["Ben", "Cara", "Olga"]);
    expect(await stillIn(c, base, [Ben, Cara])).toEqual(["Ben", "Cara"]);
  });
  it("somebody taken out on 2.8.7 stays out, though one who followed wrote the list from before into the new space", async () => {
    const { L, o, ob, who } = await lineUp("Xan", "Ben"), { Xan, Ben } = who;
    const cut = await L.rotate(o, { ...slice(ob, "g"), members: ob.members }, [Xan.c.me]);
    Ben.b = await L.syncShare(Ben.c, Ben.b, plus(Ben.b, "2", "Ben's"));
    const c = yes(cut.share as Share), base = await go(c, cut.base);
    expect(texts(base)).toEqual(["Ben's", "Milk"]);
    expect(Object.values(base.members!).map((m) => m.name).sort()).toEqual(["Ben", "Olga"]);
    expect(await stillIn(c, base, [Xan, Ben])).toEqual(["Ben"]);
  });
  it("an editor made a reader on 2.8.7 stays a reader, though somebody wrote the list from before", async () => {
    const { L, o, ob, who } = await lineUp("Xan", "Ben"), { Xan, Ben } = who;
    const now = await L.syncShare(o, ob, { ...slice(ob, "g"), members: { ...ob.members, [Xan.c.me]: { ...ob.members![Xan.c.me], role: "viewer" } } });
    await L.syncShare(Ben.c, Ben.b, plus(Ben.b, "2", "Ben's"));
    const c = yes(o), base = await go(c, now);
    expect(texts(base)).toEqual(["Ben's", "Milk"]);
    expect(base.members![Xan.c.me].role).toBe("viewer");
  });
  it("a phone put back from before Xan was taken out on 2.8.7, Ben having written last: the share ends there, and Xan gets nothing", async () => {
    const { L, o, ob, who } = await lineUp("Xan", "Ben"), { Xan, Ben } = who, c = yes({ ...o });
    await L.rotate(o, { ...slice(ob, "g"), members: ob.members }, [Xan.c.me]);
    Ben.b = await L.syncShare(Ben.c, Ben.b, plus(Ben.b, "2", "Ben's"));
    await expect(go(c, ob)).rejects.toThrow(/closed/);
    const x = { ...Xan.c }; await expect(go(x, Xan.b)).rejects.toThrow(/closed|removed/);
    expect(x.code).toBe(o.code);
  });
  it("a phone put back from before Ben was let in: with its own last copy in the share he stays; else he is out, and what he wrote is there", async () => {
    for (const wrote of [false, true]) {
      const { L, o, ob, who } = await lineUp("Tab", "Ben"), { Tab, Ben } = who, before = { ...ob, members: Object.fromEntries(Object.entries(ob.members!).filter(([k]) => k !== Ben.c.me)) };
      if (wrote) Ben.b = await L.syncShare(Ben.c, Ben.b, plus(Ben.b, "2", "Ben's"));
      const c = yes(o), base = await go(c, before);
      expect(texts(base)).toEqual(wrote ? ["Ben's", "Milk"] : ["Milk"]);
      expect(await stillIn(c, base, [Tab, Ben])).toEqual(wrote ? ["Tab"] : ["Tab", "Ben"]);
    }
  });
});
const joinAt = (o: Share, code: string) => syncShare(joinShare(shareText({ ...o, code })), {}, {});

describe("the old content is read whole before anything moves", () => {
  it("an old space that can't be read stops the move: nothing is closed, nobody is told, the code stays", async () => {
    const { owner, base, ann, annBase } = await three(), old = space(owner.code).id, real = globalThis.fetch;
    for (const answer of [() => new Response("busy", { status: 503 }), () => new Response('{"rev":9,"bl')]) {
      globalThis.fetch = ((u: string, i?: RequestInit) => (String(u).includes(old) && i?.method !== "PUT" ? Promise.resolve(answer()) : real(u, i))) as typeof fetch;
      try { await expect(rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [], base)).rejects.toThrow(); } finally { globalThis.fetch = real; }
    }
    const code = owner.code; await go(ann, annBase);
    expect(ann.code).toBe(code);
    expect(texts(await go(owner, base))).toEqual(["Milk"]);
  });
  // Anyone with an old link can write into the old space. That must not hold up a removal, nor pass for "everything was deleted".
  it.each([["signed by nobody on the list", true], ["sealed with another key", false]])("what a stranger wrote there (%s) neither stops the move nor deletes anything", async (_what, ours) => {
    const { owner, ann, bob, base, annBase } = await three(), s = space(owner.code);
    const { rev } = (await (await fetch(`${relay}/s/${s.id}`)).json()) as { rev: number };
    const res = await fetch(`${relay}/s/${s.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob: seal(ours ? s.key : space(newShare(relay, "g").code).key, { signed: "{}", by: "nobody", sig: "00" }, s.id, rev + 1) }) });
    expect(res.ok).toBe(true);
    const moved = await rotate(owner, { ...slice(base, "g"), members: base.members, head: base.head }, [bob.me], base);
    expect(texts(moved.base)).toEqual(["Milk"]);
    expect(texts(await go(ann, annBase))).toEqual(["Milk"]);
    expect(ann.code).toBe(moved.share.code);
    await expect(go(bob, {}, {})).rejects.toThrow(/removed/);
  });
  it("a new space starts without the half-typed text an older version left in the old one (WS-2)", async () => {
    const { owner, base } = await three(), s = space(owner.code);
    // As 2.8.7 left it: the draft and the scores are cells of the shared content itself, signed by the owner.
    const old = crdt.load(), items = [{ id: "1", t: "Milk" }];
    crdt.edit(old, {}, lib(items, { draft: "half a thought", stats: { best: 7 } }) as never);
    const { rev } = (await (await fetch(`${relay}/s/${s.id}`)).json()) as { rev: number };
    const signed = JSON.stringify({ ...(crdt.wire(old) as object), members: base.members, roster: base.roster, head: base.head });
    const res = await fetch(`${relay}/s/${s.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rev, blob: seal(s.key, { signed, by: owner.me, sig: sign(owner.key, `${s.id}:${rev + 1}:${signed}`) }, s.id, rev + 1) }) });
    expect(res.ok).toBe(true);
    const raw = async (at: ReturnType<typeof space>) => { const g = await httpIo(relay, at.id, false).get(); return JSON.stringify(open(at.key, g.blob!, at.id, g.rev)); };
    expect(await raw(s)).toMatch(/half a thought/); // it really is in the old space, for anyone who reads it
    const dirty = base;
    const moved = await rotate(owner, { ...slice(dirty, "g"), members: dirty.members, head: dirty.head }, [], dirty);
    const fresh = await go(joinShare(shareText(moved.share)), {}, {});
    expect(texts(fresh)).toEqual(["Milk"]);
    expect(JSON.stringify(fresh.data)).not.toMatch(/half a thought|best/);
    expect(await raw(space(moved.share.code))).not.toMatch(/half a thought/); // nor anywhere in what is stored
  });
});
